"""BaseAgent: shared flow for every agent.

1. read its settings from config/agents.toml
2. render prompts/{prompt} with jinja2
3. call the LLM with schemas/{schema} as the output format
4. validate the JSON against the schema (one corrective retry on failure)
5. save to data/runs/{run_id}/{output}, update state.json steps, append logs.jsonl
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import jsonschema
from jinja2 import Environment, StrictUndefined

from app.config import Config
from app.llm import LLMClient, LLMError, LLMResult
from app.storage import RunStorage

_jinja = Environment(undefined=StrictUndefined, autoescape=False, keep_trailing_newline=True)
_jinja.filters["tojson_ko"] = lambda v: json.dumps(v, ensure_ascii=False, indent=2)


class AgentError(Exception):
    """Raised when an agent cannot produce a valid result."""


def _read(path: Path) -> str:
    if not path.is_file():
        raise AgentError(f"파일이 없습니다: {path}")
    return path.read_text(encoding="utf-8")


def load_template(path: Path):
    return _jinja.from_string(_read(path))


def conform(schema: dict[str, Any], data: Any, root: dict[str, Any] | None = None) -> Any:
    """Coerce data into the schema's shape: fill missing required keys and replace
    wrong types with empty values ("" / [] / {} / None). Used only in lenient mode."""
    root = root or schema
    if "$ref" in schema:
        node: Any = root
        for part in schema["$ref"].lstrip("#/").split("/"):
            node = node[part]
        schema = node
    kind = schema.get("type")
    if kind == "object":
        obj = dict(data) if isinstance(data, dict) else {}
        props = schema.get("properties", {})
        for key in schema.get("required", []):
            obj[key] = conform(props.get(key, {}), obj.get(key), root)
        for key in list(obj):
            if key in props and key not in schema.get("required", []):
                obj[key] = conform(props[key], obj[key], root)
        return obj
    if kind == "array":
        items = schema.get("items", {})
        return [conform(items, x, root) for x in data] if isinstance(data, list) else []
    if kind == "string":
        return data if isinstance(data, str) else ("" if data is None else str(data))
    if kind in ("integer", "number"):
        return data if isinstance(data, (int, float)) and not isinstance(data, bool) else None
    if kind == "boolean":
        return bool(data)
    return data


def load_validator(path: Path) -> jsonschema.Draft202012Validator:
    schema = json.loads(_read(path))
    jsonschema.Draft202012Validator.check_schema(schema)
    return jsonschema.Draft202012Validator(schema)


class BaseAgent:
    name: str = ""

    def __init__(self, cfg: Config, llm: LLMClient, storage: RunStorage):
        if self.name not in cfg.agents:
            raise AgentError(f"agents.toml에 [{self.name}] 설정이 없습니다.")
        self.cfg = cfg
        self.agent_cfg = cfg.agents[self.name]
        self.llm = llm
        self.storage = storage
        self.prompt_template = _jinja.from_string(_read(cfg.prompts_dir / self.agent_cfg.prompt))
        self.schema: dict[str, Any] = json.loads(_read(cfg.schemas_dir / self.agent_cfg.schema))
        jsonschema.Draft202012Validator.check_schema(self.schema)
        self._validator = jsonschema.Draft202012Validator(self.schema)

    # ---- hooks for subclasses ---------------------------------------
    def build_context(self, run_id: str, **inputs: Any) -> dict[str, Any]:
        """Variables passed to the prompt template."""
        return dict(inputs)

    def postprocess(self, data: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
        """Code-side cleanup after validation (e.g. enforce limits from settings)."""
        return data

    def output_filename(self, **fmt: Any) -> str:
        return self.agent_cfg.output.format(**fmt)

    # ---- helpers ------------------------------------------------------
    def render(self, context: dict[str, Any]) -> str:
        return self.prompt_template.render(**context)

    def validation_errors(self, data: Any) -> list[str]:
        return [
            f"{'/'.join(map(str, e.absolute_path)) or '(root)'}: {e.message}"
            for e in self._validator.iter_errors(data)
        ]

    def _set_step(self, run_id: str, **fields: Any) -> None:
        state = self.storage.load_state(run_id)
        step = state["steps"].setdefault(self.name, {})
        step.update(fields)
        self.storage.save_state(run_id, state)

    def _log(self, run_id: str, event: str, result: LLMResult | None = None, **extra: Any) -> None:
        record: dict[str, Any] = {"agent": self.name, "event": event}
        if result is not None:
            record.update(duration_ms=result.duration_ms, input_tokens=result.input_tokens,
                          output_tokens=result.output_tokens, attempts=result.attempts)
        record.update(extra)
        self.storage.append_log(run_id, record)

    # ---- lenient mode ---------------------------------------------------
    @property
    def lenient(self) -> bool:
        """settings.toml [pipeline] continue_on_error: keep going with partial results."""
        return bool(self.cfg.settings["pipeline"].get("continue_on_error", False))

    def fallback(self, context: dict[str, Any]) -> dict[str, Any]:
        """Output used when the LLM gives nothing usable: schema-shaped empty values."""
        return conform(self.schema, {})

    def note_issue(self, message: str) -> None:
        self.issues.append(message)

    # ---- main flow ----------------------------------------------------
    async def generate(self, prompt: str, context: dict[str, Any] | None = None) -> tuple[dict[str, Any], LLMResult]:
        """Call the LLM and validate. Retries once with the validation errors appended.

        In lenient mode an LLM failure returns fallback() and a schema mismatch is patched
        with conform(); both are recorded as issues instead of raising.
        """
        try:
            result = await self.llm.generate_json(prompt, self.schema, self.agent_cfg.temperature)
            errs = self.validation_errors(result.data)
            if not errs:
                return result.data, result
            retry_prompt = (
                prompt
                + "\n\n# 이전 응답의 형식 오류\n아래 오류를 고쳐 스키마에 맞는 JSON으로 다시 답하세요.\n- "
                + "\n- ".join(errs[:20])
            )
            result = await self.llm.generate_json(retry_prompt, self.schema, self.agent_cfg.temperature)
        except LLMError as exc:
            if not self.lenient:
                raise
            self.note_issue(f"LLM 호출 실패로 빈 결과 사용: {str(exc)[:200]}")
            return self.fallback(context or {}), LLMResult(text="")
        errs = self.validation_errors(result.data)
        if errs:
            if not self.lenient:
                raise AgentError(f"{self.name} 응답이 스키마와 맞지 않습니다: {'; '.join(errs[:5])}")
            self.note_issue(f"응답 형식 불일치를 빈 값으로 보정: {'; '.join(errs[:3])}")
            return conform(self.schema, result.data), result
        return result.data, result

    async def produce(self, run_id: str, **inputs: Any) -> tuple[dict[str, Any], LLMResult | None]:
        """Build the output data. Override for agents that need several LLM calls."""
        context = self.build_context(run_id, **inputs)
        data, result = await self.generate(self.render(context), context)
        return self.postprocess(data, context), result

    async def run(self, run_id: str, output_fmt: dict[str, Any] | None = None, **inputs: Any) -> dict[str, Any]:
        filename = self.output_filename(**(output_fmt or {}))
        self.issues: list[str] = []
        self._set_step(run_id, status="running", error=None, issues=[])
        self._log(run_id, "start")
        try:
            data, result = await self.produce(run_id, **inputs)
        except (AgentError, LLMError) as exc:
            if not self.lenient:
                self._set_step(run_id, status="failed", error=str(exc))
                self._log(run_id, "failed", error=str(exc))
                raise AgentError(str(exc)) from exc
            self.note_issue(f"단계 실패로 빈 결과 사용: {str(exc)[:200]}")
            data, result = self.fallback({"run_id": run_id, **inputs}), None
        self.storage.write_json(run_id, filename, data)
        status = "degraded" if self.issues else "done"
        self._set_step(run_id, status=status, file=filename, issues=self.issues)
        self._log(run_id, status, result, file=filename, issues=self.issues or None)
        return data
