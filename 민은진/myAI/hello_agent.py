import asyncio
import sys

# 윈도우 콘솔(cp949)에서 이모지 때문에 죽지 않도록 출력 인코딩을 지정
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from claude_agent_sdk import (
    AssistantMessage,
    ClaudeAgentOptions,
    TextBlock,
    query,
)

SYSTEM_PROMPT = "안녕 나는 너의 다정한 친구 클로드야"
MODEL = "claude-sonnet-5-5"

# 대화기록: {"role": "user" | "assistant", "text": "..."} 형태로 쌓는다.
history: list[dict] = []


def build_prompt() -> str:
    """지금까지의 대화기록을 하나의 프롬프트로 만든다 (마지막은 사용자의 새 질문)."""
    lines = []
    for turn in history:
        name = "사용자" if turn["role"] == "user" else "클로드"
        lines.append(f"{name}: {turn['text']}")
    return (
        "아래는 지금까지의 대화기록이야. 이어서 '클로드'로서 마지막 사용자 메시지에 답해줘.\n\n"
        + "\n".join(lines)
    )


async def ask() -> str:
    options = ClaudeAgentOptions(
        system_prompt=SYSTEM_PROMPT,
        model=MODEL,
        tools=["WebSearch", "WebFetch"],          # 사용할 수 있는 도구
        allowed_tools=["WebSearch", "WebFetch"],  # 허락창 없이 자동 승인
        max_turns=5,                              # 검색 → 답변까지 여러 턴 허용
    )
    reply = ""
    async for message in query(prompt=build_prompt(), options=options):
        if isinstance(message, AssistantMessage):
            text = "".join(
                block.text for block in message.content if isinstance(block, TextBlock)
            )
            if text:
                reply = text  # 검색 중간 멘트는 덮어쓰고 마지막 답변만 남김
    return reply.strip()


async def main():
    print(SYSTEM_PROMPT)
    print("('quit'를 입력하면 종료됩니다)\n")
    while True:
        try:
            user_input = input("나: ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            break
        if user_input.lower() == "quit":
            print("클로드: 안녕, 또 놀자!")
            break
        if not user_input:
            continue

        history.append({"role": "user", "text": user_input})
        try:
            reply = await ask()
        except Exception as e:
            history.pop()  # 실패한 질문은 기록에서 제거
            print(f"[오류] {e}\n")
            continue
        history.append({"role": "assistant", "text": reply})
        print(f"클로드: {reply}\n")


if __name__ == "__main__":
    asyncio.run(main())
