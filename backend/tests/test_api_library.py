from fastapi.testclient import TestClient

from app.main import app


def test_list_builtin_presets():
    client = TestClient(app)
    resp = client.get("/api/presets")
    assert resp.status_code == 200
    assert len(resp.json()) >= 3


def test_template_roundtrip(tmp_path, monkeypatch):
    from sqlmodel import SQLModel, create_engine

    from app.storage import db as db_mod
    # 隔离到临时数据库，避免污染真实 data/app.db
    monkeypatch.setattr(db_mod, "_engine", None)

    def fake_engine():
        engine = create_engine(f"sqlite:///{tmp_path}/t.db")
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", fake_engine)
    client = TestClient(app)
    resp = client.post("/api/templates", json={
        "name": "测试模板", "aspect_ratio": "16:9", "resolution": "4K",
        "style": "赛博朋克", "color_tone": "冷色", "texture": "写实",
        "extra": "", "target_model": "kling", "remark": ""})
    assert resp.status_code == 200
    tid = resp.json()["id"]
    # 确认确实读写到了 tmp 数据库（重新走一次请求路径验证）
    assert client.get("/api/templates").json()[0]["name"] == "测试模板"
    assert client.delete(f"/api/templates/{tid}").status_code == 200
    assert client.get("/api/templates").json() == []
