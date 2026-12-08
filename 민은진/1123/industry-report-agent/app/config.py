"""Load environment variables (.env) and config/*.toml into one Config object.

No setting values live in this file: every value comes from .env or config/*.toml.
"""

from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping

from dotenv import dotenv_values

PROJECT_ROOT = Path(__file__).resolve().parent.parent

REQUIRED_ENV = (
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "APP_HOST",
    "APP_PORT",
    "DATA_DIR",
    "CONFIG_DIR",
    "PROMPTS_DIR",
    "SCHEMAS_DIR",
    "TEMPLATES_DIR",
    "LOG_LEVEL",
)
LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1")
REQUIRED_SETTINGS_SECTIONS = ("pipeline", "llm", "report")
REQUIRED_AGENT_KEYS = ("prompt", "schema", "output", "temperature", "tools")


class ConfigError(Exception):
    """Raised when .env or config files are missing or invalid."""


@dataclass(frozen=True)
class AgentConfig:
    name: str
    prompt: str
    schema: str
    output: str
    temperature: float
    tools: tuple[str, ...]
    extra: dict[str, Any] = field(default_factory=dict)  # agent-specific keys

    def require(self, key: str) -> Any:
        if key not in self.extra:
            raise ConfigError(f"agents.toml [{self.name}]에 '{key}' 항목이 필요합니다.")
        return self.extra[key]


@dataclass(frozen=True)
class Config:
    gemini_api_key: str
    gemini_model: str
    app_host: str
    app_port: int
    data_dir: Path
    config_dir: Path
    prompts_dir: Path
    schemas_dir: Path
    templates_dir: Path
    log_level: str
    settings: dict[str, Any]
    agents: dict[str, AgentConfig]

    @property
    def runs_dir(self) -> Path:
        return self.data_dir / "runs"

    def __repr__(self) -> str:  # never print the API key
        return f"Config(model={self.gemini_model!r}, host={self.app_host!r}, port={self.app_port})"


def _resolve(path_value: str, root: Path) -> Path:
    path = Path(path_value)
    return path if path.is_absolute() else (root / path).resolve()


def _read_toml(path: Path) -> dict[str, Any]:
    if not path.is_file():
        raise ConfigError(f"설정 파일이 없습니다: {path}")
    try:
        with path.open("rb") as f:
            return tomllib.load(f)
    except tomllib.TOMLDecodeError as e:
        raise ConfigError(f"설정 파일 형식 오류 ({path.name}): {e}") from e


def _parse_agents(raw: dict[str, Any]) -> dict[str, AgentConfig]:
    if not raw:
        raise ConfigError("agents.toml에 에이전트가 하나도 없습니다.")
    agents: dict[str, AgentConfig] = {}
    for name, entry in raw.items():
        missing = [k for k in REQUIRED_AGENT_KEYS if k not in entry]
        if missing:
            raise ConfigError(f"agents.toml [{name}]에 누락된 항목: {', '.join(missing)}")
        agents[name] = AgentConfig(
            name=name,
            prompt=str(entry["prompt"]),
            schema=str(entry["schema"]),
            output=str(entry["output"]),
            temperature=float(entry["temperature"]),
            tools=tuple(entry["tools"]),
            extra={k: v for k, v in entry.items() if k not in REQUIRED_AGENT_KEYS},
        )
    return agents


def load_config(
    env: Mapping[str, str | None] | None = None,
    root: Path = PROJECT_ROOT,
) -> Config:
    """Build Config.

    env: values to use instead of the real environment (for tests).
         When None, reads <root>/.env, then lets real OS environment variables override it.
    """
    if env is None:
        values: dict[str, str | None] = dict(dotenv_values(root / ".env"))
        values.update({k: os.environ[k] for k in REQUIRED_ENV if k in os.environ})
    else:
        values = dict(env)

    missing = [k for k in REQUIRED_ENV if not (values.get(k) or "").strip()]
    if missing:
        raise ConfigError(
            "필수 환경변수가 비어 있습니다: " + ", ".join(missing)
            + " (.env.example을 참고해 .env를 작성하세요)"
        )
    v = {k: str(values[k]).strip() for k in REQUIRED_ENV}

    if v["APP_HOST"] not in LOCAL_HOSTS:
        raise ConfigError(
            f"APP_HOST={v['APP_HOST']} 는 허용되지 않습니다. 로컬 전용 서비스이므로 "
            f"{', '.join(LOCAL_HOSTS)} 중 하나를 사용하세요."
        )
    try:
        port = int(v["APP_PORT"])
    except ValueError as e:
        raise ConfigError(f"APP_PORT는 숫자여야 합니다: {v['APP_PORT']}") from e

    config_dir = _resolve(v["CONFIG_DIR"], root)
    settings = _read_toml(config_dir / "settings.toml")
    missing_sections = [s for s in REQUIRED_SETTINGS_SECTIONS if s not in settings]
    if missing_sections:
        raise ConfigError(f"settings.toml에 누락된 섹션: {', '.join(missing_sections)}")
    agents = _parse_agents(_read_toml(config_dir / "agents.toml"))

    return Config(
        gemini_api_key=v["GEMINI_API_KEY"],
        gemini_model=v["GEMINI_MODEL"],
        app_host=v["APP_HOST"],
        app_port=port,
        data_dir=_resolve(v["DATA_DIR"], root),
        config_dir=config_dir,
        prompts_dir=_resolve(v["PROMPTS_DIR"], root),
        schemas_dir=_resolve(v["SCHEMAS_DIR"], root),
        templates_dir=_resolve(v["TEMPLATES_DIR"], root),
        log_level=v["LOG_LEVEL"].upper(),
        settings=settings,
        agents=agents,
    )
