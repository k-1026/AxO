"""Real Gemini API checks. Excluded by default; run with:  pytest -m live"""

import asyncio

import pytest

from app.config import load_config
from app.llm import LLMClient

pytestmark = pytest.mark.live


@pytest.fixture(scope="module")
def llm():
    return LLMClient.from_config(load_config())


def test_live_json(llm):
    schema = {"type": "object", "properties": {"answer": {"type": "string"}}, "required": ["answer"]}
    result = asyncio.run(llm.generate_json("1+1은? answer에 숫자로 답해.", schema, 0.0))
    assert "answer" in result.data


def test_live_search(llm):
    result = asyncio.run(llm.generate_with_search("2025년 한국 화장품 수출액은?", 0.0))
    assert result.text
    assert result.sources, "검색 출처(grounding)가 반환되지 않았습니다"
