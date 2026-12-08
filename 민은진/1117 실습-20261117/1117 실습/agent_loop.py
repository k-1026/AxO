"""도구를 쓰는 에이전트 루프 (범용).

모델이 도구 호출을 고르면 실행해서 결과를 돌려주고, 도구 호출 없이 글로 답하면 끝낸다.
어떤 도구를 쓸지는 run_agent를 부르는 쪽(agentic_rag.py 등)이 정한다.
※ 이 파일은 실습 중 고치지 않는다.
"""

import json
from collections.abc import Callable

from google.genai import types

from config import MODEL, client

Event = dict  # 진행 상황 알림: {"type": "think" | "tool_call" | "tool_result" | "final", ...}


def run_agent(
    user_input: str,
    system_prompt: str,
    tools: list[types.FunctionDeclaration],
    functions: dict[str, Callable[..., str]],
    max_tool_calls: int = 5,
    max_turns: int = 10,
    on_event: Callable[[Event], None] | None = None,
) -> str:
    """에이전트를 끝까지 돌려 최종 답변을 돌려준다.

    user_input     사용자 질문
    system_prompt  에이전트 역할과 규칙
    tools          모델에게 알려 줄 도구 명세 목록
    functions      도구 이름 → 실제 실행할 파이썬 함수 (결과는 문자열)
    max_tool_calls 도구를 실제로 실행할 수 있는 최대 횟수 (넘으면 실행하지 않고 한도 안내만 돌려줌)
    max_turns      모델 호출 최대 횟수 (넘으면 도구 없이 마지막 답을 받음)
    on_event       진행 상황을 받을 함수 (화면·로그 출력용, 없어도 됨)
    """
    emit = on_event or (lambda event: None)
    tool = types.Tool(function_declarations=tools)
    config = types.GenerateContentConfig(
        system_instruction=system_prompt,
        tools=[tool],
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),  # 도구 실행은 직접 함
    )
    contents = [types.Content(role="user", parts=[types.Part.from_text(text=user_input)])]
    used = 0        # 실제로 실행한 도구 호출 수
    seen = set()    # 이미 실행한 (도구 이름, 인자) — 같은 호출 반복 막기

    for turn in range(1, max_turns + 1):
        emit({"type": "think", "turn": turn})
        response = client.models.generate_content(model=MODEL, contents=contents, config=config)
        calls = response.function_calls or []
        if not calls:  # 도구를 더 부르지 않으면 그 글이 최종 답변
            text = response.text or ""
            emit({"type": "final", "text": text})
            return text

        contents.append(response.candidates[0].content)  # 모델 응답을 그대로 붙임 (thought signature 보존)
        parts = []
        for fc in calls:  # 한 번에 여러 도구를 부르면 모두 처리
            args = dict(fc.args or {})
            key = (fc.name, json.dumps(args, ensure_ascii=False, sort_keys=True))
            if fc.name not in functions:
                result = f"'{fc.name}'라는 도구는 없어요."
            elif key in seen:
                result = "같은 인자로 이미 호출했어요. 다른 인자(검색어)로 바꿔서 호출하세요."
            elif used >= max_tool_calls:
                result = f"도구 호출 한도({max_tool_calls}번)를 다 썼어요. 지금까지 받은 결과만으로 답하세요."
            else:
                used += 1
                seen.add(key)
                emit({"type": "tool_call", "name": fc.name, "args": args, "count": used})
                try:
                    result = functions[fc.name](**args)
                except Exception as e:  # 도구가 실패해도 모델이 상황을 알고 이어가게 함
                    result = f"도구 실행 오류: {e}"
                emit({"type": "tool_result", "name": fc.name, "result": result})
            parts.append(types.Part.from_function_response(name=fc.name, response={"result": result}))
        contents.append(types.Content(role="user", parts=parts))  # 결과 전달 (API는 user/model 역할만 허용)

    # 최대 턴을 넘기면 도구 호출을 막고 지금까지의 결과로 답하게 함
    final_config = types.GenerateContentConfig(
        system_instruction=system_prompt,
        tools=[tool],
        tool_config=types.ToolConfig(function_calling_config=types.FunctionCallingConfig(mode="NONE")),
    )
    response = client.models.generate_content(model=MODEL, contents=contents, config=final_config)
    text = response.text or ""
    emit({"type": "final", "text": text})
    return text
