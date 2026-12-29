# backend/app/api/conversations.py
import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session

from app.storage.db import get_session
from app.storage.models import ConversationRecord, MessageRecord, utcnow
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
    return {"id": m.id, "role": m.role, "text": m.text,
            "image_ids": json.loads(m.image_ids_json),
            "purposes": json.loads(m.image_purposes_json),
            # 发送时刻参数快照（user 消息），历史消息据此还原配置 tags
            "image_config": json.loads(m.image_config_json) if m.image_config_json else {},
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
    conv.updated_at = utcnow()
    return _conv_dto(repo.save(conv))


@router.delete("/conversations/{conv_id}")
def delete_conversation(conv_id: int, session: Session = Depends(get_session)):
    if not SqliteConversationRepo(session).delete(conv_id):
        raise HTTPException(404, "会话不存在")
    return {"ok": True}
