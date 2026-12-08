import pytest

from app.config import ConfigError, load_config


def test_loads_env_and_toml(project_copy, base_env):
    cfg = load_config(env=base_env, root=project_copy)
    assert cfg.gemini_model == base_env["GEMINI_MODEL"]
    assert cfg.app_port == int(base_env["APP_PORT"])
    assert cfg.data_dir == (project_copy / "data").resolve()
    assert cfg.runs_dir == cfg.data_dir / "runs"
    assert "pipeline" in cfg.settings
    assert "research" in cfg.agents
    assert "google_search" in cfg.agents["research"].tools


def test_reads_dotenv_file(project_copy, base_env, monkeypatch):
    for key in base_env:
        monkeypatch.delenv(key, raising=False)
    (project_copy / ".env").write_text(
        "\n".join(f"{k}={v}" for k, v in base_env.items()), encoding="utf-8"
    )
    cfg = load_config(root=project_copy)
    assert cfg.gemini_api_key == "test-key"


def test_repr_hides_api_key(project_copy, base_env):
    cfg = load_config(env=base_env, root=project_copy)
    assert "test-key" not in repr(cfg)


@pytest.mark.parametrize("key", ["GEMINI_API_KEY", "GEMINI_MODEL", "DATA_DIR"])
def test_missing_env_raises(project_copy, base_env, key):
    base_env[key] = ""
    with pytest.raises(ConfigError, match=key):
        load_config(env=base_env, root=project_copy)


def test_non_local_host_rejected(project_copy, base_env):
    base_env["APP_HOST"] = "0.0.0.0"
    with pytest.raises(ConfigError, match="APP_HOST"):
        load_config(env=base_env, root=project_copy)


def test_bad_port_rejected(project_copy, base_env):
    base_env["APP_PORT"] = "abc"
    with pytest.raises(ConfigError, match="APP_PORT"):
        load_config(env=base_env, root=project_copy)


def test_missing_settings_file(project_copy, base_env):
    (project_copy / "config" / "settings.toml").unlink()
    with pytest.raises(ConfigError, match="settings.toml"):
        load_config(env=base_env, root=project_copy)


def test_agent_missing_key(project_copy, base_env):
    (project_copy / "config" / "agents.toml").write_text(
        '[market]\nprompt = "market.md"\n', encoding="utf-8"
    )
    with pytest.raises(ConfigError, match="market"):
        load_config(env=base_env, root=project_copy)
