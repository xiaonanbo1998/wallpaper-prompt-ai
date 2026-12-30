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
    # 可用性检查前置：测试环境必须存在 key，get_llm 用桩替代避免真实构造
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(chat_mod, "get_llm", lambda name: None)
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


def test_chat_error_event(monkeypatch, tmp_path):
    from sqlmodel import SQLModel, Session, create_engine, select

    from app.storage import db as db_mod
    from app.storage.models import MessageRecord

    # 隔离到临时数据库：错误轮会落库，避免污染真实 data/app.db
    monkeypatch.setattr(db_mod, "_engine", None)

    def fake_engine():
        engine = create_engine(f"sqlite:///{tmp_path}/e.db")
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", fake_engine)

    from app.api import chat as chat_mod

    def boom(**kw):
        raise RuntimeError("api down")

    monkeypatch.setattr(chat_mod, "build_graph", boom)
    # 通过可用性检查，让 build_graph 的异常触发错误事件
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(chat_mod, "get_llm", lambda name: None)
    client = TestClient(app)
    resp = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "16:9"}, "dialogue": "画个夜景", "target_model": "gpt"})
    events = parse_sse(resp.text)
    err = next(d for k, d in events if k == "error")
    assert err["code"] == "llm_error"
    assert err["retryable"] is True
    assert err["message"] == "api down"
    # 错误轮落库：user + error 两条消息，刷新/重进后错误提示不丢
    with Session(db_mod.get_engine()) as s:
        msgs = list(s.exec(select(MessageRecord).order_by(MessageRecord.id)))
        assert [m.role for m in msgs] == ["user", "error"]
        assert msgs[0].text == "画个夜景"
        assert msgs[1].text == "生成失败：api down"


def test_chat_missing_key_friendly_error(monkeypatch, tmp_path):
    from sqlmodel import SQLModel, create_engine

    from app.storage import db as db_mod
    monkeypatch.setattr(db_mod, "_engine", None)

    def fake_engine():
        engine = create_engine(f"sqlite:///{tmp_path}/m.db")
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", fake_engine)

    from app.api import chat as chat_mod

    # 请求显式指定 gpt-4o，但无 OPENAI_API_KEY → 拦截并提示
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    client = TestClient(app)
    resp = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "16:9"}, "dialogue": "",
        "target_model": "gpt", "llm_name": "gpt-4o"})
    events = parse_sse(resp.text)
    err = next(d for k, d in events if k == "error")
    assert err["code"] == "llm_error"
    assert err["retryable"] is True
    assert "缺少 API key" in err["message"]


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


def test_chat_forwards_image_description(tmp_path, monkeypatch):
    """端点应把请求里的 image_description 原样传入图状态（前端分析描述链路）。"""
    from sqlmodel import SQLModel, create_engine

    from app.storage import db as db_mod
    monkeypatch.setattr(db_mod, "_engine", None)

    def fake_engine():
        engine = create_engine(f"sqlite:///{tmp_path}/d.db")
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", fake_engine)

    from app.api import chat as chat_mod

    recorded = {}

    def fake_build(llm=None):
        class FakeGraph:
            async def astream(self, state, **kwargs):
                recorded["image_description"] = state.get("image_description")
                yield ("values", {"prompt": "ok", "issues": [], "image_config": {}})

        return FakeGraph()

    monkeypatch.setattr(chat_mod, "build_graph", fake_build)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(chat_mod, "get_llm", lambda name: None)
    client = TestClient(app)
    resp = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "16:9"}, "dialogue": "给我一张夜景壁纸",
        "image_description": "测试画面描述", "target_model": "gpt"})
    assert resp.status_code == 200
    events = parse_sse(resp.text)
    assert any(k == "final" for k, _ in events)
    assert recorded["image_description"] == "测试画面描述"


def test_build_history_window():
    from app.api.chat import build_history_window

    # 12 轮问答（24 条消息）：只保留最近 10 轮
    # 倒数第 11 个 user 是 t2（偶数位），从其后切片 → 带入其 assistant 回复 t3，共 21 条
    msgs = [{"role": r, "text": f"t{i}"} for i, r in enumerate(["user", "assistant"] * 12)]
    window = build_history_window(msgs, max_turns=10)
    assert len(window) == 21
    assert window[0] == {"role": "assistant", "text": "t3"}
    assert [m for m in window if m["role"] == "user"] == msgs[4:23:2]  # 恰好 10 个 user 提问
    assert window[-1]["text"] == "t23"  # 保留最近的

    # 不足 10 轮（3 轮 6 条消息）：全量返回
    few = [{"role": r, "text": f"t{i}"} for i, r in enumerate(["user", "assistant"] * 3)]
    assert build_history_window(few, max_turns=10) == few

    # max_turns<=0：返回空
    assert build_history_window(few, max_turns=0) == []
    assert build_history_window(few, max_turns=-1) == []


def test_chat_streams_delta_events(tmp_path, monkeypatch):
    """补齐的规格出现在流式增量、最终文本和会话历史中。"""
    from langchain_core.messages import AIMessageChunk
    from sqlmodel import SQLModel, Session, create_engine, select

    from app.storage import db as db_mod
    from app.storage.models import MessageRecord
    monkeypatch.setattr(db_mod, "_engine", None)

    def fake_engine():
        engine = create_engine(f"sqlite:///{tmp_path}/s.db")
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", fake_engine)

    from app.api import chat as chat_mod

    class FakeLLM:
        def stream(self, messages):
            yield AIMessageChunk(content="雨夜")
            yield AIMessageChunk(content="霓虹街景")

    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(chat_mod, "get_llm", lambda name: FakeLLM())
    client = TestClient(app)
    resp = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "2:3", "resolution": "1080p"},
        "dialogue": "", "target_model": "gpt"})
    events = parse_sse(resp.text)
    kinds = [k for k, _ in events]
    deltas = [d["text"] for k, d in events if k == "delta"]
    assert deltas == ["雨夜", "霓虹街景", "。画幅比例为 2:3，分辨率为 1080p。"]
    # 首个 delta 前有 drafting 阶段事件（stage 事件 data.stage == "drafting"）
    first_delta = kinds.index("delta")
    assert any(k == "stage" and d.get("stage") == "drafting"
               for k, d in events[:first_delta])
    final = next(d for k, d in events if k == "final")
    assert final["prompt"] == "".join(deltas)
    with Session(db_mod.get_engine()) as s:
        assistant = s.exec(select(MessageRecord).where(MessageRecord.role == "assistant")).one()
        assert assistant.text == final["prompt"]


def test_chat_persists_conversation(monkeypatch, tmp_path):
    from sqlmodel import Session, SQLModel, create_engine, select
    from sqlalchemy.pool import StaticPool

    from app.api import chat as chat_mod
    from app.graph.state import ChatState  # noqa: F401 确认 history 字段已定义
    from app.storage import db as db_mod

    monkeypatch.setattr(db_mod, "_engine", None)

    # 请求与断言块共用同一个内存库：get_engine 可能被多次调用，必须复用同一 engine
    box = []

    def pooled_engine():
        if not box:
            engine = create_engine("sqlite://", connect_args={"check_same_thread": False},
                                   poolclass=StaticPool)
            SQLModel.metadata.create_all(engine)
            box.append(engine)
        return box[0]

    monkeypatch.setattr(db_mod, "get_engine", pooled_engine)

    def fake_build(llm=None):
        from langgraph.graph import END, StateGraph
        from app.graph.state import ChatState

        g = StateGraph(ChatState)
        g.add_node("parse_config", lambda s: {"prompt": "第二轮提示词", "issues": [],
                                              "image_config": s["image_config"]})
        g.set_entry_point("parse_config")
        g.add_edge("parse_config", END)
        return g.compile()

    monkeypatch.setattr(chat_mod, "build_graph", fake_build)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(chat_mod, "get_llm", lambda name: None)

    # 第一轮：无 conversation_id → 自动建会话（title=对话文本截断）
    client = TestClient(app)
    resp1 = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "16:9", "resolution": "4K"},
        "dialogue": "画一个雨夜的赛博朋克城市壁纸，霓虹感强一点",
        "target_model": "gpt",
        "image_purposes": ["analyze"]})
    events1 = parse_sse(resp1.text)
    final1 = next(d for k, d in events1 if k == "final")
    cid = final1["conversation_id"]
    assert isinstance(cid, int)

    # 第二轮：带 conversation_id → 同会话追加，history 传入图
    seen_states = []

    def fake_build2(llm=None):
        from langgraph.graph import END, StateGraph
        from app.graph.state import ChatState

        g = StateGraph(ChatState)

        def node(s):
            seen_states.append(s)
            return {"prompt": "ok", "issues": [], "image_config": s["image_config"]}
        g.add_node("parse_config", node)
        g.set_entry_point("parse_config")
        g.add_edge("parse_config", END)
        return g.compile()

    monkeypatch.setattr(chat_mod, "build_graph", fake_build2)
    resp2 = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "16:9", "resolution": "4K"},
        "dialogue": "换个暖色调",
        "target_model": "gpt",
        "conversation_id": cid})
    events2 = parse_sse(resp2.text)
    final2 = next(d for k, d in events2 if k == "final")
    assert final2["conversation_id"] == cid
    assert seen_states[0]["history"] == [
        {"role": "user", "text": "画一个雨夜的赛博朋克城市壁纸，霓虹感强一点"},
        {"role": "assistant", "text": "第二轮提示词"}]

    # 落库断言：2 条 user + 2 条 assistant，会话 title 是首轮文本截断
    from app.storage.db import get_engine
    from app.storage.models import ConversationRecord, MessageRecord
    with Session(get_engine()) as s:
        conv = s.get(ConversationRecord, cid)
        assert conv.title == "画一个雨夜的赛博朋克城市壁纸，霓虹感强一点"[:20]
        msgs = list(s.exec(select(MessageRecord)
                           .where(MessageRecord.conversation_id == cid)
                           .order_by(MessageRecord.id)))
        assert [m.role for m in msgs] == ["user", "assistant", "user", "assistant"]
        assert msgs[0].image_purposes_json == '["analyze"]'
        # user 消息持久化发送时刻参数快照（前端历史还原配置 tags 用）
        import json as _json
        cfg = _json.loads(msgs[0].image_config_json)
        assert cfg["aspect_ratio"] == "16:9"
        assert cfg["resolution"] == "4K"


def test_chat_purposes_padded(monkeypatch):
    # purposes 少于图片数时按 analyze 补齐（purposes 与图片一一对应）
    from app.api.chat import _normalize_purposes
    assert _normalize_purposes(["basis"], 3) == ["basis", "analyze", "analyze"]
    assert _normalize_purposes([], 2) == ["analyze", "analyze"]


def test_failed_first_turn_reports_its_conversation_for_retry(monkeypatch, tmp_path):
    from sqlalchemy.pool import StaticPool
    from sqlmodel import SQLModel, Session, create_engine, select

    from app.api import chat as chat_mod
    from app.storage import db as db_mod
    from app.storage.models import ConversationRecord, MessageRecord

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False},
                           poolclass=StaticPool)
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(db_mod, "get_engine", lambda: engine)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(chat_mod, "get_llm", lambda name: None)

    def boom(**kwargs):
        raise RuntimeError("api down")

    monkeypatch.setattr(chat_mod, "build_graph", boom)
    client = TestClient(app)
    body = {"image_config": {}, "dialogue": "蓝莓壁纸", "target_model": "gpt"}
    events = parse_sse(client.post("/api/chat", json=body).text)
    error = next(data for event, data in events if event == "error")
    cid = error["conversation_id"]
    assert isinstance(cid, int)
    with Session(engine) as session:
        assert session.get(ConversationRecord, cid) is not None

    retry = parse_sse(client.post("/api/chat", json={**body, "conversation_id": cid}).text)
    assert next(data for event, data in retry if event == "error")["conversation_id"] == cid
    with Session(engine) as session:
        assert len(list(session.exec(select(ConversationRecord)))) == 1
        messages = list(session.exec(select(MessageRecord).order_by(MessageRecord.id)))
        assert [m.role for m in messages] == ["user", "error", "user", "error"]


def test_chat_automatically_uses_an_available_model(monkeypatch, tmp_path):
    from sqlalchemy.pool import StaticPool
    from sqlmodel import SQLModel, create_engine

    from app.api import chat as chat_mod
    from app.storage import db as db_mod

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False},
                           poolclass=StaticPool)
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(db_mod, "get_engine", lambda: engine)
    monkeypatch.setattr(chat_mod, "model_available",
                        lambda info: info.name == "deepseek-chat")
    seen = []
    monkeypatch.setattr(chat_mod, "get_llm", lambda name: seen.append(name))

    class FakeGraph:
        async def astream(self, state, **kwargs):
            yield ("values", {"prompt": "ok", "image_config": state["image_config"]})

    monkeypatch.setattr(chat_mod, "build_graph", lambda llm: FakeGraph())
    client = TestClient(app)
    response = client.post("/api/chat", json={
        "image_config": {}, "dialogue": "蓝莓壁纸", "target_model": "gpt",
    })
    final = next(data for event, data in parse_sse(response.text) if event == "final")
    assert seen == ["deepseek-chat"]
    assert final["llm_used"] == "deepseek-chat"

    response = client.post("/api/chat", json={
        "image_config": {}, "dialogue": "蓝莓壁纸", "target_model": "gpt",
        "llm_name": "gpt-4o",
    })
    error = next(data for event, data in parse_sse(response.text) if event == "error")
    assert "gpt-4o 缺少 API key" in error["message"]
