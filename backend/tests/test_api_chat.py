import json

from fastapi.testclient import TestClient

from app.main import app


def parse_sse(text):
    events = []
    for block in text.strip().split("\n\n"):
        lines = block.strip().splitlines()
        event = next(l[7:] for l in lines if l.startswith("event: "))
        data = json.loads(next(l[6:] for l in lines if l.startswith("data: ")))
        events.append((event, data))
    return events


def test_chat_stream(tmp_path, monkeypatch):
    from sqlmodel import SQLModel, create_engine

    from app.storage import db as db_mod
    # 隔离到临时数据库，避免污染真实 data/app.db
    monkeypatch.setattr(db_mod, "_engine", None)

    def fake_engine():
        engine = create_engine(f"sqlite:///{tmp_path}/c.db")
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", fake_engine)

    from app.api import chat as chat_mod

    def fake_build(llm=None):
        from langgraph.graph import END, StateGraph

        from app.graph.state import ChatState

        g = StateGraph(ChatState)
        g.add_node("parse_config", lambda s: {"prompt": "测试提示词", "issues": [],
                                              "image_config": s["image_config"]})
        g.set_entry_point("parse_config")
        g.add_edge("parse_config", END)
        return g.compile()

    monkeypatch.setattr(chat_mod, "build_graph", fake_build)
    client = TestClient(app)
    resp = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "16:9", "resolution": "4K"},
        "dialogue": "", "target_model": "gpt"})
    assert resp.status_code == 200
    events = parse_sse(resp.text)
    kinds = [e[0] for e in events]
    assert "final" in kinds
    final = next(d for k, d in events if k == "final")
    assert final["prompt"] == "测试提示词"
    assert final["llm_used"]  # 记录了使用的模型名
    # final 成功后写入 HistoryRepo
    from sqlmodel import Session, select

    from app.storage.db import get_engine
    from app.storage.models import HistoryRecord

    with Session(get_engine()) as s:
        rows = list(s.exec(select(HistoryRecord)))
    assert len(rows) == 1
    assert rows[0].prompt == "测试提示词"
    assert rows[0].target_model == "gpt"
    assert rows[0].llm_used == final["llm_used"]


def test_chat_error_event(monkeypatch):
    from app.api import chat as chat_mod

    def boom(**kw):
        raise RuntimeError("api down")

    monkeypatch.setattr(chat_mod, "build_graph", boom)
    client = TestClient(app)
    resp = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "16:9"}, "dialogue": "", "target_model": "gpt"})
    events = parse_sse(resp.text)
    err = next(d for k, d in events if k == "error")
    assert err["code"] == "llm_error"
    assert err["retryable"] is True


def test_resolve_preset_user_template_wins(tmp_path, monkeypatch):
    """同名时用户模板优先于内置预设；无同名用户模板时回退内置预设。"""
    from sqlmodel import SQLModel, Session, create_engine

    from app.storage import db as db_mod
    monkeypatch.setattr(db_mod, "_engine", None)

    def fake_engine():
        engine = create_engine(f"sqlite:///{tmp_path}/p.db")
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", fake_engine)

    from app.storage.models import TemplateRecord
    from app.storage.sqlite import SqliteTemplateRepo

    with Session(db_mod.get_engine()) as s:
        # 与内置预设「赛博朋克夜景」同名 → 用户模板应胜出
        SqliteTemplateRepo(s).save(TemplateRecord(
            name="赛博朋克夜景", aspect_ratio="1:1", resolution="2K",
            style="用户自定义风格"))

    from app.api.chat import _resolve_preset

    user = _resolve_preset("赛博朋克夜景")
    assert user["style"] == "用户自定义风格"
    assert "id" not in user

    builtin = _resolve_preset("吉卜力手绘")
    assert builtin["name"] == "吉卜力手绘"

    assert _resolve_preset(None) is None
    assert _resolve_preset("不存在的预设") is None
