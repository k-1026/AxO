"""
AI 경영정보 비서 (After 버전: 외부 연동은 MCP 서버가 담당)

- LLM      : Google Gemini (google-genai SDK, Tool Use = 수동 함수 호출 루프)
- 웹 UI    : Streamlit
- 연동     : MCP 서버(mcp_server/server.py, Streamable HTTP)의 도구를 MCP 클라이언트로 호출
             → 날씨 / 환율 / 매출 DB 코드는 이 파일에 없음

Before 와의 차이:
    before: 날씨·환율·DB 함수를 이 파일 안에 직접 구현해서 Gemini 에 전달
    after : MCP 서버에서 도구 목록(list_tools)을 받아 Gemini 함수 선언으로 변환하고,
            Gemini 가 도구를 고르면 MCP 서버에 call_tool 로 실행을 요청

실행 (MCP 서버를 먼저 띄운 뒤):
    python mcp_server/server.py
    streamlit run after/service_a.py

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
# 설정 (.env 에서 API 키 로드)
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")          # after/.env
load_dotenv(BASE_DIR.parent / ".env")   # 프로젝트 루트 .env

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
MCP_SERVER_URL = os.getenv("MCP_SERVER_URL", "http://127.0.0.1:9000/mcp")

MAX_TOOL_ROUNDS = 10

# ---------------------------------------------------------------------------
# MCP 클라이언트 (공식 mcp SDK v2)
# ---------------------------------------------------------------------------
async def _mcp_list_tools():
    async with Client(MCP_SERVER_URL) as client:
        result = await client.list_tools()
        return result.tools


async def _mcp_call_tool(name: str, args: dict):
    async with Client(MCP_SERVER_URL) as client:
        return await client.call_tool(name, args)


def mcp_tools_to_gemini(mcp_tools) -> types.Tool:
    """MCP 도구 목록 → Gemini FunctionDeclaration 목록으로 변환."""
    declarations = [
        types.FunctionDeclaration(
            name=t.name,
            description=t.description or "",
            parameters_json_schema=t.input_schema,
        )
        for t in mcp_tools
    ]
    return types.Tool(function_declarations=declarations)


def call_mcp_tool(name: str, args: dict) -> dict:
    """MCP 서버에 도구 실행을 요청하고 결과를 dict 로 반환."""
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
SYSTEM_PROMPT = """당신은 'AI 경영정보 비서'입니다. 경영진의 질문에 한국어로 간결하고 정확하게 답합니다.

MCP 서버가 제공하는 도구(날씨, 환율, 매출 조회)를 사용할 수 있습니다.

규칙:
- 숫자 데이터는 반드시 도구로 조회하고 추측하지 마세요.
- 매출을 원화로 환산할 때는 get_exchange_rate 의 krw_per_1_unit 을 사용하세요 (JPY 는 100엔 단위 주의).
- 계산 과정과 기준일(환율 date)을 짧게 함께 보여주세요.
- 도구가 error 를 반환하면 그 내용을 사용자에게 알리세요.
"""


def create_chat(client: genai.Client, gemini_tool: types.Tool):
    return client.chats.create(
        model=GEMINI_MODEL,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            tools=[gemini_tool],
            # MCP 도구는 Python 함수가 아니므로 자동 호출을 끄고 직접 루프를 돈다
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
    st.set_page_config(page_title="AI 경영정보 비서 (MCP)", page_icon="📊")
    st.title("📊 AI 경영정보 비서")
    st.caption(f"날씨 · 환율 · 매출 데이터를 물어보세요. (Gemini Tool Use + MCP 서버: {MCP_SERVER_URL})")

    if not GEMINI_API_KEY:
        st.error("GEMINI_API_KEY 가 .env 에 설정되지 않았습니다.")
        st.stop()

    if "chat" not in st.session_state:
        try:
            mcp_tools = asyncio.run(_mcp_list_tools())
        except Exception as e:  # noqa: BLE001
            st.error(f"MCP 서버에 연결할 수 없습니다 ({MCP_SERVER_URL}).\n\n먼저 `python mcp_server/server.py` 를 실행하세요.\n\n{e}")
            st.stop()
        st.session_state.client = genai.Client(api_key=GEMINI_API_KEY)
        st.session_state.gemini_tool = mcp_tools_to_gemini(mcp_tools)
        st.session_state.tool_names = [t.name for t in mcp_tools]
        st.session_state.chat = create_chat(st.session_state.client, st.session_state.gemini_tool)
        st.session_state.messages = []

    with st.sidebar:
        st.subheader("MCP 도구")
        st.markdown("\n".join(f"- `{n}`" for n in st.session_state.tool_names))
        st.subheader("예시 질문")
        st.markdown(
            "- 지금 뉴욕 날씨 어때?\n"
            "- 오늘 달러 환율 알려줘\n"
            "- 일본 매출을 원화로 환산하면?\n"
            "- 전체 매출을 원화 합계로 보여줘"
        )
        if st.button("대화 초기화"):
            st.session_state.chat = create_chat(st.session_state.client, st.session_state.gemini_tool)
            st.session_state.messages = []
            st.rerun()

    for msg in st.session_state.messages:
        with st.chat_message(msg["role"]):
            render_tool_calls(msg.get("tool_calls", []))
            st.markdown(msg["content"])

    if prompt := st.chat_input("질문을 입력하세요"):
        st.session_state.messages.append({"role": "user", "content": prompt})
        with st.chat_message("user"):
            st.markdown(prompt)

        with st.chat_message("assistant"):
            tool_calls = []

            def on_tool_call(name, args):
                call = format_tool_call(name, args)
                tool_calls.append(call)
                render_tool_calls([call])  # 호출되는 즉시 화면에 표시

            with st.spinner("데이터 조회 중..."):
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
