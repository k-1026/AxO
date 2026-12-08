"""agentic RAG: 모델이 search_docs 도구로 검색할지, 무엇을 몇 번 검색할지 스스로 정한다.

rag.py(기본 RAG)는 질문마다 무조건 한 번 검색하고 한 번 답한다.
여기서는 agent_loop.run_agent에 도구와 규칙만 넘기고, 검색 횟수(최대 5번)는 모델이 판단한다.

사용법
  채팅 화면: 모드에서 'Agentic RAG'를 고르면 app.py가 agentic_stream()을 부른다
  python agentic_rag.py "질문"   # 질문 하나
  python agentic_rag.py          # 대화형 (빈 줄이면 끝)
"""

import queue
import re
import sys
import threading
from collections.abc import Iterator

from agent_loop import run_agent
from tool import TOOL_FUNCS, TOOL_SPECS

MAX_SEARCH = 5  # 검색 최대 횟수 (프롬프트로 알려 주고, 루프에서도 한 번 더 막음)

SYSTEM_PROMPT = f"""너는 한방 화장품 브랜드의 출시 기획 문서를 근거로 답하는 에이전트야. search_docs 도구로 문서를 찾을 수 있어.

[검색 규칙]
- 일반상식에 해당해 문서가 필요 없는 질문은 검색하지 않고 대답한다.
- 검색어는 사용자의 문장을 그대로 쓰지 말고, 핵심 키워드로 다시 쓴다.
- 질문에 주제가 여럿이면 주제마다 따로 검색한다.
- 결과에 답이 없으면 다른 검색어로 다시 찾는다. 같은 검색어를 반복하지 않는다.
- 검색은 최대 {MAX_SEARCH}번으로 제한한다.

[답변 규칙]
- 검색된 문서에 있는 내용만 근거로 답한다.
- 문장마다 출처 파일명을 괄호로 적는다. 예: 세럼 50ml의 목표 원가는 4,750원이다 (MEJ_출시가_결정과정.md).
- 끝내 찾지 못한 내용은 추측하지 말고 "문서에서 찾지 못했습니다."라고 답한다.
"""


def print_event(event: dict) -> None:
    """에이전트가 무엇을 하는지 터미널에 보여 준다."""
    if event["type"] == "tool_call":
        print(f"  🔎 검색 {event['count']}/{MAX_SEARCH}: {event['args'].get('query')}")
    elif event["type"] == "tool_result":
        sources = [line.split(" | ")[0].removeprefix("(").replace(") 출처: ", " ")
                   for line in event["result"].splitlines()
                   if re.match(r"^\(\d+\) 출처: ", line)]  # 조각 머리줄만 (본문 속 '출처:'는 제외)
        print("     → " + ", ".join(sources))


def ask(question: str, on_event=print_event) -> str:
    return run_agent(
        question,
        system_prompt=SYSTEM_PROMPT,
        tools=TOOL_SPECS,
        functions=TOOL_FUNCS,
        max_tool_calls=MAX_SEARCH,
        on_event=on_event,
    )


# ---------------------------------------------------------------- 채팅 화면(app.py)용
def _sources(result: str) -> str:
    """search_docs 결과에서 '(번호) 출처: 파일명 | … | 유사도' 머리줄만 뽑는다."""
    return "\n".join(line.split(" | 소제목")[0] + " · " + line.rsplit(" | ", 1)[-1]
                     for line in result.splitlines() if re.match(r"^\(\d+\) 출처: ", line))


def _to_ui(event: dict) -> list[dict]:
    """run_agent의 진행 알림을 채팅 화면 이벤트 {agent, status, msg}로 바꾼다."""
    kind = event["type"]
    if kind == "think":
        return [{"agent": "agent", "status": "start", "msg": f"{event['turn']}번째 판단: 검색할지, 답할지"}]
    if kind == "tool_call":
        return [{"agent": "search", "status": "start",
                 "msg": f"search_docs {event['count']}/{MAX_SEARCH}: {event['args'].get('query')}"}]
    if kind == "tool_result":
        return [{"agent": "search", "status": "end", "msg": _sources(event["result"])}]
    if kind == "final":
        return [{"agent": "agent", "status": "end", "msg": "검색 끝, 답변 작성 완료"},
                {"agent": "agent", "status": "final", "msg": event["text"]}]
    return []


def agentic_stream(question: str) -> Iterator[dict]:
    """run_agent를 별도 스레드에서 돌리고, 진행 알림이 생기는 대로 화면 이벤트로 내보낸다."""
    events: queue.Queue = queue.Queue()
    done = object()

    def work():
        try:
            ask(question, on_event=events.put)
        except Exception as e:  # 오류가 나도 채팅창이 멈추지 않게 말풍선으로 알림
            events.put({"type": "error", "text": str(e)})
        finally:
            events.put(done)

    threading.Thread(target=work, daemon=True).start()
    while (event := events.get()) is not done:
        if event["type"] == "error":
            yield {"agent": "agent", "status": "final", "msg": f"오류: {event['text']}"}
        else:
            yield from _to_ui(event)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔에서 한글 출력
    if len(sys.argv) > 1:
        print("\n[답변]\n" + ask(" ".join(sys.argv[1:])))
        return
    print("agentic RAG 준비 완료. 질문을 입력하세요 (끝내려면 빈 줄).")
    while True:
        try:
            q = input("\n질문> ").strip()
        except (EOFError, KeyboardInterrupt):
            break
        if not q:
            break
        print("\n[답변]\n" + ask(q))


if __name__ == "__main__":
    main()
