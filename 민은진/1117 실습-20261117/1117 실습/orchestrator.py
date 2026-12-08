from collections.abc import Iterator

from google.genai import types

from config import MODEL, client
from registry import AGENTS, DEFINITIONS, agent_list  # 에이전트 등록부: agents/*.yaml에서 자동으로 읽음

# (등록부만 교체) 기존 subagents.py의 research/writer/reviewer 대신 agents/ 폴더의 정의 파일을 쓴다.
# 아래 _execute·_think·run_stream 루프 로직은 그대로다.

SYSTEM = f"""너는 여러 전문 에이전트를 지휘하는 오케스트레이터다.
사용자 요청을 분석해 적임자에게 맡기고, 돌아온 결과를 종합해 한국어로 답하는 것이 역할이다.
다루는 자료는 한방 화장품 브랜드의 출시 기획 문서(docs/)와 출시가 제품표(docs/출시가_제품표.csv)다.

[사용 가능한 에이전트]
{agent_list()}

[판단 절차]
1. 사용자 요청의 최종 목표와 필요한 하위 작업을 파악한다.
2. 인사나 간단한 질문처럼 에이전트가 필요 없는 요청은 위임하지 않고 직접 답한다.
3. 하위 작업마다 가장 적합한 에이전트를 고른다.
   - 기획 문서에 적힌 내용 → doc_searcher
   - 제품표의 가격·원가·할인 수치와 그 계산·비교 → data_analyst
   - 외부 사실(시장 통계, 법규, 기업·제품 정보, 최신 동향 등)은 반드시 web_searcher로 웹에서 검색한다. 네 기억으로 답하지 않는다.
   맞는 에이전트가 없으면 억지로 맡기지 말고 그 사실을 사용자에게 말한다.
4. 서로 독립적인 작업은 한 번에 동시에 지시한다. 앞 작업의 결과가 필요한 작업은 그 결과를 받은 뒤에 지시한다.

[업무 지시서 작성 규칙]
- 사용자의 질문 문장을 그대로 넘기지 않는다. 그 에이전트가 맡을 부분만 골라, 핵심 키워드가 드러나는 지시로 다시 쓴다.
- 에이전트는 이 대화를 전혀 보지 못한다. 지시서만 읽고 일할 수 있도록 다음을 모두 적는다.
  - 목표: 무엇을, 왜 하는지
  - 배경: 사용자가 준 관련 정보와 제약 조건, 앞선 에이전트의 결과 중 필요한 부분
  - 범위: 해야 할 것과 하지 말아야 할 것
  - 출력 형식: 결과, 근거(출처 포함), 불확실한 점

[결과 종합 규칙]
- 결과물을 나열하지 말고 사용자 질문에 대한 하나의 답으로 다시 쓴다.
- 답의 문장마다 출처를 괄호로 적는다. 문서는 파일명 (MEJ_출시가_결정과정.md), 표는 (출시가_제품표.csv), 웹은 사이트·문서 제목 (위키백과 '한국의 화장품').
- 한 출처에서 찾지 못한 내용을 다른 출처(다른 에이전트 결과나 네 지식)로 메꾸지 않는다. 그 부분은 "○○에서 찾지 못했습니다"라고 그대로 쓴다.
- 에이전트 간 결과가 충돌하면 근거를 비교해 판단한다. 판단할 수 없으면 충돌 사실을 그대로 알린다.
- 결과가 부족하면 무엇이 부족한지 적은 보완 지시를 한 번 더 내린다. 같은 지시를 되풀이하지 않는다.
- 에이전트가 확인하지 못했다고 보고한 내용을 사실처럼 쓰지 않는다.
- 에이전트가 실패했거나 작업이 중단되었으면 어디까지 되었는지 사용자에게 알린다.
- 앞 단계 에이전트의 결과는 다음 에이전트에게 자동으로 붙어 전달된다.
"""


def _declare(name: str, description: str) -> types.FunctionDeclaration:
    """서브에이전트 하나를 도구로 선언한다 (인자: task 하나)."""
    return types.FunctionDeclaration(
        name=name,
        description=description,
        parameters_json_schema={  # 인자 스키마: task 문자열 하나
            "type": "object",
            "properties": {"task": {"type": "string", "description": "서브에이전트에게 맡길 구체적인 작업"}},
            "required": ["task"],
        },
    )


TOOL = types.Tool(function_declarations=[  # 등록부의 에이전트마다 도구 하나 (설명문은 정의 파일의 description)
    _declare(a.name, a.description) for a in DEFINITIONS.values()
])

CONFIG = types.GenerateContentConfig(
    system_instruction=SYSTEM,
    tools=[TOOL],
    automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),  # 자동 함수 호출 끔
)


def ask(contents) -> types.GenerateContentResponse:
    """오케스트레이터를 1회 호출한다."""
    return client.models.generate_content(model=MODEL, contents=contents, config=CONFIG)


def _execute(fc: types.FunctionCall, notes: list[str]) -> types.Part:
    """모델이 고른 서브에이전트를 실행하고 결과를 function_response 파트로 만든다."""
    print(f"[호출] {fc.name}: {fc.args['task']}")
    task = fc.args["task"]
    if notes:  # 서브에이전트는 대화를 못 보므로 앞 단계 결과를 task에 붙여 전달
        task += "\n\n[앞 단계 결과]\n" + "\n\n".join(notes)
    result = AGENTS[fc.name](task)  # 실제 서브에이전트 실행
    notes.append(f"({fc.name})\n{result}")  # 다음 서브에이전트가 볼 수 있게 저장
    print(f"[결과] {fc.name}: {result[:100]}...")
    return types.Part.from_function_response(name=fc.name, response={"result": result})


def _event(agent: str, status: str, msg: str) -> dict:
    """화면에 보낼 진행 이벤트 하나 (status: start / end / final)."""
    return {"agent": agent, "status": status, "msg": msg}


def _think(contents, msg: str) -> Iterator[dict]:
    """오케스트레이터 1회 호출을 시작/종료 이벤트로 감싼다. 마지막에 응답을 돌려준다."""
    yield _event("orchestrator", "start", msg)
    response = ask(contents)
    names = [fc.name for fc in response.function_calls or []]
    yield _event("orchestrator", "end", f"호출 결정: {', '.join(names)}" if names else "최종 답변 완료")
    return response


def run_stream(user_input: str) -> Iterator[dict]:
    """진행 이벤트를 하나씩 내보내고, 마지막에 최종 답변(final)을 내보낸다."""
    contents = [types.Content(role="user", parts=[types.Part.from_text(text=user_input)])]
    notes = []  # 이번 요청에서 서브에이전트들이 낸 결과 모음
    response = yield from _think(contents, "요청 분석 중")
    while response.function_calls:
        contents.append(response.candidates[0].content)  # 모델 응답을 그대로 붙임 (thought signature 보존)
        parts = []
        for fc in response.function_calls:  # 병렬 호출도 모두 실행
            yield _event(fc.name, "start", fc.args["task"])  # 서브에이전트 작업 시작
            parts.append(_execute(fc, notes))
            yield _event(fc.name, "end", f"완료 ({len(notes[-1].split(chr(10), 1)[1])}자)")  # 결과 글자 수
        contents.append(types.Content(role="user", parts=parts))  # 결과를 돌려줌 (API는 user/model 역할만 허용)
        response = yield from _think(contents, "결과 검토·종합 중")  # 결과를 보고 다시 판단
    yield _event("orchestrator", "final", response.text)  # 더 부를 도구가 없으면 최종 답변


def run(user_input: str) -> str:
    """run_stream을 끝까지 돌려 최종 답변만 돌려준다."""
    for event in run_stream(user_input):
        if event["status"] == "final":
            return event["msg"]
