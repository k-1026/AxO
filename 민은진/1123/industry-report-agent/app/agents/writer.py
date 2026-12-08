"""Writer agent (steps 6~8): synthesis by the LLM, layout by templates + 디자인시스템.md.

1. The LLM writes the synthesis (cover, 2-column blocks, SWOT, scenarios) citing facts as [F1].
   The writing rules section of 디자인시스템.md is put into the prompt.
2. Code swaps every [F#] for the source ids behind that fact ([S#]); unknown ids are removed.
3. templates/report.md.j2 and report.html.j2 render the report with the design tokens;
   report.pdf is printed from the HTML with headless Chrome/Edge.
"""

from __future__ import annotations

import asyncio
import re
from datetime import datetime
from pathlib import Path
from typing import Any

from jinja2 import ChainableUndefined, Environment, pass_context
from markupsafe import Markup, escape

from app.agents.base import BaseAgent, _read
from app.design import load_design_system
from app.llm import LLMResult
from app.pdf import PdfError, html_to_pdf

FACT_REF = re.compile(r"\[(F\d+)\]")
SOURCE_REF = re.compile(r"\[(S\d+)\]")


def _sort_sid(sid: str) -> int:
    return int(sid[1:])


@pass_context
def _cites_filter(ctx, text):
    """`{{ text | cites }}` -> the per-render citation formatter passed in as `_cites`."""
    return ctx["_cites"](text)


def _env(autoescape: bool) -> Environment:
    # Lenient undefined: a degraded step may leave fields empty; the report must still render.
    env = Environment(undefined=ChainableUndefined, autoescape=autoescape,
                      trim_blocks=True, lstrip_blocks=True, keep_trailing_newline=True)
    env.filters["cites"] = _cites_filter
    return env


class WriterAgent(BaseAgent):
    name = "writer"

    def __init__(self, cfg, llm, storage):
        super().__init__(cfg, llm, storage)
        a = self.agent_cfg
        self.md_template = _env(False).from_string(_read(cfg.templates_dir / a.require("report_template")))
        self.html_template = _env(True).from_string(_read(cfg.templates_dir / a.require("html_template")))
        self.report_output = a.require("report_output")
        self.html_output = a.require("html_output")
        self.pdf_output = a.require("pdf_output")
        root = cfg.config_dir.parent
        self.design = load_design_system(root / cfg.settings["report"]["design_system"])

    def build_context(self, run_id: str, **_: Any) -> dict[str, Any]:
        def read(agent: str) -> dict[str, Any]:
            try:
                return self.storage.read_json(run_id, self.cfg.agents[agent].output)
            except Exception:  # noqa: BLE001 - a missing step must not stop the report
                self.note_issue(f"{agent} 결과 파일이 없어 빈 값으로 작성")
                return {}
        research = read("research")
        ctx = {
            "scope": read("orchestrator"),
            "research": research,
            "facts": research.get("facts", []),
            "report": self.cfg.settings["report"],
            "writing_rules": self.design.writing_rules,
        }
        for name in self.cfg.settings["pipeline"]["analysis_agents"]:
            ctx[name] = read(name)
        return ctx

    # ---- citations -------------------------------------------------------
    def _citations(self, context: dict[str, Any]):
        facts_by_id = {f["id"]: f for f in context["facts"]}
        sources_by_id = {s["id"]: s for s in context["research"].get("sources", [])}
        used: set[str] = set()
        unknown: list[str] = []

        def sids_for(fact_ids) -> list[str]:
            sids: set[str] = set()
            for fid in fact_ids or []:
                fact = facts_by_id.get(fid)
                if fact is None:
                    unknown.append(str(fid))
                    continue
                sids.update(fact["source_ids"])
            used.update(sids)
            return sorted(sids, key=_sort_sid)

        def cite(fact_ids) -> str:
            return "".join(f"[{s}]" for s in sids_for(fact_ids))

        def cite_html(fact_ids) -> Markup:
            return Markup("".join(f'<sup class="cite"><a href="#{s}">{s}</a></sup>' for s in sids_for(fact_ids)))

        def cites(text) -> Markup:
            """Escape text, then show [S#] markers as superscript links."""
            return Markup(SOURCE_REF.sub(
                lambda m: f'<sup class="cite"><a href="#{m.group(1)}">{m.group(1)}</a></sup>',
                str(escape(text or "")),
            ))

        def replace_refs(text: str) -> str:
            # "...했다 [F1][F2]." -> "...했다 [S1]."  (adjacent refs merged, unknown ones dropped)
            def group(m: re.Match) -> str:
                cc = cite(FACT_REF.findall(m.group(0)))
                return f" {cc}" if cc else ""
            return re.sub(r"(?:\s*\[F\d+\])+", group, text)

        def sources_text(items) -> str:
            names: list[str] = []
            for it in items or []:
                for sid in sids_for(it.get("fact_ids", []) if isinstance(it, dict) else []):
                    pub = sources_by_id.get(sid, {}).get("publisher")
                    if pub and pub not in names:
                        names.append(pub)
            return ", ".join(names[:4]) or self.design.tokens["brand"]["publisher"]

        def cited_sources() -> list[dict[str, Any]]:
            return [sources_by_id[s] for s in sorted(used, key=_sort_sid) if s in sources_by_id]

        return {"cite": cite, "cite_html": cite_html, "cites": cites, "replace_refs": replace_refs,
                "sources_text": sources_text, "cited_sources": cited_sources, "unknown": unknown, "used": used}

    @staticmethod
    def _map_strings(node: Any, fn) -> Any:
        if isinstance(node, str):
            return fn(node)
        if isinstance(node, list):
            return [WriterAgent._map_strings(v, fn) for v in node]
        if isinstance(node, dict):
            return {k: WriterAgent._map_strings(v, fn) for k, v in node.items()}
        return node

    # ---- charts ------------------------------------------------------------
    def _charts(self, market: dict[str, Any], created_year: int, sources_text) -> list[dict[str, Any]]:
        spec = self.design.tokens["chart"]
        width, height = int(spec["width"]), int(spec["height"])
        left, top, bottom = 8, 22, 20
        charts = []
        for s in market.get("size_series", []) or []:
            points = s.get("points") or []
            if not points:
                continue
            vmax = max(p["value"] for p in points) or 1
            slot = (width - left) / len(points)
            bar_w = slot * (1 - float(spec["bar-gap-ratio"]))
            base = height - bottom
            bars = []
            for i, p in enumerate(points):
                h = (base - top) * p["value"] / vmax
                x = left + i * slot + (slot - bar_w) / 2
                color = "bar-estimate" if p["year"] > created_year else "bar-past"
                if spec.get("highlight-last") and i == len(points) - 1:
                    color = "bar-highlight"
                bars.append({"x": round(x, 1), "y": round(base - h, 1), "w": round(bar_w, 1), "h": round(h, 1),
                             "cx": round(x + bar_w / 2, 1), "value": p["value"], "label": str(p["year"]),
                             "color": color})
            note = ""
            if s.get("cagr") is not None:
                note = f"CAGR {s['cagr'] * 100:.1f}% ({s['cagr_period']}), 시스템 계산"
            charts.append({"title": f"{s.get('name', '시장규모')} 추이", "unit": s.get("unit", ""),
                           "width": width, "height": height, "left": left, "base": base, "bars": bars,
                           "sources": sources_text([{"fact_ids": [p["fact_id"] for p in points]}]), "note": note})
        return charts

    # ---- rendering -----------------------------------------------------------
    def generation_issues(self, run_id: str) -> list[str]:
        steps = self.storage.load_state(run_id).get("steps", {})
        issues = [f"{name}: {msg}" for name, st in steps.items() if name != self.name
                  for msg in (st.get("issues") or [])]
        return issues + [f"{self.name}: {m}" for m in self.issues]

    def render_report(self, synthesis: dict[str, Any], context: dict[str, Any], run_id: str,
                      unresolved_issues: list | None = None) -> tuple[str, str, dict]:
        c = self._citations(context)
        prose = self._map_strings(synthesis, c["replace_refs"])
        analysis_names = self.cfg.settings["pipeline"]["analysis_agents"]
        gaps = list(dict.fromkeys(
            context["research"].get("data_gaps", [])
            + [g for n in analysis_names for g in (context[n].get("data_gaps") or [])]
        ))
        created = self.storage.load_state(run_id)["created_at"][:10]
        created_year = int(created[:4])
        common = {
            **context,
            "synthesis": prose,
            "created_at": created,
            "outlook_year": created_year + 1,
            "t": self.design.tokens,
            "charts": self._charts(context.get("market", {}), created_year, c["sources_text"]),
            "data_gaps": gaps,
            "generation_issues": self.generation_issues(run_id),
            "unresolved_issues": unresolved_issues or [],
            **{k: c[k] for k in ("cite", "cite_html", "sources_text", "cited_sources")},
        }
        page = self.html_template.render(**common, css_vars=Markup(self.design.css_variables()),
                                         _cites=c["cites"])
        md = self.md_template.render(**common)
        md = re.sub(r"\n{3,}", "\n\n", md).strip() + "\n"
        citation_report = {"unknown_fact_refs": sorted(set(c["unknown"])), "cited_sources": len(c["used"])}
        return md, page, citation_report

    async def produce(self, run_id: str, **_: Any) -> tuple[dict[str, Any], LLMResult]:
        context = self.build_context(run_id)
        synthesis, result = await self.generate(self.render(context), context)
        md, page, citations = self.render_report(synthesis, context, run_id)
        self.storage.write_text(run_id, self.report_output, md)
        html_path = self.storage.write_text(run_id, self.html_output, page)
        pdf_settings = self.cfg.settings.get("pdf", {})
        if pdf_settings.get("enabled"):
            try:
                # run in a thread so the web server stays responsive while Chrome prints
                await asyncio.to_thread(html_to_pdf, html_path, html_path.with_name(self.pdf_output), pdf_settings)
            except PdfError as e:
                if not self.lenient:
                    raise
                self.note_issue(f"PDF 생성 실패: {e}")
        synthesis["citations"] = citations
        synthesis["rendered_at"] = datetime.now().astimezone().isoformat(timespec="seconds")
        return synthesis, result
