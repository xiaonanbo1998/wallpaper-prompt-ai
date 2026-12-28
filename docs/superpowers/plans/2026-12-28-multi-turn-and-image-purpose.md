# 多轮会话 + 图片用途切换（含界面重设计）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 对话历史持久化为可管理的会话（SQLite + 侧边栏），每次生成携带最近 10 轮进入 LLM；每张上传图片可切换用途（分析风格 / 生成依据）；界面重设计为三栏 Teal on paper。

**Architecture:** 后端新增 `conversations`/`messages` 两表 + `ConversationRepo`（Protocol + SQLite 实现），chat 生成成功后在请求侧持久化两轮消息并拼装历史窗口（LangGraph 节点保持纯函数，只透传 `history`）；前端新增会话侧栏组件与 `conversationStore`，重构 ChatPanel/App/PresetCards/HistoryList。

**Tech Stack:** FastAPI / SQLModel / LangGraph（后端），React 18 + AntD 5 + Zustand + Tailwind 3（前端，preflight 关闭）。

**Spec:** `docs/superpowers/specs/2026-12-28-multi-turn-and-image-purpose-design.md`

## Global Constraints

- 包管理用 uv，全路径 `C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe`；测试命令 `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v`
- PyPI 镜像：装包时 `UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple`
- 测试隔离：monkeypatch `app.storage.db._engine = None` 并桩掉 `get_engine`（参照 `backend/tests/test_api_chat.py:12-22` 的既有模式）
- 提交信息中文，带 `Co-Authored-By: Claude Code <noreply@anthropic.com>`
- Tailwind preflight 必须保持关闭；AntD 5 无 `Select mode="combobox"`（多选输入用 AutoComplete）
- 前端构建验证：`cd frontend && npm run build`
- 配色 token（全前端统一）：bg/面板 `#ffffff`，分隔线 `#d9dcdb`，ink `#2b3a3c`，muted `#4c4c4c`，accent `#04535e`，accent-soft `#e2ecec`；AntD `ConfigProvider theme.token.colorPrimary = '#04535e'`，圆角 8px
- SSE 协议不变：`stage` → `final`/`error`；`final` 事件新增 `conversation_id` 字段
- 单文件改动过大时允许拆文件，但保持既有目录约定（api/graph/storage/services）

---

### Task 1: 会话数据模型与 ConversationRepo

**Files:**
- Modify: `backend/app/storage/models.py`
- Modify: `backend/app/storage/interfaces.py`
- Modify: `backend/app/storage/sqlite.py`
- Test: `backend/tests/test_conversation_repo.py`

**Interfaces:**
- Consumes: 现有 `utcnow()`（`storage/models.py`）
- Produces: `ConversationRecord`、`MessageRecord`（SQLModel 表）；`ConversationRepo` Protocol（方法：`list_all(query: str = "") -> list[ConversationRecord]`、`get(conv_id: int) -> ConversationRecord | None`、`list_messages(conv_id: int) -> list[MessageRecord]`、`save(rec) -> ConversationRecord`、`add_message(rec: MessageRecord) -> MessageRecord`、`delete(conv_id: int) -> bool`、`touch(conv_id: int) -> None`）；实现类 `SqliteConversationRepo(session: Session)`

- [ ] **Step 1: 写失败测试**

```python
# backend/tests/test_conversation_repo.py
from sqlmodel import Session, SQLModel, create_engine

from app.storage.models import ConversationRecord, MessageRecord
from app.storage.sqlite import SqliteConversationRepo


def make_session():
    engine = create_engine("sqlite://", echo=False)
    SQLModel.metadata.create_all(engine)
    return Session(engine)


def test_save_and_get():
    with make_session() as s:
        repo = SqliteConversationRepo(s)
        conv = repo.save(ConversationRecord(title="赛博朋克城市夜景"))
        assert conv.id is not None
        got = repo.get(conv.id)
        assert got.title == "赛博朋克城市夜景"
        assert got.pinned is False
        assert repo.get(999) is None


def test_add_message_and_list_messages():
    with make_session() as s:
        repo = SqliteConversationRepo(s)
        conv = repo.save(ConversationRecord(title="t"))
        repo.add_message(MessageRecord(conversation_id=conv.id, role="user",
                                       text="画一个雨夜", image_ids_json='["a1"]',
                                       image_purposes_json='["analyze"]'))
        repo.add_message(MessageRecord(conversation_id=conv.id, role="assistant", text="提示词…"))
        msgs = repo.list_messages(conv.id)
        assert [m.role for m in msgs] == ["user", "assistant"]  # created_at 升序
        assert msgs[0].image_ids_json == '["a1"]'
        assert msgs[0].image_purposes_json == '["analyze"]'


def test_list_all_order_and_query():
    with make_session() as s:
        repo = SqliteConversationRepo(s)
        c1 = repo.save(ConversationRecord(title="吉卜力雪山"))
        c2 = repo.save(ConversationRecord(title="赛博城市"))
        repo.touch(c1.id)
        assert repo.list_all()[0].id == c1.id  # touch 后 updated_at 最新在前
        repo.save(ConversationRecord(id=c2.id, title="赛博城市", pinned=True,
                                     created_at=c2.created_at, updated_at=c2.updated_at))
        assert repo.list_all()[0].id == c2.id  # pinned 优先
        assert [c.title for c in repo.list_all(query="赛博")] == ["赛博城市"]
        assert len(repo.list_all(query="不存在的标题")) == 0


def test_rename_and_pin():
    with make_session() as s:
        repo = SqliteConversationRepo(s)
        conv = repo.save(ConversationRecord(title="旧标题"))
        repo.save(ConversationRecord(id=conv.id, title="新标题", pinned=True,
                                     created_at=conv.created_at, updated_at=conv.updated_at))
        got = repo.get(conv.id)
        assert got.title == "新标题"
        assert got.pinned is True


def test_delete_cascades_messages():
    with make_session() as s:
        repo = SqliteConversationRepo(s)
        conv = repo.save(ConversationRecord(title="t"))
        repo.add_message(MessageRecord(conversation_id=conv.id, role="user", text="x"))
        assert repo.delete(conv.id) is True
        assert repo.get(conv.id) is None
        assert repo.list_messages(conv.id) == []
        assert repo.delete(conv.id) is False
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_conversation_repo.py -v`
Expected: FAIL（`ImportError: cannot import name 'ConversationRecord'`）

- [ ] **Step 3: 最小实现**

`backend/app/storage/models.py` 追加：

```python
class ConversationRecord(SQLModel, table=True):
    __tablename__ = "conversations"
    id: int | None = Field(default=None, primary_key=True)
    title: str
    pinned: bool = False
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class MessageRecord(SQLModel, table=True):
    __tablename__ = "messages"
    id: int | None = Field(default=None, primary_key=True)
    conversation_id: int = Field(index=True, foreign_key="conversations.id")
    role: str  # "user" | "assistant"
    text: str
    image_ids_json: str = "[]"
    image_purposes_json: str = "[]"
    created_at: datetime = Field(default_factory=utcnow)
```

`backend/app/storage/interfaces.py` 追加：

```python
class ConversationRepo(Protocol):
    def list_all(self, query: str = "") -> list[ConversationRecord]: ...
    def get(self, conv_id: int) -> ConversationRecord | None: ...
    def list_messages(self, conv_id: int) -> list[MessageRecord]: ...
    def save(self, rec: ConversationRecord) -> ConversationRecord: ...
    def add_message(self, rec: MessageRecord) -> MessageRecord: ...
    def delete(self, conv_id: int) -> bool: ...
    def touch(self, conv_id: int) -> None: ...
```

`backend/app/storage/sqlite.py` 追加：

```python
from datetime import datetime, timezone

from app.storage.models import ConversationRecord, MessageRecord


class SqliteConversationRepo:
    def __init__(self, session: Session):
        self.session = session

    def list_all(self, query: str = "") -> list[ConversationRecord]:
        stmt = select(ConversationRecord)
        if query:
            stmt = stmt.where(ConversationRecord.title.contains(query))
        stmt = stmt.order_by(ConversationRecord.pinned.desc(), ConversationRecord.updated_at.desc())
        return list(self.session.exec(stmt))

    def get(self, conv_id: int) -> ConversationRecord | None:
        return self.session.get(ConversationRecord, conv_id)

    def list_messages(self, conv_id: int) -> list[MessageRecord]:
        return list(self.session.exec(
            select(MessageRecord)
            .where(MessageRecord.conversation_id == conv_id)
            .order_by(MessageRecord.created_at, MessageRecord.id)))

    def save(self, rec: ConversationRecord) -> ConversationRecord:
        self.session.add(rec)
        self.session.commit()
        self.session.refresh(rec)
        return rec

    def add_message(self, rec: MessageRecord) -> MessageRecord:
        self.session.add(rec)
        self.session.commit()
        self.session.refresh(rec)
        return rec

    def delete(self, conv_id: int) -> bool:
        conv = self.session.get(ConversationRecord, conv_id)
        if conv is None:
            return False
        for m in self.list_messages(conv_id):
            self.session.delete(m)
        self.session.delete(conv)
        self.session.commit()
        return True

    def touch(self, conv_id: int) -> None:
        conv = self.get(conv_id)
        if conv is None:
            return
        conv.updated_at = datetime.now(timezone.utc)
        self.session.add(conv)
        self.session.commit()
```

注意：`test_list_all_order_and_query` 中 touch 与 save 的 updated_at 都是微秒级时间戳，SQLite 内嵌内存库同一事务内时间可能相同——若排序不稳定，测试里在 `repo.touch(c1.id)` 后给 c1 手动 `updated_at = datetime.now(timezone.utc)` 再 save 一次以拉开差距（实现无需改动，只调测试）。

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_conversation_repo.py -v`
Expected: 5 passed

- [ ] **Step 5: Commit**

```bash
git add backend/app/storage/models.py backend/app/storage/interfaces.py backend/app/storage/sqlite.py backend/tests/test_conversation_repo.py
git commit -m "feat: 会话与消息数据模型 + ConversationRepo"
```

---

### Task 2: 会话管理 API

**Files:**
- Create: `backend/app/api/conversations.py`
- Modify: `backend/app/main.py`（注册 router）
- Test: `backend/tests/test_api_conversations.py`

**Interfaces:**
- Consumes: Task 1 的 `SqliteConversationRepo`、`get_session`（`app.storage.db`）
- Produces: REST 端点 `GET/POST /api/conversations`、`GET/PATCH/DELETE /api/conversations/{id}`；DTO `ConversationDTO {id,title,pinned,created_at,updated_at}`、`MessageDTO {id,role,text,image_ids,purposes,created_at}`、`ConversationDetailDTO {...,messages: list[MessageDTO]}`

- [ ] **Step 1: 写失败测试**

```python
# backend/tests/test_api_conversations.py
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _iso(d):
    return d if isinstance(d, str) else d.isoformat()


def test_conversation_crud_flow(monkeypatch):
    from sqlmodel import SQLModel, create_engine

    from app.storage import db as db_mod
    monkeypatch.setattr(db_mod, "_engine", None)

    def fake_engine():
        engine = create_engine("sqlite://")  # 内存库需共享连接
        SQLModel.metadata.create_all(engine)
        return engine

    monkeypatch.setattr(db_mod, "get_engine", fake_engine)
    # 注意：sqlite:// 内存库跨 Session 不共享；改用 StaticPool 单连接
    import sqlalchemy.pool as pool_mod
    orig_create = fake_engine

    def pooled_engine():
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


def test_patch_noop_and_404():
    from sqlmodel import SQLModel, create_engine
    from sqlalchemy.pool import StaticPool

    from app.storage import db as db_mod
    monkeypatch_none(db_mod)


def monkeypatch_none(db_mod):
    pass  # 本用例在 Step 3 实现后按 flow 用例模式补齐 404 断言，见下方实现说明
```

上面第二个用例是骨架，写成完整版本（替换掉骨架）：

```python
def test_patch_404():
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
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_api_conversations.py -v`
Expected: FAIL（404，路由不存在）

- [ ] **Step 3: 实现 router**

```python
# backend/app/api/conversations.py
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session

from app.storage.db import get_session
from app.storage.models import ConversationRecord, MessageRecord
from app.storage.sqlite import SqliteConversationRepo

router = APIRouter(prefix="/api")


class ConversationCreate(BaseModel):
    title: str = "新会话"


class ConversationPatch(BaseModel):
    title: str | None = None
    pinned: bool | None = None


def _conv_dto(c: ConversationRecord) -> dict:
    return {"id": c.id, "title": c.title, "pinned": c.pinned,
            "created_at": c.created_at.isoformat(), "updated_at": c.updated_at.isoformat()}


def _msg_dto(m: MessageRecord) -> dict:
    import json
    return {"id": m.id, "role": m.role, "text": m.text,
            "image_ids": json.loads(m.image_ids_json),
            "purposes": json.loads(m.image_purposes_json),
            "created_at": m.created_at.isoformat()}


@router.get("/conversations")
def list_conversations(query: str = "", session: Session = Depends(get_session)):
    repo = SqliteConversationRepo(session)
    return [_conv_dto(c) for c in repo.list_all(query=query)]


@router.post("/conversations")
def create_conversation(body: ConversationCreate, session: Session = Depends(get_session)):
    repo = SqliteConversationRepo(session)
    return _conv_dto(repo.save(ConversationRecord(title=body.title)))


@router.get("/conversations/{conv_id}")
def get_conversation(conv_id: int, session: Session = Depends(get_session)):
    repo = SqliteConversationRepo(session)
    conv = repo.get(conv_id)
    if conv is None:
        raise HTTPException(404, "会话不存在")
    return {**_conv_dto(conv),
            "messages": [_msg_dto(m) for m in repo.list_messages(conv_id)]}


@router.patch("/conversations/{conv_id}")
def patch_conversation(conv_id: int, body: ConversationPatch,
                       session: Session = Depends(get_session)):
    repo = SqliteConversationRepo(session)
    conv = repo.get(conv_id)
    if conv is None:
        raise HTTPException(404, "会话不存在")
    if body.title is not None:
        conv.title = body.title
    if body.pinned is not None:
        conv.pinned = body.pinned
    return _conv_dto(repo.save(conv))


@router.delete("/conversations/{conv_id}")
def delete_conversation(conv_id: int, session: Session = Depends(get_session)):
    if not SqliteConversationRepo(session).delete(conv_id):
        raise HTTPException(404, "会话不存在")
    return {"ok": True}
```

`backend/app/main.py` 在 `app.include_router(chat_router)` 之前加：

```python
from app.api.conversations import router as conversations_router
app.include_router(conversations_router)
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_api_conversations.py -v`
Expected: 2 passed（测试文件里删掉骨架 `test_patch_noop_and_404`/`monkeypatch_none`，保留两个完整用例）

- [ ] **Step 5: 全量测试防回归**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v`
Expected: 58 + 新增全过

- [ ] **Step 6: Commit**

```bash
git add backend/app/api/conversations.py backend/app/main.py backend/tests/test_api_conversations.py
git commit -m "feat: 会话管理 API（列表/新建/详情/改名置顶/删除）"
```

---

### Task 3: chat 持久化 + 历史窗口

**Files:**
- Modify: `backend/app/api/chat.py`
- Modify: `backend/app/graph/state.py`
- Modify: `backend/app/graph/nodes.py`
- Test: `backend/tests/test_api_chat.py`（追加用例）

**Interfaces:**
- Consumes: Task 1 `SqliteConversationRepo`；现有 `ChatRequest`
- Produces: `ChatRequest` 新增字段 `conversation_id: int | None = None`、`image_purposes: list[str] = []`；`ChatState` 新增 `history: list[dict]`（`{"role": "user"|"assistant", "text": str}`）；SSE `final` 事件新增 `conversation_id: int`；`build_history_window(messages, max_turns=10) -> list[dict]`（chat.py 模块级函数，Task 3 测试直接调用）

- [ ] **Step 1: 写失败测试（追加到 test_api_chat.py）**

```python
def test_build_history_window():
    from app.api.chat import build_history_window
    msgs = [{"role": r, "text": f"t{i}"} for i, r in enumerate(["user", "assistant"] * 6)]
    window = build_history_window(msgs, max_turns=10)
    assert len(window) == 10
    assert window[-1]["text"] == "t11"  # 保留最近的
    assert window[0]["text"] == "t2"    # 切掉最旧的


def test_chat_persists_conversation(monkeypatch, tmp_path):
    from sqlmodel import Session, SQLModel, create_engine, select
    from sqlalchemy.pool import StaticPool

    from app.api import chat as chat_mod
    from app.graph.state import ChatState  # noqa: F401 确认 history 字段已定义
    from app.storage import db as db_mod

    monkeypatch.setattr(db_mod, "_engine", None)

    def pooled_engine():
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False},
                               poolclass=StaticPool)
        SQLModel.metadata.create_all(engine)
        return engine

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


def test_chat_purposes_padded(monkeypatch):
    # purposes 少于图片数时按 analyze 补齐（此处经 buildBody 语义对齐：purposes 与图片一一对应）
    from app.api.chat import _normalize_purposes
    assert _normalize_purposes(["basis"], 3) == ["basis", "analyze", "analyze"]
    assert _normalize_purposes([], 2) == ["analyze", "analyze"]
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_api_chat.py -v`
Expected: 新用例 FAIL（无 `build_history_window`/`_normalize_purposes`，`conversation_id` 不在 final 里）

- [ ] **Step 3: 实现**

`backend/app/graph/state.py` 的 `ChatState` 加一行：

```python
    history: list[dict]  # 近期对话 [{"role", "text"}]，仅 draft 拼接进 prompt
```

`backend/app/graph/nodes.py` 的 `draft_node`，`user_content` 改为：

```python
    hist = state.get("history") or []
    hist_lines = "\n".join(f"[{'用户' if h['role'] == 'user' else '助手'}] {h['text']}"
                           for h in hist)
    user_content = (
        f"近期对话（旧→新）：\n{hist_lines or '（无）'}\n"
        f"参数：{state['image_config']}\n"
        f"用户对话：{state.get('dialogue') or '（无）'}\n"
        f"参考图描述：{state.get('image_description') or '（无）'}"
    )
```

`backend/app/api/chat.py`：`ChatRequest` 加字段；模块级加两个纯函数与持久化逻辑。`chat()` 的 `stream()` 内，在 `graph.ainvoke` 前拼 history、在 `yield final` 处带 conversation_id 并持久化：

```python
def build_history_window(messages: list[dict], max_turns: int = 10) -> list[dict]:
    """取最近 max_turns 条（旧→新）。"""
    return messages[-max_turns:]


def _normalize_purposes(purposes: list[str], n_images: int) -> list[str]:
    """purposes 与图片一一对应，缺省/不足补 analyze。"""
    out = [p if p in ("analyze", "basis") else "analyze" for p in purposes[:n_images]]
    return out + ["analyze"] * (n_images - len(out))


def _persist_turn(session, conv_id: int | None, user_text: str,
                  image_ids: list[str], purposes: list[str],
                  assistant_text: str) -> int | None:
    """一轮生成成功后落库：无会话则建（title=用户文本截断20字），写两轮消息并 touch。
    失败只 warn 不抛——SSE final 已发出，持久化失败不应影响前端展示。"""
    import logging
    try:
        repo = SqliteConversationRepo(session)
        if conv_id is None or repo.get(conv_id) is None:  # 不存在按新会话处理
            conv = repo.save(ConversationRecord(
                title=(user_text or "图片会话")[:20]))
            conv_id = conv.id
        repo.add_message(MessageRecord(
            conversation_id=conv_id, role="user", text=user_text,
            image_ids_json=json.dumps(image_ids), image_purposes_json=json.dumps(purposes)))
        repo.add_message(MessageRecord(
            conversation_id=conv_id, role="assistant", text=assistant_text))
        repo.touch(conv_id)
        return conv_id
    except Exception:  # noqa: BLE001
        logging.getLogger(__name__).warning("会话持久化失败", exc_info=True)
        return None
```

`stream()` 内改为（在 `graph = build_graph(llm=llm)` 之前插入 history 拼装）：

```python
            history: list[dict] = []
            if req.conversation_id:
                conv_repo = SqliteConversationRepo(session)
                history = build_history_window([
                    {"role": m.role, "text": m.text}
                    for m in conv_repo.list_messages(req.conversation_id)])
```

`final` yield 改为：

```python
            saved_id = _persist_turn(session, req.conversation_id, req.dialogue,
                                     image_ids=[i.strip() for i in req.image_description.split() if False] or [],
                                     purposes=_normalize_purposes(req.image_purposes, len(req.image_ids)),
                                     assistant_text=result.get("prompt", ""))
```

——注意：上面这行是示意，实际 `ChatRequest` 需要图片 id 列表。`ChatRequest` 加字段 `image_ids: list[str] = []`（前端上传后已有的 uuid），持久化与 purposes 长度都以 `len(req.image_ids)` 为准：

```python
            saved_id = _persist_turn(session, req.conversation_id, req.dialogue,
                                     image_ids=req.image_ids,
                                     purposes=_normalize_purposes(req.image_purposes, len(req.image_ids)),
                                     assistant_text=result.get("prompt", ""))
            yield _sse("final", {
                "prompt": result.get("prompt", ""),
                "image_config": result.get("image_config"),
                "llm_used": llm_name,
                "issues": result.get("issues", []),
                "conversation_id": saved_id,
            })
```

最终 `ChatRequest`：

```python
class ChatRequest(BaseModel):
    image_config: ImageConfig
    dialogue: str = ""
    image_description: str = ""
    image_ids: list[str] = []
    image_purposes: list[str] = []
    target_model: TargetModel = TargetModel.GPT
    preset_name: str | None = None
    llm_name: str | None = None
    conversation_id: int | None = None
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && cに関する` ← 废弃行，实际命令：
Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_api_chat.py -v`
Expected: 全过（含既有用例）

- [ ] **Step 5: 全量测试**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v`
Expected: 全过

- [ ] **Step 6: Commit**

```bash
git add backend/app/api/chat.py backend/app/graph/state.py backend/app/graph/nodes.py backend/tests/test_api_chat.py
git commit -m "feat: chat 会话持久化 + 最近10轮历史窗口进入 LLM"
```

---

### Task 4: 前端类型、API 封装与 conversationStore

**Files:**
- Modify: `frontend/src/types.ts`
- Create: `frontend/src/api/conversations.ts`
- Create: `frontend/src/stores/conversationStore.ts`

**Interfaces:**
- Consumes: `getJSON/sendJSON`（`api/client.ts`）；Task 2 后端 DTO
- Produces: 类型 `ConversationDTO/MessageDTO/ConversationDetailDTO`；`listConversations(query?)`、`createConversation(title?)`、`getConversation(id)`、`patchConversation(id, {title?, pinned?})`、`deleteConversation(id)`；`useConversationStore`（state: `conversations, currentId, messages, loading`；actions: `loadConversations(query?), selectConversation(id), newConversation(title?), renameConversation(id,title), pinConversation(id,pinned), removeConversation(id), setCurrentFromFinal(id)`）

- [ ] **Step 1: 类型与 API 封装**

`frontend/src/types.ts` 追加：

```typescript
export interface ConversationDTO {
  id: number
  title: string
  pinned: boolean
  created_at: string
  updated_at: string
}

export interface MessageDTO {
  id: number
  role: 'user' | 'assistant'
  text: string
  image_ids: string[]
  purposes: string[]
  created_at: string
}

export interface ConversationDetailDTO extends ConversationDTO {
  messages: MessageDTO[]
}
```

`frontend/src/api/conversations.ts`：

```typescript
import { getJSON, sendJSON } from './client'
import type { ConversationDTO, ConversationDetailDTO } from '../types'

export const listConversations = (query = '') =>
  getJSON<ConversationDTO[]>(`/conversations${query ? `?query=${encodeURIComponent(query)}` : ''}`)
export const createConversation = (title?: string) =>
  sendJSON<ConversationDTO>('/conversations', 'POST', { title: title ?? '新会话' })
export const getConversation = (id: number) =>
  getJSON<ConversationDetailDTO>(`/conversations/${id}`)
export const patchConversation = (id: number, patch: { title?: string; pinned?: boolean }) =>
  sendJSON<ConversationDTO>(`/conversations/${id}`, 'PATCH', patch)
export const deleteConversation = (id: number) =>
  sendJSON<{ ok: boolean }>(`/conversations/${id}`, 'DELETE', null)
```

- [ ] **Step 2: conversationStore**

```typescript
// frontend/src/stores/conversationStore.ts
import { create } from 'zustand'
import {
  createConversation, deleteConversation, getConversation,
  listConversations, patchConversation,
} from '../api/conversations'
import type { ConversationDTO, MessageDTO } from '../types'

interface ConversationState {
  conversations: ConversationDTO[]
  currentId: number | null
  messages: MessageDTO[]
  loading: boolean
  loadConversations: (query?: string) => Promise<void>
  selectConversation: (id: number) => Promise<void>
  newConversation: (title?: string) => Promise<number | null>
  renameConversation: (id: number, title: string) => Promise<void>
  pinConversation: (id: number, pinned: boolean) => Promise<void>
  removeConversation: (id: number) => Promise<void>
  setCurrentFromFinal: (id: number | null) => void
  reset: () => void
}

export const useConversationStore = create<ConversationState>((set, get) => ({
  conversations: [],
  currentId: null,
  messages: [],
  loading: false,
  loadConversations: async (query = '') => {
    try {
      const list = await listConversations(query)
      set({ conversations: list })
    } catch { /* 后端不可达保留现状 */ }
  },
  selectConversation: async (id) => {
    set({ currentId: id, loading: true })
    try {
      const detail = await getConversation(id)
      set({ messages: detail.messages })
    } catch {
      set({ currentId: null, messages: [] })
    } finally {
      set({ loading: false })
    }
  },
  newConversation: async (title) => {
    try {
      const conv = await createConversation(title)
      await get().loadConversations()
      await get().selectConversation(conv.id)
      return conv.id
    } catch { return null }
  },
  renameConversation: async (id, title) => {
    try {
      await patchConversation(id, { title })
      await get().loadConversations()
    } catch { /* message.error 在组件层做 */ }
  },
  pinConversation: async (id, pinned) => {
    try {
      await patchConversation(id, { pinned })
      await get().loadConversations()
    } catch { /* 同上 */ }
  },
  removeConversation: async (id) => {
    try {
      await deleteConversation(id)
      const rest = get().conversations.filter((c) => c.id !== id)
      // 焦点移到相邻会话（列表排序的下一个），无相邻则清空
      const next = rest.find((c) => c.id !== id) ?? null
      if (get().currentId === id) {
        if (next) await get().selectConversation(next.id)
        else set({ currentId: null, messages: [] })
      }
      await get().loadConversations()
    } catch { /* 同上 */ }
  },
  setCurrentFromFinal: (id) => {
    if (id) set({ currentId: id })
  },
  reset: () => set({ conversations: [], currentId: null, messages: [] }),
}))
```

注意：`removeConversation` 里 `rest.find(...)` 是排序后列表的下一项即相邻项（rest 已是过滤后的列表序）。

- [ ] **Step 3: 构建验证**

Run: `cd frontend && npm run build`
Expected: 构建通过（store 尚未被引用，Tree-shake 不报错）

- [ ] **Step 4: Commit**

```bash
git add frontend/src/types.ts frontend/src/api/conversations.ts frontend/src/stores/conversationStore.ts
git commit -m "feat: 会话 API 封装与 conversationStore"
```

---

### Task 5: App 三栏布局 + 顶栏 + 会话侧栏组件

**Files:**
- Modify: `frontend/src/App.tsx`
- Create: `frontend/src/components/ConversationSidebar.tsx`
- Modify: `frontend/src/main.tsx`（AntD ConfigProvider 主题 token）
- Modify: `frontend/src/index.css`（CSS 变量，如该文件不存在则在 `main.tsx` 引入处创建）

**Interfaces:**
- Consumes: Task 4 `useConversationStore`；`useConfigStore`（targetModel/llmName/models/refreshModels）
- Produces: 三栏布局骨架（240px / flex / 320px）；`ConversationSidebar` 组件（props 无，内部走 store）；顶栏含目标模型 Select、LLM Select、⚙ 按钮

- [ ] **Step 1: main.tsx 主题 token**

```tsx
// frontend/src/main.tsx（保持既有 BrowserRouter 不动，只加 ConfigProvider）
import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'

// <ConfigProvider theme={{ token: { colorPrimary: '#04535e', borderRadius: 8 } }} locale={zhCN}>
```

完整包裹 `<App />`：

```tsx
root.render(
  <ConfigProvider theme={{ token: { colorPrimary: '#04535e', borderRadius: 8 } }} locale={zhCN}>
    <App />
  </ConfigProvider>,
)
```

- [ ] **Step 2: App.tsx 三栏布局**

```tsx
import { SettingOutlined } from '@ant-design/icons'
import { Button, Layout, Select } from 'antd'
import { useEffect, useState } from 'react'
import ChatPanel from './components/ChatPanel'
import ConfigModal from './components/ConfigModal'
import ConversationSidebar from './components/ConversationSidebar'
import HistoryList from './components/HistoryList'
import ParamPanel from './components/ParamPanel'
import PresetCards from './components/PresetCards'
import { useConversationStore } from './stores/conversationStore'
import { useConfigStore } from './stores/configStore'

const TARGET_MODELS = [
  { value: 'gpt', label: 'GPT系' },
  { value: 'kling', label: '可灵' },
  { value: 'jimeng', label: '即梦' },
]

export default function App() {
  const refreshModels = useConfigStore((s) => s.refreshModels)
  const targetModel = useConfigStore((s) => s.targetModel)
  const setTargetModel = useConfigStore((s) => s.setTargetModel)
  const llmName = useConfigStore((s) => s.llmName)
  const setLLMName = useConfigStore((s) => s.setLLMName)
  const models = useConfigStore((s) => s.models)
  const loadConversations = useConversationStore((s) => s.loadConversations)
  const [configOpen, setConfigOpen] = useState(false)

  useEffect(() => {
    refreshModels().then(() => {
      const ms = useConfigStore.getState().models
      if (ms.length > 0 && !ms.some((m) => m.available)) setConfigOpen(true)
    })
    loadConversations()
  }, [refreshModels, loadConversations])

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Header style={{ color: '#2b3a3c', background: '#fff',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        borderBottom: '1px solid #d9dcdb', height: 56 }}>
        <span style={{ fontWeight: 650, fontSize: 17 }}>壁纸提示词</span>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <Select value={targetModel} onChange={setTargetModel} options={TARGET_MODELS}
            style={{ width: 120 }} size="middle" />
          <Select
            value={llmName || undefined}
            onChange={setLLMName}
            placeholder="选择 LLM"
            style={{ width: 180 }}
            options={models.map((m) => ({
              value: m.name,
              label: `${m.name} (${m.available ? '可用' : '缺 key'})`,
              disabled: !m.available,
            }))}
          />
          <Button type="text" icon={<SettingOutlined />} onClick={() => setConfigOpen(true)}
            style={{ color: '#2b3a3c' }} />
        </div>
      </Layout.Header>
      <Layout.Content style={{ display: 'flex', height: 'calc(100vh - 56px)' }}>
        <div id="conversation-sidebar" style={{ width: 240, borderRight: '1px solid #d9dcdb' }}>
          <ConversationSidebar />
       div>
        <div id="chat-panel" style={{ flex: 1, minWidth: 0 }}>
          <ChatPanel />
        </div>
        <div id="param-sidebar" style={{ width: 320, borderLeft: '1px solid #d9dcdb', overflowY: 'auto' }}>
          <PresetCards />
          <ParamPanel />
          <HistoryList />
        </div>
      </Layout.Content>
      <ConfigModal open={configOpen} onClose={() => setConfigOpen(false)} />
    </Layout>
  )
}
```

（示意代码中 `<div id="conversation-sidebar">` 闭合标签笔误自纠：实际写成正常 `</div>`。）

- [ ] **Step 3: ConversationSidebar 组件**

```tsx
// frontend/src/components/ConversationSidebar.tsx
import { DeleteOutlined, EditOutlined, PlusOutlined, PushpinOutlined } from '@ant-design/icons'
import { AutoComplete, Button, Input, Popconfirm, message } from 'antd'
import { useState } from 'react'
import { useConversationStore } from '../stores/conversationStore'

export default function ConversationSidebar() {
  const { conversations, currentId, loadConversations, selectConversation,
          newConversation, renameConversation, pinConversation, removeConversation } =
    useConversationStore()
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [draft, setDraft] = useState('')

  const pinned = conversations.filter((c) => c.pinned)
  const rest = conversations.filter((c) => !c.pinned)

  const startEdit = (id: number, title: string) => {
    setEditingId(id)
    setDraft(title)
  }
  const commitEdit = async () => {
    if (editingId && draft.trim()) {
      try {
        await renameConversation(editingId, draft.trim())
      } catch { message.error('改名失败') }
    }
    setEditingId(null)
  }

  const renderItem = (c: (typeof conversations)[number]) => (
    <div
      key={c.id}
      onClick={() => selectConversation(c.id)}
      style={{
        padding: '8px 10px', borderRadius: 8, cursor: 'pointer', marginBottom: 2,
        background: currentId === c.id ? '#e2ecec' : 'transparent',
        display: 'flex', flexDirection: 'column', gap: 2,
      }}
      onMouseEnter={(e) => { if (currentId !== c.id) e.currentTarget.style.background = '#f7f7f7' }}
      onMouseLeave={(e) => { if (currentId !== c.id) e.currentTarget.style.background = 'transparent' }}
    >
      {editingId === c.id ? (
        <Input size="small" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)}
          onPressEnter={commitEdit}
          onKeyDown={(e) => { if (e.key === 'Escape') setEditingId(null) }}
          onBlur={commitEdit}
          onClick={(e) => e.stopPropagation()} />
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {c.pinned && <PushpinOutlined style={{ fontSize: 11, color: '#4c4c4c' }} />}
          <span style={{ flex: 1, fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap',
            overflow: 'hidden', textOverflow: 'ellipsis',
            color: currentId === c.id ? '#04535e' : 'inherit' }}>
            {c.title}
          </span>
          <span className="conv-actions" style={{ display: 'flex', gap: 2, opacity: 0 }}
            onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = '0')}>
```

——hover 用行内 opacity 是错的（子元素 hover 不能反向控制父容器），改为 **CSS 类 + index.css 里的分组 hover 规则**：

```tsx
          <span className="conv-actions">
            <Button type="text" size="small" icon={<EditOutlined />}
              onClick={(e) => { e.stopPropagation(); startEdit(c.id, c.title) }} />
            <Button type="text" size="small" icon={<PushpinOutlined />}
              onClick={(e) => { e.stopPropagation(); pinConversation(c.id, !c.pinned) }} />
            <Popconfirm title="删除该会话？" onConfirm={(e) => { removeConversation(c.id) }}>
              <Button type="text" size="small" danger icon={<DeleteOutlined />}
                onClick={(e) => e.stopPropagation()} />
            </Popconfirm>
          </span>
        </div>
      )}
      <div style={{ fontSize: 11, color: '#4c4c4c' }}>
        {new Date(c.updated_at).toLocaleDateString()}
      </div>
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 12px 8px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Button type="primary" icon={<PlusOutlined />} block
          onClick={() => { newConversation() }}>新建会话</Button>
        <Input.Search placeholder="搜索会话标题" allowClear value={query}
          onChange={(e) => setQuery(e.target.value)}
          onSearch={(v) => loadConversations(v)} />
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '4px 8px 12px' }}>
        {pinned.length > 0 && <div className="conv-group-label">置顶</div>}
        {pinned.map(renderItem)}
        {pinned.length > 0 && rest.length > 0 && <div className="conv-group-label">最近</div>}
        {rest.map(renderItem)}
        {conversations.length === 0 && (
          <div style={{ color: '#4c4c4c', fontSize: 12, padding: 16, textAlign: 'center' }}>
            还没有会话，发送第一条消息即可自动创建
          </div>
        )}
      </div>
    </div>
  )
}
```

`frontend/src/index.css` 追加（若项目样式入口是别的文件名，加到既有入口；先确认 `main.tsx` import 的样式文件）：

```css
.conv-item:hover .conv-actions { opacity: 1; }
.conv-actions { opacity: 0; transition: opacity 0.12s; }
.conv-group-label {
  font-size: 11px; color: #4c4c4c; padding: 10px 6px 4px; letter-spacing: 0.04em;
}
```

（组件里 `<span className="conv-actions">` 使用此 CSS；AutoComplete import 未用则移除。）

- [ ] **Step 4: 构建验证**

Run: `cd frontend && npm run build`
Expected: 构建通过

- [ ] **Step 5: Commit**

```bash
git add frontend/src/App.tsx frontend/src/components/ConversationSidebar.tsx frontend/src/main.tsx frontend/src/index.css
git commit -m "feat: 三栏布局 + 顶栏模型选择 + 会话侧栏组件"
```

---

### Task 6: ChatPanel 重构（会话消息 + 图片用途标签）

**Files:**
- Modify: `frontend/src/components/ChatPanel.tsx`
- Modify: `frontend/src/hooks/useChatStream.ts`
- Create: `frontend/src/components/ResultCard.tsx`
- Create: `frontend/src/components/PurposeTag.tsx`

**Interfaces:**
- Consumes: Task 4 store；`useConfigStore`；现有 upload 流程
- Produces: `useChatStream` 请求体新增 `image_ids`、`image_purposes`、`conversation_id`，`final` 处理回调带 `conversation_id`；`PurposeTag`（props: `value: 'analyze' | 'basis'`、`onChange: (v) => void`、`readOnly?: boolean`）；`ResultCard`（props: `prompt: string`、`tags: { key: string; label: string }[]`、`onCopy?: () => void`）

- [ ] **Step 1: PurposeTag 组件**

```tsx
// frontend/src/components/PurposeTag.tsx
import { Dropdown } from 'antd'

const PURPOSE_OPTIONS = [
  { key: 'analyze', label: '分析风格' },
  { key: 'basis', label: '生成依据' },
]

export type ImagePurpose = 'analyze' | 'basis'

export default function PurposeTag({ value, onChange, readOnly = false }: {
  value: ImagePurpose
  onChange?: (v: ImagePurpose) => void
  readOnly?: boolean
}) {
  const label = value === 'analyze' ? '分析风格' : '生成依据'
  if (readOnly) return <span className="purpose-tag readonly">{label}</span>
  return (
    <Dropdown
      menu={{ items: PURPOSE_OPTIONS, onClick: ({ key }) => onChange?.(key as ImagePurpose) }}
      trigger={['click']}
    >
      <span className={`purpose-tag ${value === 'basis' ? 'basis' : ''}`}
        onClick={(e) => e.stopPropagation()}>
        {label} ▾
      </span>
    </Dropdown>
  )
}
```

`frontend/src/index.css` 追加：

```css
.purpose-tag {
  padding: 1px 7px; background: #fff; border: 1px solid #d9dcdb;
  border-radius: 20px; font-size: 10px; color: #4c4c4c; cursor: pointer;
  white-space: nowrap; transition: border-color 0.12s;
}
.purpose-tag:hover { border-color: #04535e; color: #04535e; }
.purpose-tag.basis { border-color: #04535e; color: #04535e; }
.purpose-tag.readonly { cursor: default; opacity: 0.75; }
```

- [ ] **Step 2: ResultCard 组件**

```tsx
// frontend/src/components/ResultCard.tsx
import { Button, message } from 'antd'

export interface ResultTag { key: string; label: string }

export default function ResultCard({ prompt, tags, onCopy }: {
  prompt: string
  tags: ResultTag[]
  onCopy?: () => void
}) {
  const copy = () => {
    navigator.clipboard.writeText(prompt)
      .then(() => message.success('已复制'))
      .catch(() => message.error('复制失败'))
    onCopy?.()
  }
  return (
    <div className="result-card">
      <div className="rc-head">
        <span className="rc-title">生成结果</span>
        <Button size="small" onClick={copy}>复制</Button>
      </div>
      <div className="rc-body">{prompt}</div>
      {tags.length > 0 && (
        <div className="rc-tags">
          {tags.map((t) => <span key={t.key} className="tag">{t.label}</span>)}
        </div>
      )}
    </div>
  )
}
```

`frontend/src/index.css` 追加：

```css
.result-card { max-width: 85%; background: #fff; border: 1px solid #d9dcdb;
  border-radius: 12px; border-bottom-left-radius: 4px; overflow: hidden; }
.rc-head { display: flex; align-items: center; justify-content: space-between;
  padding: 8px 14px; border-bottom: 1px solid #d9dcdb; background: #fafafa; }
.rc-title { font-size: 12px; font-weight: 550; color: #04535e; }
.rc-body { padding: 12px 14px; font-size: 13px; line-height: 1.7; white-space: pre-wrap; }
.rc-tags { display: flex; flex-wrap: wrap; gap: 5px; padding: 0 14px 12px; }
.tag { padding: 1px 8px; background: #fafafa; border: 1px solid #d9dcdb;
  border-radius: 4px; font-size: 11px; color: #4c4c4c; }
```

- [ ] **Step 3: useChatStream 改造**

`frontend/src/hooks/useChatStream.ts`：

```typescript
export interface UploadedImage {
  id: string
  description: string
  purpose: ImagePurpose  // 新增
}
```

`buildBody` 签名改为接收完整输入并读 store：

```typescript
function buildBody(text: string, images: UploadedImage[], conversationId: number | null) {
  const { config, targetModel, llmName } = useConfigStore.getState()
  const descs = images.filter((i) => i.description).map((i) => i.description).join('；')
  return {
    image_config: config,
    dialogue: text,
    image_description: descs,
    image_ids: images.map((i) => i.id),
    image_purposes: images.map((i) => i.purpose),
    target_model: targetModel,
    llm_name: llmName || undefined,
    conversation_id: conversationId ?? undefined,
  }
}
```

`sendMessage` 开头读 conversation store；`final` 分支回写 conversation_id 并刷新会话列表：

```typescript
  const sendMessage = useCallback(async (text: string, images: UploadedImage[] = []) => {
    const convId = useConversationStore.getState().currentId
    setLastInput({ text, images })
    setMessages((m) => [
      ...m,
      { role: 'user', text, images: images.map((i) => `${API_BASE}/uploads/${i.id}`),
        purposes: images.map((i) => i.purpose) },
    ])
    // ... fetch/读取循环不变，handleBlock 传 onFinal 与 conversation 回调 ...
```

`ChatMessage` 增加可选 `purposes?: string[]`；`handleBlock` 的 `final` 分支改为：

```typescript
  } else if (event === 'final') {
    const prompt = payload.prompt
    if (typeof prompt === 'string') {
      setMessages((m) => [...m, { role: 'assistant', text: prompt }])
      onFinal(prompt)
      if (typeof payload.conversation_id === 'number') {
        useConversationStore.getState().setCurrentFromFinal(payload.conversation_id)
        useConversationStore.getState().loadConversations()
      }
      onConversationId?.(payload.conversation_id)
    }
  }
```

`SSEPayload` 加 `conversation_id?: number`；hook 签名改为 `useChatStream(onFinal, onConversationId?)`。

- [ ] **Step 4: ChatPanel 重构**

```tsx
// frontend/src/components/ChatPanel.tsx（完整替换）
import { Button, Input, Upload, message } from 'antd'
import { useEffect, useState } from 'react'
import PurposeTag, { type ImagePurpose } from './PurposeTag'
import ResultCard from './ResultCard'
import SuggestionCard from './SuggestionCard'
import { useChatStream } from '../hooks/useChatStream'
import { useConversationStore } from '../stores/conversationStore'
import type { ImageConfig } from '../stores/configStore'

const API_BASE = '/api'

export interface UploadedImage {
  id: string
  description: string
  purpose: ImagePurpose
}

export default function ChatPanel() {
  const [text, setText] = useState('')
  const [imageIds, setImageIds] = useState<UploadedImage[]>([])
  const [suggestion, setSuggestion] = useState<Partial<ImageConfig> | null>(null)
  const messages = useConversationStore((s) => s.currentId)  // 占位，实际见下方说明
  const { messages: localMessages, streaming, stage, sendMessage, retry } = useChatStream(
    () => message.success('提示词已生成'),
  )

  const upload = async (file: File, purpose: ImagePurpose = 'analyze'): Promise<UploadedImage> => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('purpose', 'analyze')  // 后端统一分析；purpose 只在前端语义层
    const resp = await fetch(`${API_BASE}/uploads`, { method: 'POST', body: fd })
    if (!resp.ok) {
      const detail = (await resp.json().catch(() => null))?.detail
      message.error(detail ?? '上传失败')
      throw new Error(detail ?? '上传失败')
    }
    const body = await resp.json()
    if (body.analysis?.suggested_config && purpose === 'analyze') {
      setSuggestion(body.analysis.suggested_config)
    }
    return { id: body.image_id as string, description: (body.analysis?.description as string) ?? '', purpose }
  }
  // ... 粘贴/拖拽/Upload 逻辑沿用，但 upload 调用加默认 purpose
```

**说明（重要）**：消息列表渲染需要合并两个来源——当前会话历史消息（conversationStore.messages）与本次流式会话的 localMessages。简化方案：**ChatPanel 只用 conversationStore.messages 作为唯一渲染源**，useChatStream 的 setMessages 逻辑改为直写 conversationStore（把 user/assistant/error 追加到 `useConversationStore.setState` 的 messages 里），删除 hook 内部 messages state。改造 `useChatStream`：返回值去掉 `messages`，`sendMessage`/`retry` 直接操作 conversationStore：

```typescript
  const append = (msg: ChatMessage) =>
    useConversationStore.setState((s) => ({ messages: [...s.messages, msg] }))

  // setMessages((m) => [...m, user]) 全部替换为 append({...})
  // handleBlock 同理：append assistant/error；streaming/stage 仍留在 hook 内部 state
```

ChatPanel 渲染（合并 user 气泡含图与用途、assistant 用 ResultCard）：

```tsx
  const messages = useConversationStore((s) => s.messages)
  const tags = (m: ChatMessage) => m.role === 'assistant' ? [] : []
  // 参数 Tag 行来自发送时的 configStore：从 user 消息到 assistant 消息之间无法可靠对应，
  // 简化：assistant 结果卡片的 tags 取当前 configStore 的非空字段（发送时刻快照由 sendMessage 存入 lastInput）
```

**最终决定（替换上面两行示意）**：assistant 卡片 tags 用发送时刻的 config 快照——`sendMessage` 时把 `useConfigStore.getState().config` 的非空字段存入 `lastConfig`（hook 内 useRef），assistant 消息追加时带上：

```typescript
      append({ role: 'assistant', text: prompt, tags: tagsFromConfig(lastConfig.current) })
```

```typescript
function tagsFromConfig(c: ImageConfig): { key: string; label: string }[] {
  return [
    { key: 'ar', label: c.aspect_ratio }, { key: 'res', label: c.resolution },
    { key: 'style', label: c.style }, { key: 'tone', label: c.color_tone },
    { key: 'tex', label: c.texture },
  ].filter((t) => t.label)
}
```

ChatPanel 渲染消息列表：

```tsx
        {messages.map((m, i) => (
          <div key={i} style={{ marginBottom: 18, textAlign: m.role === 'user' ? 'right' : 'left' }}>
            <div style={{ fontSize: 11, color: '#4c4c4c', marginBottom: 4 }}>
              {m.role === 'user' ? '我' : '助手'}
            </div>
            {m.role === 'user' ? (
              <div>
                <div className="bubble-user">{m.text}</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'flex-end' }}>
                  {m.images?.map((url, idx) => (
                    <div key={url} style={{ position: 'relative' }}>
                      <img src={url} width={84} style={{ borderRadius: 8, objectFit: 'cover', height: 56 }} />
                      <PurposeTag value={(m.purposes?.[idx] ?? 'analyze') as ImagePurpose} readOnly />
                    </div>
                  ))}
                </div>
              </div>
            ) : m.role === 'error' ? (
              <div className="bubble-error">{m.text}
                <Button size="small" onClick={retry}>重试</Button>
              </div>
            ) : (
              <ResultCard prompt={m.text} tags={m.tags ?? []} />
            )}
          </div>
        ))}
```

输入区（待发图片行 + 用途切换 + 删除）：

```tsx
      <div className="input-area">
        {imageIds.length > 0 && (
          <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
            {imageIds.map((img, idx) => (
              <div key={img.id} style={{ position: 'relative' }}>
                <img src={`${API_BASE}/uploads/${img.id}`} width={92} height={62}
                  style={{ borderRadius: 8, objectFit: 'cover' }} />
                <PurposeTag value={img.purpose}
                  onChange={(v) => setImageIds((arr) => arr.map((x, i) => i === idx ? { ...x, purpose: v } : x))} />
                <span className="thumb-remove"
                  onClick={() => setImageIds((arr) => arr.filter((_, i) => i !== idx))}>✕</span>
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <Upload beforeUpload={(f) => {
            upload(f).then((img) => setImageIds((v) => [...v, img])).catch(() => {})
            return false
          }} showUploadList={false}>
            <Button>📎 图片</Button>
          </Upload>
          <Input.TextArea value={text} onChange={(e) => setText(e.target.value)} rows={2}
            placeholder="描述你想要的壁纸，可粘贴截图（Ctrl+V）或拖拽图片"
            onDragOver={(e) => e.preventDefault()}
            onDrop={async (e) => {
              const f = e.dataTransfer.files[0]
              if (f?.type.startsWith('image/')) {
                e.preventDefault()
                try { const img = await upload(f); setImageIds((v) => [...v, img]) } catch { /* 已提示 */ }
              }
            }}
            onPressEnter={(e) => { if (!e.shiftKey) { e.preventDefault(); send() } }} />
          <Button type="primary" loading={streaming} onClick={send}>发送</Button>
        </div>
        <div style={{ fontSize: 11, color: '#4c4c4c', marginTop: 6 }}>
          Enter 发送 · Shift+Enter 换行 · 每张图片可单独切换用途
        </div>
      </div>
```

`send()`：

```tsx
  const send = async () => {
    if (streaming) return
    if (!text.trim() && imageIds.length === 0) return
    await sendMessage(text, imageIds)
    setText('')
    setImageIds([])
  }
```

上传后 suggested_config 只在 purpose='analyze' 时弹卡（upload 函数已按此实现）。

`frontend/src/index.css` 追加：

```css
.bubble-user { display: inline-block; padding: 10px 14px; border-radius: 12px;
  border-bottom-right-radius: 4px; background: #04535e; color: #fff; max-width: 72%;
  text-align: left; }
.bubble-error { display: inline-block; padding: 10px 14px; border-radius: 12px;
  background: #fdecec; color: #b03030; max-width: 72%; text-align: left; }
.thumb-remove { position: absolute; top: -7px; right: -7px; width: 18px; height: 18px;
  border-radius: 50%; background: #2b3a3c; color: #fff; font-size: 10px;
  display: flex; align-items: center; justify-content: center; cursor: pointer; }
```

- [ ] **Step 5: 构建验证**

Run: `cd frontend && npm run build`
Expected: 构建通过

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/ChatPanel.tsx frontend/src/components/PurposeTag.tsx frontend/src/components/ResultCard.tsx frontend/src/hooks/useChatStream.ts frontend/src/index.css
git commit -m "feat: ChatPanel 重构（会话消息渲染 + 图片用途标签 + 结果卡片）"
```

---

### Task 7: ParamPanel 精简 + PresetCards/HistoryList 紧凑化

**Files:**
- Modify: `frontend/src/components/ParamPanel.tsx`
- Modify: `frontend/src/components/PresetCards.tsx`
- Modify: `frontend/src/components/HistoryList.tsx`

**Interfaces:**
- Consumes: 既有 store 与 API
- Produces: ParamPanel 只剩图片参数（目标模型/LLM 已移顶栏）；PresetCards chip 布局；HistoryList 点击复制

- [ ] **Step 1: ParamPanel 精简**

删除 `ParamPanel.tsx` 中：`TARGET_MODELS` 常量、`LLMSelect` 组件、目标模型/LLM 两个 `Form.Item` 与对应的 `Row/Col` 包裹、`useConfigStore` 的 targetModel 相关解构。`Card` 外层改为无边框容器：

```tsx
export default function ParamPanel() {
  const { config, setField } = useConfigStore()
  return (
    <div style={{ padding: '14px 16px', borderBottom: '1px solid #d9dcdb' }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 10 }}>图片参数</div>
      <Form layout="vertical" size="small">
        {/* 画幅/分辨率 Row + 风格/色调/质感/补充 Form.Item 全部保留，代码不变 */}
      </Form>
    </div>
  )
}
```

- [ ] **Step 2: PresetCards chip 化**

```tsx
export default function PresetCards() {
  // ... 数据获取与 apply/saveCurrent 逻辑不变
  return (
    <div style={{ padding: '14px 16px', borderBottom: '1px solid #d9dcdb' }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 10 }}>预设模板</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {presets.map((p) => (
          <div key={p.name} className="preset-chip" onClick={() => apply(p)}>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>{p.name}</div>
            <div style={{ fontSize: 10.5, color: '#4c4c4c' }}>{p.target_model} · {p.aspect_ratio}</div>
          </div>
        ))}
        {templates.map((p) => (
          <div key={`t-${p.id}`} className="preset-chip mine" onClick={() => apply(p)}>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>{p.name}</div>
            <span className="chip-del" onClick={(e) => {
              e.stopPropagation()
              Modal.confirm({ title: '确认删除？', onOk: async () => {
                await deleteTemplate(p.id!); setTemplates(await listTemplates())
              }})
            }}>✕</span>
          </div>
        ))}
      </div>
      <Button block type="dashed" size="small" style={{ marginTop: 8 }}
        onClick={saveCurrent}>＋ 存当前参数为模板</Button>
    </div>
  )
}
```

`frontend/src/index.css` 追加：

```css
.preset-chip { position: relative; padding: 7px 11px; border: 1px solid #d9dcdb;
  border-radius: 8px; background: #fff; cursor: pointer; transition: all 0.12s; }
.preset-chip:hover { border-color: #04535e; background: #e2ecec; }
.preset-chip.mine { border-style: dashed; }
.chip-del { position: absolute; top: -7px; right: -7px; width: 16px; height: 16px;
  border-radius: 50%; background: #2b3a3c; color: #fff; font-size: 9px;
  display: none; align-items: center; justify-content: center; cursor: pointer; }
.preset-chip:hover .chip-del { display: flex; }
```

- [ ] **Step 3: HistoryList 紧凑化 + 点击复制**

```tsx
export default function HistoryList() {
  const [items, setItems] = useState<HistoryDTO[]>([])
  const reload = () => listHistory().then(setItems)
  useEffect(() => { reload() }, [])

  return (
    <div style={{ padding: '14px 16px' }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 10 }}>生成历史</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {items.map((r) => (
          <div key={r.id} className="history-item" onClick={() => {
            navigator.clipboard.writeText(r.prompt)
              .then(() => message.success('已复制'))
              .catch(() => message.error('复制失败'))
          }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12, lineHeight: 1.45,
                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {r.prompt.slice(0, 120)}
              </div>
              <div style={{ fontSize: 10.5, color: '#4c4c4c', marginTop: 2 }}>
                {r.target_model} · {r.llm_used} · {r.created_at}
              </div>
            </div>
            <span style={{ fontSize: 12, color: '#4c4c4c' }}>⧉</span>
          </div>
        ))}
        {items.length === 0 && (
          <div style={{ color: '#4c4c4c', fontSize: 12, padding: 8 }}>暂无历史</div>
        )}
      </div>
    </div>
  )
}
```

`frontend/src/index.css` 追加：

```css
.history-item { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px;
  border-radius: 8px; cursor: pointer; }
.history-item:hover { background: #fafafa; }
```

生成后自动刷新：`HistoryList` 导出一个可复用的 reload 逻辑是组件内部 state——按既有 Minor 议题不动数据流，本任务**不做**自动刷新（沿用现状，spec 未承诺）。

- [ ] **Step 4: 构建验证**

Run: `cd frontend && npm run build`
Expected: 构建通过

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ParamPanel.tsx frontend/src/components/PresetCards.tsx frontend/src/components/HistoryList.tsx frontend/src/index.css
git commit -m "feat: 参数区精简与预设/历史紧凑化"
```

---

### Task 8: 全量验证与手动验收

**Files:**
- 无新文件；验证与修缺陷

**Interfaces:**
- Consumes: 全部前序任务
- Produces: 通过的测试套件与构建、可用功能

- [ ] **Step 1: 后端全量测试**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v`
Expected: 全过（58 既有 + 新增）

- [ ] **Step 2: 前端构建**

Run: `cd frontend && npm run build`
Expected: 通过，无 TS 错误

- [ ] **Step 3: 启动冒烟（需已配置 key）**

Run: `./start.bat`，浏览器开 `http://localhost:5173`：

1. 新建会话 → 发一条消息 → 生成成功后左侧出现会话（标题=消息截断）
2. 同会话追问第二条 → LLM 能感知上文（如「换个暖色调」时回答不困惑）
3. 上传图片（默认「分析风格」）→ 建议卡弹出；切「生成依据」再传一张 → 不弹卡
4. hover 会话项改名/置顶/删除；置顶项移入置顶分组
5. 搜索标题过滤；删除当前会话后焦点移到相邻会话
6. 生成历史点击行复制成功

- [ ] **Step 4: 缺陷修复后重跑全量验证，提交**

```bash
git add -A
git commit -m "fix: 手动验收缺陷修复"
```

（无缺陷则跳过本步，不产生空提交。）

---

## Self-Review 记录

- **Spec coverage**：spec §3 数据模型→Task 1；§4.1 API→Task 2；§4.2/4.3 chat 改造→Task 3；§4.4 用途语义→Task 3（purposes 规范化）+ Task 6（前端标签）；§5.1-5.2 布局与组件→Task 5/6/7；§5.3 状态流→Task 4/6（setCurrentFromFinal + loadConversations）；§5.4 配色→Task 5（ConfigProvider）+ 各任务 CSS；§5.5 用途标签→Task 6；§6 错误处理→Task 2（404）、Task 3（持久化失败 warn）、Task 4（removeConversation 焦点转移）、Task 3（purposes 补齐）；§7 测试→各任务 TDD 步骤 + Task 8 手动验收。spec §4.2 的 `GET /messages/window` 调试端点裁剪（YAGNI：窗口拼装已被 chat 集成测试覆盖，独立端点无消费者）
- **Placeholder scan**：Task 2 Step 1 里的骨架用例已标注删除；Task 3 Step 3 的示意行已内联自纠为最终版本；其余步骤均为完整代码
- **Type consistency**：`ConversationRepo` 方法签名 Task 1 定义 = Task 2/3 使用一致；`UploadedImage.purpose` Task 6 定义 = useChatStream/ChatPanel 使用一致；`conversation_id` 字段名前后端一致；`setCurrentFromFinal` Task 4 定义 = Task 6 调用一致
