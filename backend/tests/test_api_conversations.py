# backend/tests/test_api_conversations.py
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_conversation_crud_flow(monkeypatch):
    from sqlmodel import SQLModel, create_engine

    from app.storage import db as db_mod
    monkeypatch.setattr(db_mod, "_engine", None)

    def pooled_engine():
        # sqlite:// 内存库跨 Session 不共享；用 StaticPool 单连接共享
        from sqlalchemy.pool import StaticPool
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False},
                               poolclass=StaticPool)
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", pooled_engine)

    created = client.post("/api/conversations", json={"title": "我的会话"}).json()
    assert created["title"] == "我的会话"
    cid = created["id"]
    assert client.post("/api/conversations", json={}).json()["title"] == "新会话"

    detail = client.get(f"/api/conversations/{cid}").json()
    assert detail["messages"] == []

    # PATCH 改名 + 置顶
    patched = client.patch(f"/api/conversations/{cid}",
                           json={"title": "改名了", "pinned": True}).json()
    assert patched["title"] == "改名了" and patched["pinned"] is True

    # 列表过滤
    assert client.get("/api/conversations", params={"query": "改名"}).json()[0]["id"] == cid

    assert client.delete(f"/api/conversations/{cid}").status_code == 200
    assert client.get(f"/api/conversations/{cid}").status_code == 404
    assert client.delete(f"/api/conversations/{cid}").status_code == 404


def test_patch_404(monkeypatch):
    from sqlmodel import SQLModel, create_engine
    from sqlalchemy.pool import StaticPool

    from app.storage import db as db_mod
    monkeypatch.setattr(db_mod, "_engine", None)

    def pooled_engine():
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False},
                               poolclass=StaticPool)
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", pooled_engine)
    assert client.patch("/api/conversations/12345", json={"title": "x"}).status_code == 404
    assert client.get("/api/conversations/12345").status_code == 404
