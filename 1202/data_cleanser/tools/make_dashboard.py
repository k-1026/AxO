"""클린징 결과 인터랙티브 대시보드(HTML) 생성.

실행: python tools/make_dashboard.py <CSV 또는 엑셀 파일> [출력 html]
기본 출력: 원본과 같은 폴더의 <원본이름>_dashboard.html

옵션 조합(ID 중복 정리 × 개인정보 마스킹 × KST 변환 = 8가지)으로 엔진을 실행해 결과를 담고,
이상치 기준과 오타 유사도는 원자료(숫자 값, 유사 표기 후보)를 담아 브라우저에서 바로 다시 계산한다.
원본 파일과 _cleansed 파일은 건드리지 않는다.
"""

import json
import os
import sys
from collections import Counter
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from cleanser.engine import HINT, TYPE_KO, Options, cleanse_file, similar_pairs  # noqa: E402

PARAM_KINDS = ("이상치 의심", "오타·유사 표기 의심")
TEMPLATE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dashboard_template.html")


def summarize(res):
    ctx = res.ctx
    return {
        "rows_before": sum(t.rows_before for t in res.tables),
        "rows_after": sum(len(t.rows) for t in res.tables),
        "changes": dict(ctx.change_counts.most_common()),
        "issues": {k: v for k, v in ctx.issue_counts.most_common() if k not in PARAM_KINDS},
        "removed": dict(ctx.removed_counts.most_common()),
    }


def details(res):
    numeric, pairs, monthly = [], [], {}
    multi = len(res.tables) > 1
    for t in res.tables:
        prefix = f"{t.name} · " if multi else ""
        for ci, c in enumerate(t.columns):
            typ = t.col_types.get(c)
            if typ == "number":
                vals = [r[ci] for r in t.rows if isinstance(r[ci], (int, float)) and not isinstance(r[ci], bool)]
                numeric.append({"col": prefix + c, "is_count": bool(HINT["count"].search(c)),
                                "values": [round(v, 4) if isinstance(v, float) else v for v in vals]})
            elif typ in ("name", "category"):
                counts = Counter(r[ci] for r in t.rows if isinstance(r[ci], str))
                for rare, (common, ratio) in similar_pairs(counts, 0.6).items():
                    pairs.append({"col": prefix + c, "rare": rare, "common": common,
                                  "rare_n": counts[rare], "common_n": counts[common], "ratio": round(ratio, 4)})
        dates = [c for c in t.columns if t.col_types.get(c) == "date"]
        if dates and not monthly:
            dc = next((c for c in dates if HINT["created"].search(c)), dates[0])
            ci = t.columns.index(dc)
            now = datetime.now()
            dts = [r[ci] for r in t.rows if isinstance(r[ci], datetime)]
            cnt = Counter(d.strftime("%Y-%m") for d in dts if d <= now)
            monthly = {"col": prefix + dc, "counts": dict(sorted(cnt.items())),
                       "future": sum(1 for d in dts if d > now)}
    profile = [{"col": (f"{p[0]} · " if multi else "") + p[1], "type": p[2], "missing": p[4],
                "rate": round(p[5], 4), "unique": p[6]} for p in res.ctx.profile]
    return {"numeric": numeric, "pairs": pairs, "monthly": monthly, "profile": profile}


def build(path, out=None):
    runs, detail = {}, {}
    for d in (1, 0):
        for m in (0, 1):
            for k in (1, 0):
                opts = Options(dedupe_keys=bool(d), mask_pii=bool(m), to_kst=bool(k))
                print(f"  실행: ID중복정리={d} 마스킹={m} KST={k}")
                res = cleanse_file(path, opts, save=False)
                runs[f"d{d}m{m}k{k}"] = summarize(res)
                if m == 0 and k == 1:
                    detail[f"d{d}"] = details(res)
    o = Options()
    data = {
        "file": os.path.basename(path),
        "generated": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "defaults": {"k_count": o.outlier_k_count, "k": o.outlier_k, "sim": o.sim_threshold},
        "types": TYPE_KO,
        "runs": runs,
        "detail": detail,
    }
    with open(TEMPLATE, encoding="utf-8") as f:
        html = f.read()
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html = html.replace("/*__DATA__*/null", payload)
    if out is None:
        stem = os.path.splitext(path)[0]
        out = f"{stem}_dashboard.html"
    with open(out, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"대시보드 저장: {out}")
    return out


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    build(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
