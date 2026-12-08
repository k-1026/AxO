# 산업분석 리포트 AI Agent — 구현 명세서 (spec.md)

- 문서 버전: v0.1
- 작성일: 2026-11-23
- 대상: 순수 Python + Gemini SDK 기반의 로컬 전용 웹 서비스

---

## 1. 개요

사용자가 웹페이지에서 **산업명과 분석 목적**을 입력하면, 여러 AI 에이전트가 협업해 **산업분석 리포트**를 자동으로 작성하는 로컬 웹 서비스다.

작성 절차는 다음 8단계를 따른다.

```
1.목적·범위 정의 → 2.자료 수집 → 3.시장 현황 → 4.외부 환경 → 5.경쟁 구조
→ 6.동인·리스크(SWOT) → 7.전망·시사점 → 8.작성·검토
```

### 1.1 핵심 원칙

| 원칙 | 내용 |
|---|---|
| 순수 Python | LangChain, LangGraph, CrewAI 같은 에이전트 프레임워크를 쓰지 않는다. 오케스트레이션은 직접 구현한다. |
| LLM SDK | Google Gen AI SDK(`google-genai`)만 사용한다. 모델은 `gemini-3.8-flash`. |
| 하드코딩 금지 | 프롬프트, 출력 스키마, 리포트 템플릿, 설정값, 실행 결과는 **모두 코드 밖 별도 파일**에 둔다. |
| 환경변수 | API 키, 모델명, 포트 같은 환경 의존 값은 **`.env`** 에 둔다. |
| 로컬 전용 | 서버는 `127.0.0.1`에만 바인딩한다. 인증, 배포, 외부 DB는 범위 밖이다. |

### 1.2 범위

**포함**
- 7개 에이전트 파이프라인 (총괄, 리서치, 분석 3종, 작성, 검토)
- 웹 UI: 리포트 요청, 범위 승인, 진행 상황 확인, 결과 조회, 이전 리포트 목록
- 실행 결과의 파일 저장 및 재조회
- 수치·출처 검증과 재작업 루프

**제외**
- 로그인과 다중 사용자
- 클라우드 배포
- 유료 데이터베이스나 외부 검색 API 연동 (Gemini의 Google Search grounding으로 대체)

---

## 2. 기술 스택

| 구분 | 선택 | 비고 |
|---|---|---|
| 언어 | Python 3.11 이상 | 설정 파일 파싱에 표준 라이브러리 `tomllib` 사용 |
| LLM SDK | `google-genai` | `from google import genai` |
| 웹 서버 | `fastapi` + `uvicorn` | API 서버와 정적 파일 서빙 |
| 화면 | 순수 HTML + CSS + Vanilla JS | 프런트엔드 프레임워크나 빌드 도구 없음 |
| 템플릿 | `jinja2` | 리포트 Markdown 템플릿 렌더링 |
| Markdown → HTML | `markdown` | 서버에서 변환. 외부 CDN 의존 없음 |
| 환경변수 | `python-dotenv` | `.env` 로드 |
| 테스트 | `pytest` | LLM 호출은 목(mock)으로 대체 |

`requirements.txt`
```
google-genai
fastapi
uvicorn
jinja2
markdown
python-dotenv
pytest
```

---

## 3. 디렉터리 구조

```
industry-report-agent/
├── .env                      # 실제 환경변수 (git 제외)
├── .env.example              # 환경변수 예시 (키 값은 비움)
├── .gitignore
├── requirements.txt
├── README.md
├── spec.md
│
├── config/                   # ── 설정 데이터 (코드 아님)
│   ├── settings.toml         # 파이프라인 동작 설정
│   └── agents.toml           # 에이전트별 설정 (프롬프트·스키마 경로, 온도, 도구)
│
├── prompts/                  # ── 에이전트 프롬프트 (Markdown)
│   ├── orchestrator.md
│   ├── research.md
│   ├── market.md
│   ├── environment.md
│   ├── competition.md
│   ├── writer.md
│   └── reviewer.md
│
├── schemas/                  # ── 에이전트 출력 JSON Schema
│   ├── scope.schema.json
│   ├── research.schema.json
│   ├── market.schema.json
│   ├── environment.schema.json
│   ├── competition.schema.json
│   ├── synthesis.schema.json
│   └── review.schema.json
│
├── templates/
│   └── report.md.j2          # 최종 리포트 Markdown 템플릿
│
├── data/                     # ── 실행 결과 저장소 (git 제외)
│   └── runs/
│       └── {run_id}/
│           ├── state.json
│           ├── 01_scope.json
│           ├── 02_research.json
│           ├── 03_market.json
│           ├── 04_environment.json
│           ├── 05_competition.json
│           ├── 06_synthesis.json
│           ├── 07_review_{n}.json
│           ├── report.md
│           ├── report.html
│           └── logs.jsonl
│
├── app/                      # ── 애플리케이션 코드
│   ├── main.py               # FastAPI 진입점
│   ├── config.py             # .env 및 config/*.toml 로더
│   ├── llm.py                # Gemini 클라이언트 래퍼
│   ├── storage.py            # data/runs 파일 입출력
│   ├── state.py              # 실행 상태 모델과 상태 전이
│   ├── pipeline.py           # 오케스트레이션 (전체 흐름 제어)
│   ├── agents/
│   │   ├── base.py           # BaseAgent (프롬프트·스키마 로드, 호출, 저장)
│   │   ├── orchestrator.py
│   │   ├── research.py
│   │   ├── analysis.py       # market / environment / competition 공용
│   │   ├── writer.py
│   │   └── reviewer.py
│   └── api/
│       └── routes.py         # REST API
│
├── web/                      # ── 웹 화면 (정적 파일)
│   ├── index.html            # 새 리포트 요청 + 이전 리포트 목록
│   ├── run.html              # 진행 상황, 범위 승인, 결과 보기
│   ├── style.css
│   └── app.js
│
└── tests/
    ├── fixtures/             # 목 LLM 응답 (JSON 파일)
    ├── test_config.py
    ├── test_storage.py
    ├── test_agents.py
    └── test_pipeline.py
```

### 3.1 하드코딩 금지 규칙

코드(`app/`)에 다음이 **들어가면 안 된다**.

| 금지 항목 | 저장 위치 |
|---|---|
| API 키, 모델명, 호스트, 포트 | `.env` |
| 프롬프트 문구 | `prompts/*.md` |
| 출력 구조(필드명, 타입) | `schemas/*.schema.json` |
| 리포트 목차와 문단 구성 | `templates/report.md.j2` |
| 재시도 횟수, 검토 반복 횟수, 온도 같은 동작 파라미터 | `config/*.toml` |
| 실행 결과와 중간 산출물 | `data/runs/{run_id}/` |
| 테스트용 LLM 응답 | `tests/fixtures/*.json` |

코드에는 **파일 경로를 찾는 규칙과 로직만** 둔다. 경로의 기준 디렉터리 역시 `.env`나 `config/settings.toml`에서 읽는다.

---

## 4. 설정

### 4.1 `.env`

```dotenv
# LLM
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.8-flash

# Web server (로컬 전용)
APP_HOST=127.0.0.1
APP_PORT=8000

# Paths
DATA_DIR=./data
CONFIG_DIR=./config
PROMPTS_DIR=./prompts
SCHEMAS_DIR=./schemas
TEMPLATES_DIR=./templates

# Logging
LOG_LEVEL=INFO
```

- `.env`는 `.gitignore`에 넣는다. 저장소에는 값이 빈 `.env.example`만 올린다.
- 앱 시작 시 `GEMINI_API_KEY`가 비어 있으면 명확한 오류 메시지를 출력하고 종료한다.
- `APP_HOST`가 `127.0.0.1`이나 `localhost`가 아니면 경고를 출력하고 시작을 거부한다 (로컬 전용 보장).

### 4.2 `config/settings.toml`

```toml
[pipeline]
require_scope_approval = true   # 1단계 후 사용자 승인 대기
max_review_rounds = 2           # 검토 → 재작업 최대 반복
parallel_analysis = true        # 분석 에이전트 3개 병렬 실행

[llm]
max_retries = 3
retry_backoff_sec = 2.0
timeout_sec = 120

[report]
language = "ko"
default_horizon_years = 5       # 전망 기간 기본값
```

### 4.3 `config/agents.toml`

에이전트별 설정을 이 파일에 모은다. 에이전트를 추가하거나 바꿀 때는 이 파일과 프롬프트, 스키마만 수정한다.

```toml
[orchestrator]
prompt = "orchestrator.md"
schema = "scope.schema.json"
temperature = 0.3
tools = []

[research]
prompt = "research.md"
schema = "research.schema.json"
temperature = 0.2
tools = ["google_search"]

[market]
prompt = "market.md"
schema = "market.schema.json"
temperature = 0.3
tools = []

[environment]
prompt = "environment.md"
schema = "environment.schema.json"
temperature = 0.3
tools = []

[competition]
prompt = "competition.md"
schema = "competition.schema.json"
temperature = 0.3
tools = []

[writer]
prompt = "writer.md"
schema = "synthesis.schema.json"
temperature = 0.5
tools = []

[reviewer]
prompt = "reviewer.md"
schema = "review.schema.json"
temperature = 0.1
tools = []
```

---

## 5. 에이전트 설계

### 5.1 전체 흐름

```
 사용자 입력 (산업명, 목적, 지역, 기간)
        │
        ▼
 ① Orchestrator ── 범위 정의(scope) ──▶ [사용자 승인 대기] ── 수정 요청 시 ①로
        │ 승인
        ▼
 ② Research ── Google Search grounding으로 자료 수집 + 출처 기록
        │
        ├──────────────┬──────────────┐   (병렬)
        ▼              ▼              ▼
 ③ Market       ④ Environment   ⑤ Competition
        └──────────────┴──────────────┘
        ▼
 ⑥ Writer ── SWOT·전망·시사점 종합 + 리포트 작성
        │
        ▼
 ⑦ Reviewer ── 통과 ──▶ 완료 (report.md / report.html)
        │
        └─ 반려 ──▶ 지적된 에이전트만 재실행 (최대 max_review_rounds회)
```

### 5.2 에이전트 명세

| # | 에이전트 | 담당 단계 | 입력 | 출력 파일 | 도구 |
|---|---|---|---|---|---|
| ① | Orchestrator | 1 | 사용자 입력 | `01_scope.json` | 없음 |
| ② | Research | 2 | scope | `02_research.json` | Google Search |
| ③ | Market | 3 | scope, research | `03_market.json` | 없음 |
| ④ | Environment | 4 | scope, research | `04_environment.json` | 없음 |
| ⑤ | Competition | 5 | scope, research | `05_competition.json` | 없음 |
| ⑥ | Writer | 6, 7, 8(작성) | scope, ③④⑤ 결과 | `06_synthesis.json`, `report.md` | 없음 |
| ⑦ | Reviewer | 8(검토) | report, research | `07_review_{n}.json` | 없음 |

#### ① Orchestrator (총괄)
- 역할: 사용자 입력을 분석 가능한 범위로 구체화한다.
- 출력 필드 (`scope.schema.json`):
  - `industry_definition`: 산업 정의와 포함·제외 범위
  - `region`, `period`, `horizon_years`
  - `target_reader`, `decision_purpose`
  - `key_questions[]`: 리포트가 답해야 할 핵심 질문 3~7개
  - `research_queries[]`: 리서치 에이전트가 검색할 질의 목록
- 승인 화면에서 사용자가 수정 의견을 남기면, 의견을 반영해 다시 실행한다.

#### ② Research (자료 수집)
- 역할: `research_queries`별로 Google Search grounding을 사용해 사실과 수치를 수집한다.
- 출력 필드 (`research.schema.json`):
  - `facts[]`: `{id, statement, value, unit, year, source_ids[]}`
  - `sources[]`: `{id, title, url, publisher, accessed_at}`
- **모든 수치는 최소 1개의 `source_id`를 가져야 한다.** 출처 없는 수치는 저장하지 않는다.
- 구현 주의: grounding 도구와 JSON 구조화 출력을 한 번의 호출에서 함께 쓸 수 없는 경우를 대비해 **2단계 호출**로 구현한다.
  1. 검색 호출: `tools=[google_search]`로 자유 텍스트 답변을 받고, `grounding_metadata`에서 출처 URL과 제목을 추출한다.
  2. 구조화 호출: 1의 텍스트와 출처를 입력으로 `research.schema.json` 형식의 JSON을 생성한다.

#### ③ Market (시장 현황)
- 출력: 시장규모(연도별), CAGR, 세그먼트별 비중, 밸류체인 단계별 설명
- CAGR처럼 계산이 필요한 값은 **LLM이 아니라 Python 코드로 계산**한다. LLM은 원자료의 fact id만 지정한다.

#### ④ Environment (외부 환경)
- 출력: PEST 항목별 `{factor, description, impact(+/-), magnitude(1~5), fact_ids[]}`, 주요 규제와 정책 목록

#### ⑤ Competition (경쟁 구조)
- 출력: 5 Forces 항목별 강도(1~5)와 근거, 주요 기업 목록 `{name, share, strengths, weaknesses, fact_ids[]}`

#### ⑥ Writer (종합·작성)
- 1단계: ③④⑤ 결과를 종합해 `06_synthesis.json`을 만든다.
  - `swot{strengths, weaknesses, opportunities, threats}`
  - `drivers[]`, `risks[]`
  - `scenarios[]`: 낙관·기본·비관 시나리오
  - `implications[]`: 시사점과 제언
  - `executive_summary`
- 2단계: `templates/report.md.j2`에 scope, 분석 결과, synthesis를 넣어 `report.md`를 렌더링한다. 문장 생성은 LLM이 하고, 목차와 표 구조는 템플릿이 담당한다.
- 본문의 수치 옆에는 `[S3]`처럼 출처 표기를 붙이고, 리포트 끝에 참고문헌 목록을 자동 생성한다.

#### ⑦ Reviewer (검토)
- 검사 항목:
  1. 리포트의 모든 수치가 research의 fact와 일치하는가
  2. 모든 수치에 출처가 있는가
  3. scope의 `key_questions`에 모두 답했는가
  4. 논리 비약이나 앞뒤 모순이 없는가
- 출력 (`review.schema.json`):
  - `passed: bool`
  - `issues[]`: `{severity(high/medium/low), location, description, target_agent}`
- 일부 검사(수치와 출처의 대조)는 **Python 코드로 먼저 기계 검증**하고, 그 결과를 Reviewer 프롬프트에 함께 넣는다.
- `passed=false`이면 `target_agent`로 지정된 에이전트만 재실행한 뒤 Writer와 Reviewer를 다시 돌린다.
- `max_review_rounds`를 넘으면 남은 이슈를 리포트 하단의 "검토 미해결 사항"으로 표기하고 완료 처리한다.

### 5.3 BaseAgent 공통 동작

모든 에이전트는 `BaseAgent`를 상속하며 다음 순서로 동작한다.

```
1. config/agents.toml에서 자기 설정을 읽는다
2. prompts/{name}.md를 읽고, 입력 데이터를 {{변수}} 자리에 채운다 (jinja2)
3. schemas/{name}.schema.json을 읽어 response_schema로 지정한다
4. llm.generate() 호출 (재시도 포함)
5. 응답 JSON을 스키마로 검증한다 → 실패하면 오류 내용을 붙여 1회 재요청
6. data/runs/{run_id}/{순번}_{name}.json에 저장한다
7. logs.jsonl에 소요 시간, 토큰 수, 성공 여부를 기록한다
```

### 5.4 프롬프트 파일 형식

`prompts/*.md`는 다음 구조를 따른다.

```markdown
# Role
당신은 {{ scope.industry_definition }} 산업의 경쟁 구조를 분석하는 애널리스트입니다.

# Task
...

# Rules
- research 자료에 있는 fact만 근거로 사용한다.
- 근거로 쓴 fact의 id를 fact_ids에 반드시 기록한다.
- 자료가 부족하면 추측하지 말고 "data_gaps"에 적는다.

# Input
{{ input_json }}
```

---

## 6. LLM 클라이언트 (`app/llm.py`)

### 6.1 인터페이스

```python
class LLMClient:
    def __init__(self, api_key: str, model: str, settings: dict): ...

    async def generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        schema: dict,
        temperature: float,
    ) -> dict: ...

    async def generate_with_search(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float,
    ) -> tuple[str, list[dict]]:   # (답변 텍스트, 출처 목록)
        ...
```

### 6.2 구현 요건

- `genai.Client(api_key=...)`를 사용하고, 비동기 호출은 `client.aio.models.generate_content`로 한다.
- JSON 출력: `GenerateContentConfig(response_mime_type="application/json", response_schema=<파일에서 읽은 스키마>)`
- 검색: `tools=[types.Tool(google_search=types.GoogleSearch())]`
  - 출처는 `response.candidates[0].grounding_metadata.grounding_chunks[*].web`에서 `uri`와 `title`을 추출한다.
- 재시도: 429(요청 한도)와 5xx 오류는 지수 백오프로 `max_retries`회까지 재시도한다. 4xx는 즉시 실패 처리한다.
- 모델명은 반드시 `.env`의 `GEMINI_MODEL`에서 읽는다.
- 응답의 `usage_metadata`에서 입력·출력 토큰 수를 기록한다.

---

## 7. 실행 상태와 저장

### 7.1 상태 전이

```
created → scoping → awaiting_approval → researching → analyzing
        → writing → reviewing ─┬─▶ completed
                               ├─▶ revising → writing (반복)
                               └─▶ failed (오류 시 어느 단계에서든)
```

### 7.2 `state.json`

```json
{
  "run_id": "20261123-153012-a1b2",
  "status": "analyzing",
  "created_at": "2026-11-23T15:30:12+09:00",
  "updated_at": "2026-11-23T15:34:40+09:00",
  "input": { "industry": "...", "purpose": "...", "region": "...", "period": "..." },
  "steps": {
    "orchestrator": { "status": "done", "file": "01_scope.json" },
    "research":     { "status": "done", "file": "02_research.json" },
    "market":       { "status": "running" },
    "environment":  { "status": "done", "file": "04_environment.json" },
    "competition":  { "status": "pending" },
    "writer":       { "status": "pending" },
    "reviewer":     { "status": "pending", "round": 0 }
  },
  "error": null
}
```

### 7.3 저장 규칙

- `run_id` 형식: `YYYYMMDD-HHMMSS-{4자리 난수}`
- 파일 쓰기는 **임시 파일에 쓴 뒤 rename**하는 방식으로 하여, 중간에 실패해도 파일이 깨지지 않게 한다.
- 모든 JSON은 UTF-8, `ensure_ascii=False`, 들여쓰기 2칸으로 저장한다.
- 서버를 재시작해도 `data/runs/`를 읽어 이전 리포트를 다시 볼 수 있어야 한다.
- 실패한 실행은 마지막으로 성공한 단계부터 **이어서 재실행**할 수 있어야 한다 (이미 저장된 단계 파일은 다시 만들지 않는다).

---

## 8. 웹 서비스

### 8.1 REST API

| 메서드 | 경로 | 설명 |
|---|---|---|
| `POST` | `/api/runs` | 새 리포트 요청. 백그라운드로 파이프라인 시작. `run_id` 반환 |
| `GET` | `/api/runs` | 이전 실행 목록 (최신순) |
| `GET` | `/api/runs/{run_id}` | `state.json` 조회 (진행 상황 폴링용) |
| `GET` | `/api/runs/{run_id}/scope` | 범위 정의 결과 조회 |
| `POST` | `/api/runs/{run_id}/approve` | 범위 승인 또는 수정 요청 `{approved: bool, feedback: str}` |
| `GET` | `/api/runs/{run_id}/report` | 완성된 리포트 HTML |
| `GET` | `/api/runs/{run_id}/report.md` | 리포트 Markdown 다운로드 |
| `POST` | `/api/runs/{run_id}/resume` | 실패한 실행을 이어서 재실행 |

- 파이프라인은 FastAPI의 `BackgroundTasks` 또는 `asyncio.create_task`로 실행한다.
- 진행 상황은 프런트엔드가 `GET /api/runs/{run_id}`를 **2초 간격으로 폴링**해 표시한다.

### 8.2 화면

**`index.html` — 홈**
- 입력 폼: 산업명(필수), 분석 목적(필수), 지역, 분석 기간, 대상 독자
- 이전 리포트 목록: 산업명, 생성일, 상태, 보기 링크

**`run.html?id={run_id}` — 실행 화면**
- 상단: 7개 에이전트의 진행 단계 표시 (대기 / 실행 중 / 완료 / 실패)
- `awaiting_approval` 상태일 때: 범위 정의 결과를 보여주고 **[승인] / [수정 요청 + 의견 입력]** 버튼 제공
- `completed` 상태일 때: 리포트 본문 표시, Markdown 다운로드 버튼
- `failed` 상태일 때: 오류 메시지와 **[이어서 재실행]** 버튼

화면 문구(버튼명, 안내 문구)도 `web/` 정적 파일 안에만 둔다. Python 코드에는 넣지 않는다.

---

## 9. 리포트 템플릿 (`templates/report.md.j2`)

```markdown
# {{ scope.industry_definition.name }} 산업분석 리포트
작성일: {{ created_at }} · 대상: {{ scope.target_reader }}

## 요약 (Executive Summary)
{{ synthesis.executive_summary }}

## 1. 분석 목적과 범위
## 2. 시장 현황
## 3. 외부 환경 분석 (PEST)
## 4. 경쟁 구조 분석 (5 Forces)
## 5. 핵심 동인과 리스크 (SWOT)
## 6. 전망 (시나리오)
## 7. 시사점과 제언
## 부록. 참고문헌
{% for s in research.sources %}- [S{{ loop.index }}] {{ s.title }} — {{ s.url }}
{% endfor %}
{% if unresolved_issues %}## 검토 미해결 사항{% endif %}
```

---

## 10. 로깅과 오류 처리

- `data/runs/{run_id}/logs.jsonl`에 한 줄에 한 건씩 기록한다:
  `{ts, agent, event, duration_ms, input_tokens, output_tokens, error}`
- API 키는 어떤 로그에도 남기지 않는다.
- 에이전트 실패 시 `state.json`의 `status=failed`, `error`에 단계명과 메시지를 기록한다.
- 분석 에이전트 3개 중 하나가 실패해도 나머지 결과는 저장해 두고, 재실행할 때 실패한 것만 다시 돌린다.

---

## 11. 보안 (로컬 전용)

- 서버는 `127.0.0.1`에만 바인딩한다.
- CORS는 허용하지 않는다 (같은 출처에서 정적 파일과 API를 함께 서빙).
- `run_id`는 정규식(`^\d{8}-\d{6}-[a-z0-9]{4}$`)으로 검증한 뒤에만 파일 경로에 사용한다 (경로 조작 방지).
- 리포트 HTML을 출력하기 전에 `<script>` 같은 위험 태그를 제거한다 (LLM 출력이나 검색 결과에 섞여 들어올 수 있음).
- `.env`와 `data/`는 `.gitignore`에 등록한다.

---

## 12. 테스트

| 대상 | 방법 |
|---|---|
| 설정 로더 | 필수 환경변수 누락 시 오류가 나는지, toml 파싱이 되는지 확인 |
| 저장소 | 원자적 쓰기, 실행 목록 조회, 잘못된 run_id 거부 |
| 에이전트 | `tests/fixtures/`의 목 응답으로 스키마 검증과 파일 저장 확인 |
| 파이프라인 | 목 LLM으로 전체 흐름, 승인 대기, 검토 반려 후 재작업, 실패 후 재개 확인 |
| 계산 로직 | CAGR, 점유율 합계 같은 Python 계산 함수 단위 테스트 |

- 테스트는 실제 Gemini API를 호출하지 않는다.
- 실제 API 연동 확인용 테스트는 `pytest -m live`로 분리하고 기본 실행에서는 제외한다.

---

## 13. 구현 순서 (마일스톤)

| 단계 | 내용 | 완료 기준 |
|---|---|---|
| M1 | 프로젝트 골격, `config.py`, `storage.py`, `.env.example` | 설정 로드와 실행 폴더 생성이 테스트로 확인됨 |
| M2 | `llm.py`, `BaseAgent`, Orchestrator | 입력을 넣으면 `01_scope.json`이 생성됨 |
| M3 | Research (검색과 구조화 2단계 호출) | 출처가 포함된 `02_research.json` 생성 |
| M4 | 분석 에이전트 3종 병렬 실행 | `03`~`05` 파일 생성 |
| M5 | Writer + 템플릿 | `report.md`와 `report.html` 생성 |
| M6 | Reviewer + 재작업 루프 | 반려 시 해당 에이전트만 재실행됨 |
| M7 | FastAPI API + 웹 화면 | 브라우저에서 요청 → 승인 → 결과 확인까지 동작 |
| M8 | 실패 재개, 로깅, 테스트 보강 | 12장 테스트 전부 통과 |

---

## 14. 수용 기준 (Acceptance Criteria)

1. `pip install -r requirements.txt` 후 `.env`에 API 키만 넣고 `python -m app.main`을 실행하면 `http://127.0.0.1:8000`에서 서비스가 열린다.
2. 웹에서 산업명과 목적을 입력하면 범위 승인 화면을 거쳐 리포트가 완성된다.
3. 리포트의 모든 수치에 출처 표기가 있고, 참고문헌의 URL이 실제 검색 결과에서 온 것이다.
4. `app/` 코드에서 프롬프트 문구, 모델명, API 키, 스키마 필드 정의를 검색했을 때 하나도 나오지 않는다.
5. 서버를 재시작해도 이전 리포트 목록과 내용을 다시 볼 수 있다.
6. 중간에 실패한 실행을 웹에서 [이어서 재실행]하면 실패한 단계부터 다시 진행된다.
7. `pytest`를 실행하면 실제 API 호출 없이 모든 테스트가 통과한다.

---

## 15. 확인이 필요한 사항

- **모델명**: `gemini-3.8-flash`가 Google Search grounding과 JSON 구조화 출력(`response_schema`)을 지원하는지 구현 착수 전에 확인한다. 모델명은 `.env`에 있으므로 바꿔야 하면 코드 수정 없이 교체할 수 있다.
- **검색 비용**: Google Search grounding은 호출 단위로 별도 과금될 수 있다. `research_queries` 개수 상한을 `config/settings.toml`에 두는 것을 권장한다.
