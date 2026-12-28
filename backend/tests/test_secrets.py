import os

import pytest

from app.services import secrets


@pytest.fixture(autouse=True)
def tmp_secrets(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "app.db"))
    yield tmp_path


def test_set_and_get(tmp_path):
    secrets.set_key("openai", "sk-test123")
    assert secrets.get_key("openai") == "sk-test123"
    assert (tmp_path / "secrets.json").exists()


def test_get_key_falls_back_to_env(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-env456")
    assert secrets.get_key("openai") == "sk-env456"


def test_secrets_override_env(monkeypatch):
    monkeypatch.setenv("DASHSCOPE_API_KEY", "sk-env")
    secrets.set_key("dashscope", "sk-file")
    assert secrets.get_key("dashscope") == "sk-file"


def test_delete_key(tmp_path):
    secrets.set_key("deepseek", "sk-1")
    secrets.delete_key("deepseek")
    assert secrets.get_key("deepseek") is None


def test_corrupt_file_treated_as_empty(tmp_path):
    (tmp_path / "secrets.json").write_text("{not json", encoding="utf-8")
    assert secrets.get_key("openai") is None
    secrets.set_key("openai", "sk-2")  # 重建
    assert secrets.get_key("openai") == "sk-2"


def test_all_keys_merges_known_providers(monkeypatch):
    for name in ("OPENAI_API_KEY", "DEEPSEEK_API_KEY", "DASHSCOPE_API_KEY", "ARK_API_KEY",
                 "ARK_CODING_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    secrets.set_key("deepseek", "sk-d")
    assert secrets.all_keys() == {"deepseek": "sk-d"}


def test_registry_uses_secrets_key(monkeypatch):
    from app.llm import registry

    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    secrets.set_key("openai", "sk-from-file")
    llm = registry.get_llm("gpt-4o")
    assert llm is not None
