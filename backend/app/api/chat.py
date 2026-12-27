import json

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
from app.storage.models import HistoryRecord
from app.storage.sqlite import SqliteHistoryRepo, SqliteTemplateRepo

router = APIRouter(prefix="/api")


class ChatRequest(BaseModel):
    image_config: ImageConfig
    dialogue: str = ""
    image_description: str = ""
    target_model: TargetModel = TargetModel.GPT
    preset_name: str | None = None
    llm_name: str | None = None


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


@router.post("/chat")
async def chat(req: ChatRequest, session: Session = Depends(get_session)):
    async def stream():
        try:
            llm_name = req.llm_name or pick_model(
                needs_vision=False, preferred=TARGET_DEFAULTS.get(req.target_model))
            info = MODEL_REGISTRY[llm_name]
            if req.llm_name and not model_available(info):
                # 用户显式指定的模型缺 key：立刻给出明确错误
                raise RuntimeError(f"模型 {llm_name} 缺少 API key，请先在 .env 配置")
            if model_available(info):
                llm = get_llm(llm_name)
            else:
                # 未显式指定且无 key：交给 build_graph 自行解析，届时统一走错误事件
                llm = None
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
                "refined": False,
            }
            yield _sse("stage", {"stage": "drafting"})
            result = await graph.ainvoke(state)
            yield _sse("final", {
                "prompt": result.get("prompt", ""),
                "image_config": result.get("image_config"),
                "llm_used": llm_name,
                "issues": result.get("issues", []),
            })
            SqliteHistoryRepo(session).add(HistoryRecord(
                prompt=result.get("prompt", ""),
                image_config_json=req.image_config.model_dump_json(),
                target_model=req.target_model.value,
                llm_used=llm_name,
            ))
        except Exception as e:  # noqa: BLE001 统一错误事件协议
            yield _sse("error", {"code": "llm_error", "message": str(e), "retryable": True})

    return StreamingResponse(stream(), media_type="text/event-stream")
