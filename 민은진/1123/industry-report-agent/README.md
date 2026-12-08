# 산업분석 리포트 AI Agent

로컬 전용 산업분석 리포트 자동 작성 서비스입니다. 설계는 상위 폴더의 `spec.md`를 참고하세요.

## 설치

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
```

`.env`의 `GEMINI_API_KEY`에 API 키를 입력합니다.

## 테스트

```powershell
.venv\Scripts\python -m pytest
```

실제 Gemini API를 호출하는 테스트는 기본 실행에서 빠져 있습니다. 따로 실행하려면:

```powershell
.venv\Scripts\python -m pytest -m live
```

## 진행 상황

- [x] M1 프로젝트 골격, 설정 로더(`app/config.py`), 저장소(`app/storage.py`)
- [x] M2 LLM 클라이언트, BaseAgent, Orchestrator (실제 API 검증은 `pytest -m live`)
- [x] M3 Research (목 응답으로 검증, 실제 API 검증 전)
- [ ] M4 분석 에이전트 3종
- [ ] M5 Writer + 템플릿
- [ ] M6 Reviewer + 재작업 루프
- [ ] M7 웹 API + 화면
- [ ] M8 실패 재개, 로깅, 테스트 보강
