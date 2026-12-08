import json
import shutil
from pathlib import Path
from typing import Any

import pytest

from app.config import PROJECT_ROOT, load_config
from app.llm import LLMResult
from app.storage import RunStorage

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


@pytest.fixture
def project_copy(tmp_path: Path) -> Path:
    """A temp project root holding copies of the real config/, prompts/, schemas/ folders."""
    for folder in ("config", "prompts", "schemas", "templates"):
        shutil.copytree(PROJECT_ROOT / folder, tmp_path / folder)
    shutil.copy(PROJECT_ROOT / "디자인시스템.md", tmp_path / "디자인시스템.md")
    return tmp_path


@pytest.fixture
def base_env() -> dict[str, str]:
    """A complete, valid set of env values (fake API key, relative paths)."""
    example = (PROJECT_ROOT / ".env.example").read_text(encoding="utf-8")
    env = {}
    for line in example.splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip()
    env["GEMINI_API_KEY"] = "test-key"
    return env


@pytest.fixture
def cfg(project_copy, base_env):
    """Strict mode by default (errors raise); lenient-mode tests switch it on themselves."""
    c = load_config(env=base_env, root=project_copy)
    c.settings["pipeline"]["continue_on_error"] = False
    c.settings["pipeline"]["research_mode"] = "per_query"
    c.settings["pdf"]["enabled"] = False
    return c


@pytest.fixture
def storage(cfg):
    return RunStorage(cfg.runs_dir)


class FakeLLM:
    """Returns queued JSON responses in order and records the prompts it received."""

    def __init__(self, responses: list[Any]):
        self.responses = list(responses)
        self.prompts: list[str] = []

    async def generate_json(self, user_prompt, schema, temperature, system_prompt=None):
        self.prompts.append(user_prompt)
        data = self.responses.pop(0)
        return LLMResult(text=json.dumps(data, ensure_ascii=False), data=data,
                         input_tokens=10, output_tokens=20, duration_ms=5)


@pytest.fixture
def fake_llm_factory():
    return FakeLLM
