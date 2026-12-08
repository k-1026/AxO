"""
AI 날씨정보 챗봇 (After 버전: MCP 서버 재사용)

- LLM      : Google Gemini (google-genai SDK, Tool Use = 수동 함수 호출 루프)
- 웹 UI    : Streamlit
- 연동     : service_a 와 같은 MCP 서버(mcp_server/server.py)를 그대로 사용
             → 날씨 API 코드를 새로 짤 필요 없이, MCP 서버의 get_weather 도구만 골라서 사용

MCP 의 장점(재사용):
    before 방식이었다면 service_b 에도 위도/경도 표와 Google Weather 호출 코드를 다시 복사해야 함.
    after 방식에서는 MCP 서버 하나를 여러 서비스(service_a, service_b)가 같이 사용.

실행 (MCP 서버를 먼저 띄운 뒤):
    python mcp_server/server.py
    streamlit run after/service_b.py --server.port 8503

.env (프로젝트 루트 또는 after/ 폴더):
    GEMINI_API_KEY=...
    MCP_SERVER_URL=http://127.0.0.1:9000/mcp   (선택)
"""

import asyncio
import json
import os
from pathlib import Path

import streamlit as st
from dotenv import load_dotenv
from google import genai
from google.genai import types
from mcp.client import Client

# ---------------------------------------------------------------------------
# 설정
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR.parent / ".env")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
MCP_SERVER_URL = os.getenv("MCP_SERVER_URL", "http://127.0.0.1:9000/mcp")

# 이 챗봇이 사용할 MCP 도구 (서버에는 환율/매출 도구도 있지만 날씨 + 해외지사만 사용)
ALLOWED_TOOLS = {"get_weather", "get_branch_offices"}
MAX_TOOL_ROUNDS = 10

# ---------------------------------------------------------------------------
# MCP 클라이언트 (공식 mcp SDK v2)
# ---------------------------------------------------------------------------
async def _mcp_list_tools():
    async with Client(MCP_SERVER_URL) as client:
        result = await client.list_tools()
        return [t for t in result.tools if t.name in ALLOWED_TOOLS]


async def _mcp_call_tool(name: str, args: dict):
    async with Client(MCP_SERVER_URL) as client:
        return await client.call_tool(name, args)


def mcp_tools_to_gemini(mcp_tools) -> types.Tool:
    """MCP 도구 목록 → Gemini FunctionDeclaration 목록으로 변환."""
    return types.Tool(
        function_declarations=[
            types.FunctionDeclaration(
                name=t.name,
                description=t.description or "",
                parameters_json_schema=t.input_schema,
            )
            for t in mcp_tools
        ]
    )


def call_mcp_tool(name: str, args: dict) -> dict:
    """MCP 서버에 도구 실행을 요청하고 결과를 dict 로 반환."""
    if name not in ALLOWED_TOOLS:
        return {"error": f"이 챗봇에서 허용되지 않은 도구입니다: {name}"}
    try:
        result = asyncio.run(_mcp_call_tool(name, args))
    except Exception as e:  # noqa: BLE001
        return {"error": f"MCP 서버 호출 실패: {e}"}

    if result.structured_content:
        payload = result.structured_content
    else:
        text = "\n".join(c.text for c in result.content if getattr(c, "type", "") == "text")
        try:
            payload = json.loads(text)
        except (json.JSONDecodeError, TypeError):
            payload = {"text": text}

    if result.is_error:
        return {"error": payload}
    return payload if isinstance(payload, dict) else {"result": payload}


# ---------------------------------------------------------------------------
# Gemini 설정
# ---------------------------------------------------------------------------
SYSTEM_PROMPT = """당신은 'AI 날씨정보 챗봇'입니다. 사용자의 날씨 질문에 한국어로 친근하고 간결하게 답합니다.

- 날씨 정보는 반드시 get_weather 도구로 조회하고 추측하지 마세요.
- 지원 도시는 서울, 뉴욕, 베를린, 도쿄입니다. 다른 도시를 물으면 지원 도시를 안내하세요.
- 여러 도시를 비교하는 질문이면 도시마다 도구를 호출한 뒤 비교해서 답하세요.
- 기온, 체감온도, 날씨 상태, 강수확률을 바탕으로 옷차림이나 우산 필요 여부 같은 짧은 조언을 덧붙이세요.
- 해외지사(미국 뉴욕, 일본 도쿄, 독일 베를린)의 담당자·연락처는 get_branch_offices 도구로 조회하세요.
  지사 질문이면 그 지사가 있는 도시의 날씨도 함께 알려주면 좋습니다.
- 날씨·해외지사와 관계없는 질문에는 날씨 전용 챗봇이라고 정중히 안내하세요.
- 도구가 error 를 반환하면 그 내용을 사용자에게 알리세요.
"""


def create_chat(client: genai.Client, gemini_tool: types.Tool):
    return client.chats.create(
        model=GEMINI_MODEL,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            tools=[gemini_tool],
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        ),
    )


def format_tool_call(name: str, args: dict) -> str:
    return f"{name}({json.dumps(args, ensure_ascii=False)})"


def ask(chat, prompt: str, on_tool_call) -> str:
    """Gemini 와 대화하며, 도구 호출 요청이 오면 MCP 서버로 실행 후 결과를 돌려준다."""
    response = chat.send_message(prompt)

    for _ in range(MAX_TOOL_ROUNDS):
        function_calls = response.function_calls or []
        if not function_calls:
            break

        parts = []
        for fc in function_calls:
            args = dict(fc.args or {})
            on_tool_call(fc.name, args)
            result = call_mcp_tool(fc.name, args)
            parts.append(types.Part.from_function_response(name=fc.name, response=result))
        response = chat.send_message(parts)
    else:
        return "도구 호출 횟수가 너무 많아 중단했습니다."

    return response.text or "(응답이 비어 있습니다)"


# ---------------------------------------------------------------------------
# Streamlit 웹 UI
# ---------------------------------------------------------------------------
def render_tool_calls(tool_calls: list):
    for call in tool_calls:
        st.info(f"🛠️ MCP 도구 호출: `{call}`")


def main():
    st.set_page_config(page_title="AI 날씨정보 챗봇 (MCP)", page_icon="🌤️")
    st.title("🌤️ AI 날씨정보 챗봇")
    st.caption(f"서울 · 뉴욕 · 베를린 · 도쿄의 현재 날씨를 물어보세요. (Gemini Tool Use + MCP 서버: {MCP_SERVER_URL})")

    if not GEMINI_API_KEY:
        st.error("GEMINI_API_KEY 가 .env 에 설정되지 않았습니다.")
        st.stop()

    if "chat" not in st.session_state:
        try:
            mcp_tools = asyncio.run(_mcp_list_tools())
        except Exception as e:  # noqa: BLE001
            st.error(f"MCP 서버에 연결할 수 없습니다 ({MCP_SERVER_URL}).\n\n먼저 `python mcp_server/server.py` 를 실행하세요.\n\n{e}")
            st.stop()
        if not mcp_tools:
            st.error("MCP 서버에 get_weather 도구가 없습니다.")
            st.stop()
        st.session_state.client = genai.Client(api_key=GEMINI_API_KEY)
        st.session_state.gemini_tool = mcp_tools_to_gemini(mcp_tools)
        st.session_state.tool_names = [t.name for t in mcp_tools]
        st.session_state.chat = create_chat(st.session_state.client, st.session_state.gemini_tool)
        st.session_state.messages = []

    with st.sidebar:
        st.subheader("사용 중인 MCP 도구")
        st.markdown("\n".join(f"- `{n}`" for n in st.session_state.tool_names))
        st.subheader("지원 도시")
        st.markdown("서울 · 뉴욕 · 베를린 · 도쿄")
        st.subheader("예시 질문")
        st.markdown(
            "- 지금 서울 날씨 어때?\n"
            "- 도쿄 갈 건데 우산 챙겨야 해?\n"
            "- 뉴욕이랑 베를린 중 어디가 더 추워?\n"
            "- 4개 도시 날씨 한눈에 비교해줘\n"
            "- 베를린 지사 담당자 연락처랑 날씨 알려줘"
        )
        if st.button("대화 초기화"):
            st.session_state.chat = create_chat(st.session_state.client, st.session_state.gemini_tool)
            st.session_state.messages = []
            st.rerun()

    for msg in st.session_state.messages:
        with st.chat_message(msg["role"]):
            render_tool_calls(msg.get("tool_calls", []))
            st.markdown(msg["content"])

    if prompt := st.chat_input("날씨를 물어보세요"):
        st.session_state.messages.append({"role": "user", "content": prompt})
        with st.chat_message("user"):
            st.markdown(prompt)

        with st.chat_message("assistant"):
            tool_calls = []

            def on_tool_call(name, args):
                call = format_tool_call(name, args)
                tool_calls.append(call)
                render_tool_calls([call])

            with st.spinner("날씨 조회 중..."):
                try:
                    answer = ask(st.session_state.chat, prompt, on_tool_call)
                except Exception as e:  # noqa: BLE001
                    answer = f"오류가 발생했습니다: {e}"
            st.markdown(answer)
        st.session_state.messages.append(
            {"role": "assistant", "content": answer, "tool_calls": tool_calls}
        )


if __name__ == "__main__":
    main()
