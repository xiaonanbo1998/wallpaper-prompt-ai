from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel

from app.formatters import format_prompt
from app.graph.merge import merge_config
from app.graph.state import ChatState
from app.schemas.image_config import ImageConfig, TargetModel


class PromptDraft(BaseModel):
    scene_description: str


SYSTEM_DRAFT = (
    "你是壁纸提示词撰写专家。根据参数配置、用户对话与参考图描述，"
    "撰写一段富有画面感的场景描述（scene_description），150字以内，"
    "不包含风格/色调/质感等参数复述（参数会另行拼接），不包含任何文字内容。"
)


def _as_config(d: dict) -> ImageConfig:
    return ImageConfig(**(d or {}))


def parse_config(state: ChatState) -> dict:
    preset = ImageConfig(**(state.get("preset_config") or {})) if state.get("preset_config") else None
    # 对话源：aspect_ratio/resolution 用 "" 表示"未设置"，
    # 避免架构默认值(16:9/1080p)假借"对话指令"覆盖表单
    dialogue_src = ImageConfig(aspect_ratio="", resolution="",
                               extra=state.get("dialogue", ""))
    merged = merge_config(preset, _as_config(state.get("image_config")), dialogue_src)
    desc = state.get("image_description") or ""
    if desc:
        merged.extra = f"{merged.extra}；参考图：{desc}" if merged.extra else f"参考图：{desc}"
    return {"image_config": merged.model_dump()}


def draft_node(state: ChatState, llm) -> dict:
    draft_chain = llm.with_structured_output(PromptDraft)
    hist = state.get("history") or []
    hist_lines = "\n".join(f"[{'用户' if h['role'] == 'user' else '助手'}] {h['text']}"
                           for h in hist)
    user_content = (
        f"近期对话（旧→新）：\n{hist_lines or '（无）'}\n"
        f"参数：{state['image_config']}\n"
        f"用户对话：{state.get('dialogue') or '（无）'}\n"
        f"参考图描述：{state.get('image_description') or '（无）'}"
    )
    result = draft_chain.invoke([SystemMessage(content=SYSTEM_DRAFT),
                                 HumanMessage(content=user_content)])
    config = _as_config(state["image_config"])
    scene = result.scene_description
    # 空场景不拼接 prompt，交给 critique→refine 处理（format_prompt 对空场景会抛错）
    prompt = (format_prompt(config, scene, TargetModel(state["target_model"]))
              if scene.strip() else "")
    return {"scene": scene, "prompt": prompt}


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
