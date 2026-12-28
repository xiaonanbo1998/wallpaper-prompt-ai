import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(autouse=True)
def tmp_secrets(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "app.db"))
    yield tmp_path


class FakeModel:
    """可编程的假 ChatModel：bind().ainvoke() 按 outcomes 依次抛出/返回。"""
    def __init__(self, outcomes):
        self.outcomes = list(outcomes)

    def bind(self, **kwargs):
        return self

    async def ainvoke(self, *args, **kwargs):
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def test_get_keys_empty(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.delenv("DASHSCOPE_API_KEY", raising=False)
    monkeypatch.delenv("ARK_API_KEY", raising=False)
    monkeypatch.delenv("ARK_CODING_API_KEY", raising=False)
    client = TestClient(app)
    resp = client.get("/api/settings/keys")
    assert resp.status_code == 200
    rows = resp.json()
    assert {r["provider"] for r in rows} == {"openai", "deepseek", "dashscope", "ark",
                                             "ark_coding"}
    assert all(r["configured"] is False and r["key"] is None for r in rows)


def test_post_key_success_saves(tmp_path, monkeypatch):
    from app.api import settings as settings_mod

    monkeypatch.setattr(settings_mod, "build_chat_model",
                        lambda p, k, n: FakeModel([{"ok": True}]))
    client = TestClient(app)
    resp = client.post("/api/settings/keys", json={"provider": "openai", "key": "sk-good"})
    assert resp.status_code == 200
    assert (tmp_path / "secrets.json").exists()
    keys = client.get("/api/settings/keys").json()
    assert {"provider": "openai", "configured": True, "key": "sk-good"} in keys


def test_post_key_invalid_401(tmp_path, monkeypatch):
    from app.api import settings as settings_mod

    monkeypatch.setattr(settings_mod, "build_chat_model",
                        lambda p, k, n: FakeModel([Exception("Error code: 401 - invalid key")]))
    client = TestClient(app)
    resp = client.post("/api/settings/keys", json={"provider": "openai", "key": "sk-bad"})
    assert resp.status_code == 400
    assert "key 无效" in resp.json()["detail"]
    assert not (tmp_path / "secrets.json").exists()  # 不落盘


def test_post_key_unsupported_model(tmp_path, monkeypatch):
    from app.api import settings as settings_mod

    monkeypatch.setattr(settings_mod, "build_chat_model",
                        lambda p, k, n: FakeModel([Exception(
                            "UnsupportedModel - The requested model does not support "
                            "the coding plan feature")]))
    client = TestClient(app)
    resp = client.post("/api/settings/keys", json={"provider": "ark_coding", "key": "ark-x"})
    assert resp.status_code == 400
    assert "不支持 Coding Plan" in resp.json()["detail"]
    assert not (tmp_path / "secrets.json").exists()


def test_post_key_model_not_open(tmp_path, monkeypatch):
    from app.api import settings as settings_mod

    monkeypatch.setattr(settings_mod, "build_chat_model",
                        lambda p, k, n: FakeModel([Exception(
                            "Error code: 404 - Your account has not activated the model doubao-seed")]))
    client = TestClient(app)
    resp = client.post("/api/settings/keys", json={"provider": "ark", "key": "ark-x"})
    assert resp.status_code == 400
    assert "未在火山方舟控制台开通" in resp.json()["detail"]
    assert not (tmp_path / "secrets.json").exists()


def test_post_key_timeout(tmp_path, monkeypatch):
    import asyncio

    from app.api import settings as settings_mod

    async def hang(*a, **k):
        await asyncio.sleep(99)

    class HangModel:
        def bind(self, **k):
            return self
        ainvoke = hang

    monkeypatch.setattr(settings_mod, "build_chat_model", lambda p, k, n: HangModel())
    monkeypatch.setattr(settings_mod, "VERIFY_TIMEOUT", 0.1)
    client = TestClient(app)
    resp = client.post("/api/settings/keys", json={"provider": "deepseek", "key": "sk-x"})
    assert resp.status_code == 400
    assert "网络超时" in resp.json()["detail"]


def test_delete_key(tmp_path):
    from app.services import secrets as secrets_mod

    secrets_mod.set_key("dashscope", "sk-del")
    client = TestClient(app)
    assert client.delete("/api/settings/keys/dashscope").status_code == 200
    assert secrets_mod.get_key("dashscope") is None
    assert client.delete("/api/settings/keys/unknown").status_code == 404
