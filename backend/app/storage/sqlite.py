from datetime import datetime, timezone

from sqlmodel import Session, select

from app.storage.models import ConversationRecord, HistoryRecord, MessageRecord, TemplateRecord


class SqliteTemplateRepo:
    def __init__(self, session: Session):
        self.session = session

    def list_all(self) -> list[TemplateRecord]:
        return list(self.session.exec(select(TemplateRecord).order_by(TemplateRecord.id)))

    def save(self, rec: TemplateRecord) -> TemplateRecord:
        self.session.add(rec)
        self.session.commit()
        self.session.refresh(rec)
        return rec

    def delete(self, rec_id: int) -> bool:
        rec = self.session.get(TemplateRecord, rec_id)
        if rec is None:
            return False
        self.session.delete(rec)
        self.session.commit()
        return True


class SqliteHistoryRepo:
    def __init__(self, session: Session):
        self.session = session

    def list_all(self, limit: int = 100) -> list[HistoryRecord]:
        return list(self.session.exec(
            select(HistoryRecord).order_by(HistoryRecord.id.desc()).limit(limit)))

    def add(self, rec: HistoryRecord) -> HistoryRecord:
        self.session.add(rec)
        self.session.commit()
        self.session.refresh(rec)
        return rec

    def delete(self, rec_id: int) -> bool:
        rec = self.session.get(HistoryRecord, rec_id)
        if rec is None:
            return False
        self.session.delete(rec)
        self.session.commit()
        return True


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
