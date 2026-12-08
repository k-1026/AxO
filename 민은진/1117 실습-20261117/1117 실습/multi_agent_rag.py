"""multi agentic RAG: 오케스트레이터가 서브에이전트(doc_searcher · web_searcher · data_analyst)에게 일을 나눠 맡긴다.

- 오케스트레이터 루프: orchestrator.run_stream (그대로 사용)
- 서브에이전트 정의: agents/*.yaml + 공용 템플릿 agents/_template.md → registry.py
- 서브에이전트 루프: agent_loop.run_agent (그대로 사용)

사용법
  채팅 화면: 모드에서 'Multi Agentic RAG'를 고르면 app.py가 multi_stream()을 부른다
  python multi_agent_rag.py "질문"
"""

import queue
import re
import sys
import threading
from collections.abc import Iterator

from orchestrator import run_stream
from registry import set_listener

sys.stdout.reconfigure(errors="replace")  # 서버 콘솔에서 못 찍는 글자가 있어도 죽지 않게


def _brief(result: str) -> str:
    """도구 결과에서 '(번호) 출처: …' 머리줄(또는 표 출처·결과 줄)만 뽑아 로그용으로 줄인다."""
    lines = [line.split(" | 소제목")[0] for line in result.splitlines()
             if re.match(r"^\(\d+\) 출처: ", line) or line.startswith(("출처: ", "결과: ", "조건: "))]
    return "\n".join(lines) or result[:150]


def _tool_event(agent: str, event: dict) -> dict | None:
    """서브에이전트 안의 도구 호출 알림을 화면 이벤트로 바꾼다 (status: tool)."""
    if event["type"] == "tool_call":
        args = ", ".join(f"{k}={v}" for k, v in event["args"].items()) or "인자 없음"
        return {"agent": agent, "status": "tool", "msg": f"🔧 {event['name']} {event['count']}회: {args}"}
    if event["type"] == "tool_result":
        return {"agent": agent, "status": "tool", "msg": "  → " + _brief(event["result"])}
    return None


def multi_stream(question: str) -> Iterator[dict]:
    """오케스트레이터를 별도 스레드에서 돌리고, 오케스트레이터·서브에이전트 진행을 생기는 대로 내보낸다."""
    events: queue.Queue = queue.Queue()
    done = object()

    def work():
        set_listener(lambda agent, e: (ev := _tool_event(agent, e)) and events.put(ev))  # 서브에이전트 도구 알림
        try:
            for event in run_stream(question):  # 오케스트레이터 판단 · 위임 지시서 · 완료 · 최종 답변
                events.put(event)
        except Exception as e:  # 오류가 나도 채팅창이 멈추지 않게 말풍선으로 알림
            events.put({"agent": "orchestrator", "status": "final", "msg": f"오류: {e}"})
        finally:
            set_listener(None)
            events.put(done)

    threading.Thread(target=work, daemon=True).start()
    while (event := events.get()) is not done:
        yield event


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔에서 한글 출력
    question = " ".join(sys.argv[1:]) or input("질문> ")
    for e in multi_stream(question):
        if e["status"] == "final":
            print("\n[최종 답변]\n" + e["msg"])
        elif e["status"] == "start" and e["agent"] != "orchestrator":
            print(f"\n[지시서 → {e['agent']}]\n{e['msg']}")
        elif e["status"] == "tool":
            print(f"   ({e['agent']}) {e['msg']}")
        else:
            print(f"[{e['agent']}] {e['status']}: {e['msg'][:200]}")


if __name__ == "__main__":
    main()
