from google.genai import types

from config import MODEL, client


def _call(system: str, task: str) -> str:
    """서브에이전트 공통: 자기 system_instruction으로 Gemini를 별도 호출한다."""
    response = client.models.generate_content(
        model=MODEL,
        contents=task,
        config=types.GenerateContentConfig(system_instruction=system),  # 에이전트별 역할 지정
    )
    return response.text  # 결과 텍스트만 돌려줌


def research_agent(task: str) -> str:
    """주제에 대한 사실과 핵심 정보를 조사해 정리한다."""
    return _call("너는 리서치 전문가이다. 주어진 주제의 핵심 사실과 정보를 항목별로 간결하게 정리해라.", task)


def writer_agent(task: str) -> str:
    """주어진 내용과 요구사항으로 글을 작성한다."""
    return _call("너는 작성 담당이다. 주어진 요구사항과 자료로 읽기 쉬운 글을 작성해라.", task)


def reviewer_agent(task: str) -> str:
    """주어진 글을 검토해 문제점과 개선점을 제시한다."""
    return _call("너는 검토 담당이다. 주어진 글의 오류, 빠진 점, 개선점을 구체적으로 지적해라.", task)
