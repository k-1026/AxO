"""docs/ 폴더 문서로 하는 기본 RAG.

- 벡터 DB, RAG 프레임워크 없이 numpy만으로 검색한다.
- 임베딩과 답변 생성은 google-genai SDK를 쓴다.
- 흐름: 문서 조각내기 → 임베딩 → (질문 임베딩 → 코사인 유사도 상위 K개 → 한 번 생성)
  에이전트나 도구 호출, 반복 검색은 하지 않는다.

사용법
  채팅 화면: app.py가 rag_stream()을 불러 index.html 채팅창에 답변을 보낸다
  python rag.py                  # 터미널에서 대화형으로 질문
  python rag.py "질문"            # 질문 하나만
  python rag.py --chunks         # 조각 통계만 보기 (API 호출 없음)
  python rag.py --rebuild "질문"  # 색인을 새로 만든 뒤 질문
"""

import argparse
import hashlib
import json
import os
import re
import sys
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import numpy as np
from dotenv import load_dotenv
from google import genai
from google.genai import errors as genai_errors
from google.genai import types

load_dotenv()  # .env 파일의 값을 환경변수로 불러옴

# ---------------------------------------------------------------- 설정
ROOT = Path(__file__).resolve().parent
DOCS_DIR = ROOT / "docs"          # 색인할 문서는 docs/ 폴더만
INDEX_DIR = ROOT / ".rag_index"   # 임베딩 캐시 저장 위치

# 내용이 다른 파일과 겹쳐서 색인에서 빼는 파일 (MEJ_출시순위_버튼시안.md와 71% 중복)
EXCLUDE = {"MEJ_K9_결과화면_버튼가중치_시안.md"}

API_KEY = os.getenv("GEMINI_API_KEY")
GEN_MODEL = os.getenv("GEMINI_MODEL")                                   # 답변 생성 모델
EMBED_MODEL = os.getenv("GEMINI_EMBED_MODEL", "gemini-embedding-001")    # 임베딩 모델
EMBED_DIM = int(os.getenv("EMBED_DIM", "768"))         # 임베딩 차원 (768이면 저장·계산이 가벼움)
CHUNK_SIZE = int(os.getenv("CHUNK_SIZE", "800"))       # 조각 최대 글자수
CHUNK_OVERLAP = int(os.getenv("CHUNK_OVERLAP", "150")) # 이웃 조각과 겹치는 글자수
TOP_K = int(os.getenv("TOP_K", "5"))                   # 답변에 넣을 조각 수
EMBED_BATCH = 20      # 임베딩 API 한 번에 보낼 조각 수 (무료 등급 분당 3만 토큰 한도 아래로)
MAX_RETRY = 6         # 한도 초과(429) 때 기다렸다 다시 보내는 최대 횟수

SYSTEM_PROMPT = (
    "너는 팀의 기획 문서를 근거로만 답하는 도우미다.\n"
    "- 아래 [자료]에 있는 내용만 사용해 한국어로 답해라. 자료 밖의 지식으로 보충하지 마라.\n"
    "- 자료에 답이 없으면 추측하지 말고 '제공된 문서에서 답을 찾을 수 없습니다.'라고 답하고, "
    "관련해서 문서에 있는 내용만 한 줄 덧붙여라.\n"
    "- 문장 끝에 근거 자료 번호를 [1]처럼 붙여라.\n"
    "- 두 자료의 내용이 서로 다르면 어느 문서가 어떻게 다른지 밝혀라."
)

HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*$")


# ---------------------------------------------------------------- 1. 문서 조각내기
def strip_frontmatter(text: str) -> str:
    """맨 위 --- ... --- 메타데이터(담당·상태 등)를 뺀다."""
    if text.startswith("---"):
        end = text.find("\n---", 3)
        if end != -1:
            return text[end + 4:].lstrip("\n")
    return text


def split_sections(text: str) -> list[tuple[str, str]]:
    """마크다운 제목(#) 기준으로 나누고, 각 구간에 '상위 제목 > 하위 제목' 경로를 붙인다."""
    sections, stack, buf = [], [], []
    in_code = False

    def flush():
        body = "\n".join(buf).strip()
        if body:
            sections.append((" > ".join(stack), body))
        buf.clear()

    for line in text.splitlines():
        if line.lstrip().startswith("```"):
            in_code = not in_code  # 코드 블록 안의 '#'은 제목으로 보지 않음
        m = None if in_code else HEADING.match(line)
        if m:
            flush()
            level = len(m.group(1))
            del stack[level - 1:]
            stack.append(m.group(2))
        else:
            buf.append(line)
    flush()
    return sections


def window(body: str, size: int, overlap: int) -> list[str]:
    """긴 구간을 size 글자 이하로 자르고, 앞 조각 끝 overlap 글자를 다음 조각 앞에 겹친다.
    자르는 위치는 가능하면 줄바꿈에 맞춰 표의 행이나 문장이 중간에 끊기지 않게 한다."""
    if len(body) <= size:
        return [body]
    pieces, start = [], 0
    while start < len(body):
        end = min(start + size, len(body))
        if end < len(body):
            cut = body.rfind("\n", start + size // 2, end)  # 뒤쪽 절반 안의 마지막 줄바꿈
            if cut != -1:
                end = cut
        pieces.append(body[start:end].strip())
        if end >= len(body):
            break
        nl = body.find("\n", end - overlap, end)  # 겹침 시작도 줄 첫머리에 맞춤
        start = nl + 1 if nl != -1 else end - overlap
    return [p for p in pieces if p]


def load_chunks() -> list[dict]:
    """docs/의 .md 파일을 조각으로 만든다. 출처는 '폴더/파일명' 형태로 보관한다."""
    chunks = []
    for path in sorted(DOCS_DIR.glob("*.md")):
        if path.name in EXCLUDE:
            continue
        text = strip_frontmatter(path.read_text(encoding="utf-8"))
        source = f"{DOCS_DIR.name}/{path.name}"  # 예: docs/HSJ_가중치기준.md
        for section, body in split_sections(text):
            for piece in window(body, CHUNK_SIZE, CHUNK_OVERLAP):
                chunks.append({
                    "id": len(chunks),
                    "source": source,
                    "section": section,
                    # 임베딩할 글: 파일명·제목 경로를 앞에 붙여 조각만 봐도 맥락을 알게 함
                    "text": f"[{path.stem}] {section}\n{piece}",
                })
    return chunks


# ---------------------------------------------------------------- 2. 임베딩과 색인
def get_client() -> genai.Client:
    if not API_KEY:
        sys.exit(".env에 GEMINI_API_KEY가 없어요.")
    return genai.Client(api_key=API_KEY)


def _embed_batch(client: genai.Client, batch: list[str], task_type: str):
    """임베딩 API 한 번 호출. 무료 등급의 분당 토큰 한도(429)에 걸리면 안내된 시간만큼 기다렸다 다시 보낸다."""
    for attempt in range(MAX_RETRY + 1):
        try:
            return client.models.embed_content(
                model=EMBED_MODEL,
                contents=batch,
                config=types.EmbedContentConfig(task_type=task_type, output_dimensionality=EMBED_DIM),
            )
        except genai_errors.ClientError as e:
            if e.code != 429 or attempt == MAX_RETRY:
                raise
            m = re.search(r"retry in ([\d.]+)s", str(e))
            wait = float(m.group(1)) + 1 if m else 60
            print(f"  임베딩 한도 초과 → {wait:.0f}초 기다렸다 다시 시도 ({attempt + 1}/{MAX_RETRY})")
            time.sleep(wait)


def embed(client: genai.Client, texts: list[str], task_type: str) -> np.ndarray:
    """google-genai 임베딩 API로 벡터를 만들고, 코사인 유사도용으로 길이를 1로 맞춘다."""
    vectors = []
    for i in range(0, len(texts), EMBED_BATCH):
        res = _embed_batch(client, texts[i:i + EMBED_BATCH], task_type)
        vectors.extend(e.values for e in res.embeddings)
        if len(texts) > EMBED_BATCH:
            print(f"  임베딩 {min(i + EMBED_BATCH, len(texts))}/{len(texts)}")
    arr = np.asarray(vectors, dtype=np.float32)
    return arr / np.linalg.norm(arr, axis=1, keepdims=True)


def fingerprint(chunks: list[dict]) -> str:
    """조각 내용·설정이 바뀌었는지 확인하는 값. 바뀌면 색인을 다시 만든다."""
    h = hashlib.sha256(f"{EMBED_MODEL}|{EMBED_DIM}".encode())
    for c in chunks:
        h.update(c["source"].encode())
        h.update(c["text"].encode())
    return h.hexdigest()


def build_or_load_index(client: genai.Client, rebuild: bool = False) -> tuple[list[dict], np.ndarray]:
    chunks = load_chunks()
    fp = fingerprint(chunks)
    meta_path, vec_path = INDEX_DIR / "chunks.json", INDEX_DIR / "embeddings.npy"

    if not rebuild and meta_path.exists() and vec_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if meta.get("fingerprint") == fp:
            return meta["chunks"], np.load(vec_path)

    print(f"색인 만드는 중: 조각 {len(chunks)}개 임베딩 ({EMBED_MODEL}, {EMBED_DIM}차원)")
    vectors = embed(client, [c["text"] for c in chunks], "RETRIEVAL_DOCUMENT")
    INDEX_DIR.mkdir(exist_ok=True)
    np.save(vec_path, vectors)
    meta_path.write_text(
        json.dumps({"fingerprint": fp, "chunks": chunks}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    return chunks, vectors


# ---------------------------------------------------------------- 3. 검색과 답변
def search(client, chunks, vectors, question: str, k: int = TOP_K) -> list[tuple[dict, float]]:
    """질문 벡터와 모든 조각 벡터의 코사인 유사도(내적)를 구해 상위 k개를 고른다."""
    q = embed(client, [question], "RETRIEVAL_QUERY")[0]
    scores = vectors @ q
    top = np.argsort(-scores)[:k]
    return [(chunks[i], float(scores[i])) for i in top]


def answer(client, question: str, hits: list[tuple[dict, float]]) -> str:
    """검색한 조각을 자료로 붙여 한 번만 생성한다."""
    context = "\n\n".join(
        f"[{n}] 출처: {c['source']} > {c['section']}\n{c['text']}"
        for n, (c, _) in enumerate(hits, 1)
    )
    res = client.models.generate_content(
        model=GEN_MODEL,
        contents=f"[자료]\n{context}\n\n[질문]\n{question}",
        config=types.GenerateContentConfig(system_instruction=SYSTEM_PROMPT, temperature=0.2),
    )
    return res.text


def ask(client, chunks, vectors, question: str) -> None:
    hits = search(client, chunks, vectors, question)
    print("\n[답변]")
    print(answer(client, question, hits))
    print("\n[참고한 조각]")
    for n, (c, score) in enumerate(hits, 1):
        print(f"  [{n}] {score:.3f}  {c['source']} > {c['section']}")


# ---------------------------------------------------------------- 4. 채팅 화면(app.py)용
_state: dict = {}           # 서버가 켜져 있는 동안 클라이언트·색인을 한 번만 준비해 재사용
_state_lock = threading.Lock()


def _ready() -> tuple[genai.Client, list[dict], np.ndarray]:
    with _state_lock:
        if "client" not in _state:
            if not GEN_MODEL:
                raise RuntimeError(".env에 GEMINI_MODEL이 없어요.")
            client = get_client()
            chunks, vectors = build_or_load_index(client)
            _state.update(client=client, chunks=chunks, vectors=vectors)
    return _state["client"], _state["chunks"], _state["vectors"]


def _event(step: str, status: str, msg: str) -> dict:
    """화면에 보낼 진행 이벤트 하나 (step: index / search / generate, status: start / end / final)."""
    return {"agent": step, "status": status, "msg": msg}


def rag_stream(question: str) -> Iterator[dict]:
    """색인 → 검색 → 생성을 한 번씩 진행하며 이벤트를 내보내고, 마지막에 답변(final)을 내보낸다."""
    try:
        first = "client" not in _state
        yield _event("index", "start", "색인 준비 중 (처음 한 번만)" if first else "저장된 색인 사용")
        client, chunks, vectors = _ready()
        yield _event("index", "end", f"조각 {len(chunks)}개 준비")

        yield _event("search", "start", f"질문 임베딩 → 코사인 유사도 상위 {TOP_K}개 찾는 중")
        hits = search(client, chunks, vectors, question)
        yield _event("search", "end", "\n".join(
            f"[{n}] {score:.3f} {c['source']}" for n, (c, score) in enumerate(hits, 1)))

        yield _event("generate", "start", f"{GEN_MODEL}로 답변 생성 중")
        text = answer(client, question, hits)
        yield _event("generate", "end", f"완료 ({len(text)}자)")

        refs = "\n".join(
            f"[{n}] {c['source']} > {c['section'].split(' > ')[-1]} (유사도 {score:.3f})"
            for n, (c, score) in enumerate(hits, 1))
        yield _event("generate", "final", f"{text}\n\n[참고한 조각]\n{refs}")
    except Exception as e:  # 오류가 나도 채팅창이 멈추지 않게 말풍선으로 알림
        yield _event("generate", "final", f"오류: {e}")


def show_chunk_stats() -> None:
    chunks = load_chunks()
    lengths = np.array([len(c["text"]) for c in chunks])
    print(f"조각 수 {len(chunks)} · 평균 {lengths.mean():.0f}자 · 최소 {lengths.min()}자 · 최대 {lengths.max()}자")
    per_file: dict[str, int] = {}
    for c in chunks:
        per_file[c["source"]] = per_file.get(c["source"], 0) + 1
    for source, n in per_file.items():
        print(f"  {n:3d}  {source}")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔에서 한글 출력
    parser = argparse.ArgumentParser(description="docs/ 문서 기반 기본 RAG (numpy)")
    parser.add_argument("question", nargs="*", help="질문 (없으면 대화형)")
    parser.add_argument("--rebuild", action="store_true", help="색인을 새로 만들기")
    parser.add_argument("--chunks", action="store_true", help="조각 통계만 출력 (API 호출 없음)")
    args = parser.parse_args()

    if args.chunks:
        show_chunk_stats()
        return
    if not GEN_MODEL:
        sys.exit(".env에 GEMINI_MODEL이 없어요.")

    client = get_client()
    chunks, vectors = build_or_load_index(client, rebuild=args.rebuild)

    if args.question:
        ask(client, chunks, vectors, " ".join(args.question))
        return
    print(f"조각 {len(chunks)}개 준비 완료. 질문을 입력하세요 (끝내려면 빈 줄).")
    while True:
        try:
            q = input("\n질문> ").strip()
        except (EOFError, KeyboardInterrupt):
            break
        if not q:
            break
        ask(client, chunks, vectors, q)


if __name__ == "__main__":
    main()
