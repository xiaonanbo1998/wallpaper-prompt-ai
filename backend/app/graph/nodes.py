from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.config import get_stream_writer
from pydantic import BaseModel

from app.graph.merge import merge_config
from app.graph.state import ChatState
from app.schemas.image_config import ImageConfig, TargetModel


class PromptDraft(BaseModel):
    scene_description: str


SYSTEM_DRAFT = (
    "你是壁纸提示词撰写专家。根据参数配置、用户对话与参考图描述，"
    "直接返回完整的中文壁纸提示词，不加标题、解释或代码围栏。"
    "将风格、色调、质感、画幅、分辨率及补充要求融入提示词，不另附生硬的参数尾句，"
    "不照抄用户指令，不要求画面出现文字。优先遵循用户当前的明确要求。"
)

TARGET_GUIDANCE = {
    TargetModel.GPT: "使用连贯自然的描述，写清主体、构图和光线。",
    TargetModel.KLING: "使用简短、明确的描述，聚焦主体、环境和镜头构图。",
    TargetModel.JIMENG: "使用清晰的中文描述，突出主体、画面层次和氛围。",
}


def _as_config(d: dict) -> ImageConfig:
    return ImageConfig(**(d or {}))


def parse_config(state: ChatState) -> dict:
    preset = ImageConfig(**(state.get("preset_config") or {})) if state.get("preset_config") else None
    # 用户对话与参考图描述单独交给模型，不写入参数补充字段。
    merged = merge_config(preset, _as_config(state.get("image_config")), None)
    return {"image_config": merged.model_dump()}


def draft_node(state: ChatState, llm) -> dict:
    # 流式：llm.stream 逐 chunk 产出完整提示词，get_stream_writer 透传给 chat 端点
    # （langgraph stream_mode="custom"；测试/直调 graph.invoke 时 writer 为 no-op）
    writer = get_stream_writer()
    hist = state.get("history") or []
    hist_lines = "\n".join(f"[{'用户' if h['role'] == 'user' else '助手'}] {h['text']}"
                           for h in hist)
    user_content = (
        f"近期对话（旧→新）：\n{hist_lines or '（无）'}\n"
        f"参数：{state['image_config']}\n"
        f"用户对话：{state.get('dialogue') or '（无）'}\n"
        f"参考图描述：{state.get('image_description') or '（无）'}"
    )
    target = TargetModel(state["target_model"])
    instructions = f"{SYSTEM_DRAFT}\n目标模型：{target.value}。{TARGET_GUIDANCE[target]}"
    messages = [SystemMessage(content=instructions), HumanMessage(content=user_content)]
    prompt_parts: list[str] = []
    for chunk in llm.stream(messages):
        token = _chunk_text(chunk)
        if token:
            prompt_parts.append(token)
            if writer:
                writer(token)
    prompt = "".join(prompt_parts)
    return {"scene": prompt, "prompt": prompt if prompt.strip() else ""}


def _chunk_text(chunk) -> str:
    """langchain chunk → 文本（content 可能是 str 或分块列表）。"""
    content = getattr(chunk, "content", chunk)
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(
            b.get("text", "") if isinstance(b, dict) else str(b) for b in content
        )
    return str(content) if content else ""


def critique_node(state: ChatState) -> dict:
    scene, issues = state.get("scene", ""), []
    if not scene.strip():
        issues.append("场景描述为空")
    return {"issues": issues}


def refine_node(state: ChatState, llm) -> dict:
    # 只修一轮：场景为空时重试一次生成，无论结果如何都终止
    out = {"refined": True}
    if not state.get("scene", "").strip():
        out.update(draft_node(state, llm))
    return out


def should_refine(state: ChatState) -> str:
    return "refine" if state.get("issues") and not state.get("refined") else "done"
