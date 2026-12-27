from sqlmodel import Session, select

from app.storage.models import HistoryRecord, TemplateRecord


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
