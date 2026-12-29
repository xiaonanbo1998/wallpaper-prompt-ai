import json
import logging

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlmodel import Session

from app.graph.builder import build_graph
from app.llm.registry import (
    MODEL_REGISTRY,
    TARGET_DEFAULTS,
    get_llm,
    model_available,
    pick_model,
)
from app.schemas.image_config import ImageConfig, TargetModel
from app.storage.db import get_session
from app.storage.models import ConversationRecord, HistoryRecord, MessageRecord
from app.storage.sqlite import (
    SqliteConversationRepo,
    SqliteHistoryRepo,
    SqliteTemplateRepo,
)

router = APIRouter(prefix="/api")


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


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _resolve_preset(name: str | None) -> dict | None:
    """用户模板优先，其次内置预设，按名字匹配。"""
    if not name:
        return None
    from app.presets.loader import load_builtin_presets
    from app.storage.db import get_engine

    with Session(get_engine()) as s:
        for t in SqliteTemplateRepo(s).list_all():
            if t.name == name:
                return t.model_dump(exclude={"id"})
    for p in load_builtin_presets():
        if p["name"] == name:
            return p
    return None


def build_history_window(messages: list[dict], max_turns: int = 10) -> list[dict]:
    """取最近 max_turns 轮（一轮 = 一次 user 提问 + 其后 assistant 回复，旧→新）。
    找到倒数第 max_turns+1 个 user 消息，从其后切片；不足 max_turns 轮全量返回；
    max_turns<=0 返回空。"""
    if max_turns <= 0:
        return []
    user_idxs = [i for i, m in enumerate(messages) if m.get("role") == "user"]
    start = user_idxs[-(max_turns + 1)] + 1 if len(user_idxs) > max_turns else 0
    return messages[start:]


def _normalize_purposes(purposes: list[str], n_images: int) -> list[str]:
    """purposes 与图片一一对应，缺省/不足补 analyze。
    无图（n_images<=0）时保留调用方给定的 purposes（仅做合法值归一），不截断不补齐。"""
    src = purposes if n_images <= 0 else purposes[:n_images]
    out = [p if p in ("analyze", "basis") else "analyze" for p in src]
    return out + ["analyze"] * (n_images - len(out))


def _persist_turn(session, conv_id: int | None, user_text: str,
                  image_ids: list[str], purposes: list[str],
                  image_config_json: str,
                  assistant_text: str) -> int | None:
    """一轮生成成功后落库：无会话则建（title=用户文本截断20字），写两轮消息并 touch。
    失败只 warn 不抛——SSE final 已发出，持久化失败不应影响前端展示。"""
    try:
        repo = SqliteConversationRepo(session)
        if conv_id is None or repo.get(conv_id) is None:  # 不存在按新会话处理
            conv = repo.save(ConversationRecord(
                title=(user_text or "图片会话")[:20]))
            conv_id = conv.id
        repo.add_message(MessageRecord(
            conversation_id=conv_id, role="user", text=user_text,
            image_ids_json=json.dumps(image_ids), image_purposes_json=json.dumps(purposes),
            image_config_json=image_config_json))
        repo.add_message(MessageRecord(
            conversation_id=conv_id, role="assistant", text=assistant_text))
        repo.touch(conv_id)
        return conv_id
    except Exception:  # noqa: BLE001
        logging.getLogger(__name__).warning("会话持久化失败", exc_info=True)
        return None


def _persist_error_turn(session, req: ChatRequest, error_text: str) -> int | None:
    """失败轮也落库：user（含参数快照）+ error 消息，刷新/重进后错误提示不丢。
    LLM history 与前端渲染都会剔除/特殊处理 error 角色；重试成功后再写正常一轮。"""
    try:
        session.rollback()  # 异常路径先复位会话状态再写库
        repo = SqliteConversationRepo(session)
        conv_id = req.conversation_id
        if conv_id is None or repo.get(conv_id) is None:  # 不存在按新会话处理
            conv = repo.save(ConversationRecord(
                title=(req.dialogue or "图片会话")[:20]))
            conv_id = conv.id
        repo.add_message(MessageRecord(
            conversation_id=conv_id, role="user", text=req.dialogue,
            image_ids_json=json.dumps(req.image_ids),
            image_purposes_json=json.dumps(
                _normalize_purposes(req.image_purposes, len(req.image_ids))),
            image_config_json=req.image_config.model_dump_json()))
        repo.add_message(MessageRecord(
            conversation_id=conv_id, role="error", text=error_text))
        repo.touch(conv_id)
        return conv_id
    except Exception:  # noqa: BLE001
        logging.getLogger(__name__).warning("错误轮持久化失败", exc_info=True)
        return None


@router.post("/chat")
async def chat(req: ChatRequest, session: Session = Depends(get_session)):
    async def _stream_inner():
        if req.llm_name:
            llm_name = req.llm_name
        else:
            preferred = pick_model(needs_vision=False, preferred=TARGET_DEFAULTS.get(req.target_model))
            llm_name = next((name for name, info in MODEL_REGISTRY.items()
                             if name == preferred and model_available(info)), "")
            if not llm_name:
                llm_name = next((name for name, info in MODEL_REGISTRY.items()
                                 if model_available(info)), preferred)
        info = MODEL_REGISTRY.get(llm_name)
        if info is None:
            raise RuntimeError(f"未注册的模型: {llm_name}")
        if not model_available(info):
            # 缺 key（无论显式指定还是自动选型）：立刻给出明确错误
            raise RuntimeError(f"模型 {llm_name} 缺少 API key，请点击右上角 ⚙ 设置配置")
        llm = get_llm(llm_name)
        history: list[dict] = []
        if req.conversation_id:
            conv_repo = SqliteConversationRepo(session)
            history = build_history_window([
                {"role": m.role, "text": m.text}
                for m in conv_repo.list_messages(req.conversation_id)
                if m.role != "error"])  # error 仅前端展示，不进 LLM 上下文
        yield _sse("stage", {"stage": "parsing"})
        graph = build_graph(llm=llm)
        state = {
            "image_config": req.image_config.model_dump(),
            "preset_config": _resolve_preset(req.preset_name),
            "dialogue": req.dialogue,
            "image_description": req.image_description,
            "target_model": req.target_model.value,
            "llm_name": llm_name,
            "scene": "", "prompt": "", "issues": [],
            "history": history,
            "refined": False,
        }
        # 流式：draft 节点经 langgraph custom writer 透传场景增量（delta），
        # values 通道拿最终结果。首个增量前补发 drafting 阶段事件。
        result: dict = {}
        drafting_sent = False
        async for mode, chunk in graph.astream(state, stream_mode=["custom", "values"]):
            if mode == "custom":
                if not drafting_sent:
                    drafting_sent = True
                    yield _sse("stage", {"stage": "drafting"})
                yield _sse("delta", {"text": chunk})
            else:
                result = chunk  # 每个节点完成后的全量 state，最后一个即终态
        if not drafting_sent:
            yield _sse("stage", {"stage": "drafting"})
        saved_id = _persist_turn(session, req.conversation_id, req.dialogue,
                                 image_ids=req.image_ids,
                                 purposes=_normalize_purposes(req.image_purposes,
                                                              len(req.image_ids)),
                                 image_config_json=req.image_config.model_dump_json(),
                                 assistant_text=result.get("prompt", ""))
        yield _sse("final", {
            "prompt": result.get("prompt", ""),
            "image_config": result.get("image_config"),
            "llm_used": llm_name,
            "issues": result.get("issues", []),
            "conversation_id": saved_id,
        })
        try:
            # final 已发出：历史记录落库失败只 warn，不影响已交付的响应
            SqliteHistoryRepo(session).add(HistoryRecord(
                prompt=result.get("prompt", ""),
                image_config_json=req.image_config.model_dump_json(),
                target_model=req.target_model.value,
                llm_used=llm_name,
            ))
        except Exception:  # noqa: BLE001
            logging.getLogger(__name__).warning("历史记录持久化失败", exc_info=True)

    async def stream():
        try:
            async for chunk in _stream_inner():
                yield chunk
        except Exception as e:  # noqa: BLE001 统一错误事件协议
            # 错误轮落库（文本与前端展示一致带「生成失败：」前缀），刷新后不丢
            conversation_id = _persist_error_turn(session, req, f"生成失败：{e}")
            yield _sse("error", {"code": "llm_error", "message": str(e), "retryable": True,
                                 "conversation_id": conversation_id})

    return StreamingResponse(stream(), media_type="text/event-stream")
