from app.config import Settings


def test_settings_defaults():
    s = Settings()
    assert s.uploads_ttl_days == 7
    assert s.uploads_max_bytes == 3 * 1024**3
    assert s.default_model == "gpt-4o"


def test_settings_env_override(monkeypatch):
    monkeypatch.setenv("DEFAULT_MODEL", "deepseek-chat")
    s = Settings()
    assert s.default_model == "deepseek-chat"


def test_settings_ignores_unknown_env_vars(monkeypatch):
    # extra="ignore"：.env 里用户自写的 OPENAI_API_KEY 等变量不再导致启动 ValidationError
    monkeypatch.setenv("OPENAI_API_KEY", "sk-whatever")
    s = Settings()
    assert s.default_model == "gpt-4o"
