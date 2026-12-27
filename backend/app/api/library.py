from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session

from app.presets.loader import load_builtin_presets
from app.storage.db import get_session
from app.storage.models import TemplateRecord
from app.storage.sqlite import SqliteHistoryRepo, SqliteTemplateRepo

router = APIRouter(prefix="/api")


@router.get("/presets")
def presets():
    return load_builtin_presets()


@router.get("/templates")
def list_templates(session: Session = Depends(get_session)):
    return SqliteTemplateRepo(session).list_all()


@router.post("/templates")
def save_template(rec: TemplateRecord, session: Session = Depends(get_session)):
    return SqliteTemplateRepo(session).save(rec)


@router.delete("/templates/{rec_id}")
def delete_template(rec_id: int, session: Session = Depends(get_session)):
    if not SqliteTemplateRepo(session).delete(rec_id):
        raise HTTPException(404, "模板不存在")
    return {"ok": True}


@router.get("/history")
def list_history(limit: int = 100, session: Session = Depends(get_session)):
    return SqliteHistoryRepo(session).list_all(limit)


@router.delete("/history/{rec_id}")
def delete_history(rec_id: int, session: Session = Depends(get_session)):
    if not SqliteHistoryRepo(session).delete(rec_id):
        raise HTTPException(404, "记录不存在")
    return {"ok": True}
