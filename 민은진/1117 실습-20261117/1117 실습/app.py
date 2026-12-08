from collections.abc import Iterable

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from agentic_rag import agentic_stream  # Agentic RAG: 모델이 search_docs로 검색 여부·횟수를 정함
from multi_agent_rag import multi_stream  # Multi Agentic RAG: 오케스트레이터가 서브에이전트 3개에 위임
from rag import rag_stream  # 기본 RAG: 질문마다 한 번 검색하고 한 번 답함

STREAMS = {"rag": rag_stream, "agentic": agentic_stream, "multi": multi_stream}  # 화면의 모드 → 처리 함수

app = FastAPI()
app.mount("/static", StaticFiles(directory="static"), name="static")  # static 폴더를 /static 경로로 제공


class ChatRequest(BaseModel):
    message: str        # 채팅창에서 보낸 사용자 메시지
    mode: str = "rag"   # 채팅 화면에서 고른 모드: "rag" / "agentic" / "multi"


@app.get("/")
def index():
    """채팅 화면(static/index.html)을 돌려준다."""
    return FileResponse("static/index.html")


@app.post("/chat")
def chat(req: ChatRequest) -> Iterable[dict]:
    """고른 모드의 진행 이벤트를 JSON Lines로 한 줄씩 흘려보낸다 (마지막 줄이 최종 답변)."""
    stream = STREAMS.get(req.mode, rag_stream)
    yield from stream(req.message)  # 이벤트가 생길 때마다 바로 전송
