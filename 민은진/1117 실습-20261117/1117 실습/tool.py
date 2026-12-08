"""에이전트가 쓸 도구 모음: 명세(모델에게 알려 줄 설명)와 실제 함수.

search_docs  docs/ 기획 문서 검색 (Agentic RAG, doc_searcher)
web_search   웹 검색 (web_searcher)
query_table  docs/출시가_제품표.csv 조회·집계 (data_analyst)
"""

import csv
import json
import re
import urllib.parse
import urllib.request

from google.genai import types

from config import MODEL, client
from rag import DOCS_DIR, _ready, search  # 조각·임베딩 색인과 numpy 코사인 검색은 rag.py 것을 그대로 씀

SEARCH_TOP_K = 4  # 검색 한 번에 돌려줄 조각 수
WEB_TOP_K = 5     # 웹 검색 한 번에 돌려줄 결과 수
TABLE_PATH = DOCS_DIR / "출시가_제품표.csv"  # query_table 대상 (MEJ_출시가_결정과정.md의 표 3개를 합친 것)

# ================================================================ search_docs
SEARCH_DOCS = types.FunctionDeclaration(
    name="search_docs",
    description=(
        "docs/ 폴더의 한방 화장품 출시 기획 문서(가중치 기준, 출시가, 페르소나, 브랜드명, 워크플로우 등)에서 "
        "검색어와 뜻이 가까운 조각을 찾는다. 조각 본문과 출처 파일명을 돌려준다."
    ),
    parameters_json_schema={
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "사용자 문장을 그대로 쓰지 않고 핵심 키워드로 다시 쓴 검색어 (예: '세럼 목표 원가 계산')",
            },
        },
        "required": ["query"],
    },
)


def search_docs(query: str) -> str:
    """검색어로 상위 조각을 찾아 '출처 파일명 + 조각 본문' 문자열로 돌려준다."""
    client_, chunks, vectors = _ready()
    hits = search(client_, chunks, vectors, query, k=SEARCH_TOP_K)
    blocks = []
    for n, (c, score) in enumerate(hits, 1):
        body = c["text"].split("\n", 1)[-1]        # 앞머리 '[파일명] 제목 경로' 줄은 빼고 본문만
        filename = c["source"].rsplit("/", 1)[-1]  # docs/파일명.md → 파일명.md
        blocks.append(f"({n}) 출처: {filename} | 소제목: {c['section']} | 유사도 {score:.3f}\n{body}")
    return f"[검색어: {query}] 조각 {len(hits)}개\n\n" + "\n\n".join(blocks)


# ================================================================ web_search
WEB_SEARCH = types.FunctionDeclaration(
    name="web_search",
    description="웹에서 검색어로 외부 정보(시장 통계, 법규, 기업·제품 정보 등)를 찾는다. 결과 요약과 출처(제목, URL)를 돌려준다.",
    parameters_json_schema={
        "type": "object",
        "properties": {
            "query": {"type": "string", "description": "핵심 키워드 1~3개로 짧게 다시 쓴 검색어 (예: '아모레퍼시픽', '화장품 수출'). 길게 쓰면 엉뚱한 결과가 나온다"},
        },
        "required": ["query"],
    },
)


def _google_search(query: str) -> str:
    """1순위: Gemini 내장 Google 검색(grounding). 무료 키에서는 한도(429)로 막힐 수 있다."""
    response = client.models.generate_content(
        model=MODEL,
        contents=f"다음을 웹에서 검색해 확인된 사실만 짧게 정리해라: {query}",
        config=types.GenerateContentConfig(tools=[types.Tool(google_search=types.GoogleSearch())]),
    )
    meta = response.candidates[0].grounding_metadata
    refs = [c.web for c in (meta.grounding_chunks or [])] if meta else []
    if not refs:
        raise RuntimeError("검색 출처가 없음")
    lines = [f"({n}) 출처: {w.title} | {w.uri}" for n, w in enumerate(refs[:WEB_TOP_K], 1)]
    return f"[웹 검색: {query}] (Google 검색)\n\n요약: {response.text}\n\n" + "\n".join(lines)


def _wikipedia_search(query: str) -> str:
    """2순위: 키 없이 쓸 수 있는 위키백과(한국어) 검색 API. Google 검색이 막히면 이것으로 대신한다."""
    params = {
        "action": "query", "generator": "search", "gsrsearch": query, "gsrlimit": WEB_TOP_K,
        "prop": "extracts|info", "exintro": 1, "explaintext": 1, "exchars": 500, "inprop": "url", "format": "json",
    }
    url = "https://ko.wikipedia.org/w/api.php?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "rag-practice-client/0.1"})
    data = json.load(urllib.request.urlopen(req, timeout=15))
    pages = sorted(data.get("query", {}).get("pages", {}).values(), key=lambda p: p.get("index", 0))
    if not pages:
        return f"[웹 검색: {query}] (위키백과) 결과 없음"
    blocks = [f"({n}) 출처: 위키백과 '{p['title']}' | {urllib.parse.unquote(p['fullurl'])}\n{p.get('extract', '').strip()}"
              for n, p in enumerate(pages, 1)]
    return f"[웹 검색: {query}] (위키백과 — Google 검색 한도 초과로 대체)\n\n" + "\n\n".join(blocks)


def web_search(query: str) -> str:
    """웹 검색: Google 검색(grounding)을 먼저 시도하고, 실패하면 위키백과 검색으로 대신한다."""
    try:
        return _google_search(query)
    except Exception:
        return _wikipedia_search(query)


# ================================================================ query_table
QUERY_TABLE = types.FunctionDeclaration(
    name="query_table",
    description=(
        "docs/출시가_제품표.csv (제품 유형별 용량, 중저가 ml당 범위, 정가 범위, 사이트 정가, ml당 정가, 목표 원가, "
        "평균 할인율, 할인가, 할인 시 원가율)에서 행을 골라 보거나 집계한다. 인자 없이 부르면 열 목록과 전체 표를 돌려준다."
    ),
    parameters_json_schema={
        "type": "object",
        "properties": {
            "where": {"type": "string", "description": "조건. 쉼표로 여러 개. 연산자 = != > < >= <= ~(포함). 예: '용량_ml>=100, 제품~크림'"},
            "columns": {"type": "string", "description": "보여 줄 열 이름, 쉼표 구분. 비우면 전체 열"},
            "sort_by": {"type": "string", "description": "정렬할 열 이름"},
            "descending": {"type": "boolean", "description": "true면 내림차순"},
            "agg": {"type": "string", "description": "집계. count / sum:열 / avg:열 / min:열 / max:열. 예: 'avg:사이트_정가_원'"},
        },
    },
)

_OPS = [">=", "<=", "!=", ">", "<", "=", "~"]  # 두 글자 연산자를 먼저 찾는다


def _num(value: str):
    """숫자로 바꿀 수 있으면 숫자로, 아니면 문자열 그대로."""
    try:
        return float(value)
    except ValueError:
        return value


def _match(row: dict, cond: str) -> bool:
    """조건 하나('열 연산자 값')를 행에 적용한다."""
    for op in _OPS:
        if op in cond:
            col, val = (s.strip() for s in cond.split(op, 1))
            break
    else:
        raise ValueError(f"조건에 연산자가 없어요: '{cond}'")
    if col not in row:
        raise ValueError(f"없는 열이에요: '{col}'")
    cell, target = _num(row[col]), _num(val)
    if op == "~":
        return val in row[col]
    if op in ("=", "!="):
        return (cell == target) == (op == "=")
    if not isinstance(cell, float) or not isinstance(target, float):
        return False  # 빈 칸이나 글자는 크기 비교에서 뺀다
    return {">": cell > target, "<": cell < target, ">=": cell >= target, "<=": cell <= target}[op]


def _fmt(rows: list[dict], cols: list[str]) -> str:
    """행들을 '열1 | 열2' 형태의 글 표로 만든다."""
    return "\n".join([" | ".join(cols)] + [" | ".join(r[c] or "(빈칸)" for c in cols) for r in rows])


def _sort_key(value: str) -> float:
    """정렬용: 숫자는 그대로, 빈 칸·글자는 맨 뒤(오름차순 기준 맨 앞)로."""
    v = _num(value)
    return v if isinstance(v, float) else float("-inf")


def query_table(where: str = "", columns: str = "", sort_by: str = "", descending: bool = False, agg: str = "") -> str:
    """CSV에서 조건에 맞는 행을 골라 정렬·집계한 결과를 출처와 함께 문자열로 돌려준다."""
    with open(TABLE_PATH, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    header = list(rows[0])
    head = f"출처: {TABLE_PATH.name} (전체 {len(rows)}행)"
    if not (where or columns or sort_by or agg):  # 인자가 없으면 표 구조부터 보여 줌
        return f"{head}\n열: {', '.join(header)}\n\n{_fmt(rows, header)}"

    for cond in filter(None, (c.strip() for c in re.split(r",|\band\b", where))):
        rows = [r for r in rows if _match(r, cond)]
    if sort_by:
        if sort_by not in header:
            raise ValueError(f"없는 열이에요: '{sort_by}'")
        rows.sort(key=lambda r: _sort_key(r[sort_by]), reverse=descending)

    cond_text = f"조건: {where or '없음'}"
    if agg:  # 집계: 빈 칸은 빼고 계산
        fn, _, col = agg.partition(":")
        if fn == "count":
            return f"{head}\n{cond_text}\n결과: count = {len(rows)}행"
        if fn not in ("sum", "avg", "min", "max") or col not in header:
            raise ValueError(f"집계 형식이 틀렸어요: '{agg}' (예: avg:사이트_정가_원)")
        values = [float(r[col]) for r in rows if r[col]]
        if not values:
            return f"{head}\n{cond_text}\n결과: '{col}' 열에 계산할 값이 없어요"
        result = {"sum": sum(values), "avg": sum(values) / len(values), "min": min(values), "max": max(values)}[fn]
        return f"{head}\n{cond_text}\n결과: {fn}({col}) = {result:,.2f} (값 {len(values)}개: {', '.join(f'{v:g}' for v in values)})"

    cols = [c.strip() for c in columns.split(",") if c.strip()] or header
    if "제품" not in cols:
        cols = ["제품"] + cols  # 어느 행인지 알 수 있게 제품 열은 항상 보여 줌
    missing = [c for c in cols if c not in header]
    if missing:
        raise ValueError(f"없는 열이에요: {', '.join(missing)}")
    return f"{head}\n{cond_text}\n\n{_fmt(rows, cols)}" if rows else f"{head}\n{cond_text}\n결과: 맞는 행이 없어요"


# ================================================================ 등록
TOOL_SPECS = [SEARCH_DOCS]                  # Agentic RAG(agentic_rag.py)가 쓰는 도구 명세
TOOL_FUNCS = {"search_docs": search_docs}   # 도구 이름 → 실행할 함수

# 서브에이전트 정의 파일(agents/*.yaml)의 tools 이름 → (명세, 함수)
TOOL_REGISTRY = {
    "search_docs": (SEARCH_DOCS, search_docs),
    "web_search": (WEB_SEARCH, web_search),
    "query_table": (QUERY_TABLE, query_table),
}
