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
        c2 = repo.get(c2.id)  # 取出后修改再 save，避免同 id 新实例与持久实例冲突
        c2.pinned = True
        repo.save(c2)
        assert repo.list_all()[0].id == c2.id  # pinned 优先
        assert [c.title for c in repo.list_all(query="赛博")] == ["赛博城市"]
        assert len(repo.list_all(query="不存在的标题")) == 0


def test_rename_and_pin():
    with make_session() as s:
        repo = SqliteConversationRepo(s)
        conv = repo.save(ConversationRecord(title="旧标题"))
        conv = repo.get(conv.id)  # 取出后修改再 save，避免同 id 新实例与持久实例冲突
        conv.title = "新标题"
        conv.pinned = True
        repo.save(conv)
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
