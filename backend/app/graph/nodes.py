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
    user_content = (
        f"参数：{state['image_config']}\n"
        f"用户对话：{state.get('dialogue') or '（无）'}\n"
        f"参考图描述：{state.get('image_description') or '（无）'}"
    )
    result = draft_chain.invoke([SystemMessage(content=SYSTEM_DRAFT),
                                 HumanMessage(content=user_content)])
    config = _as_config(state["image_config"])
    prompt = format_prompt(config, result.scene_description,
                           TargetModel(state["target_model"]))
    return {"scene": result.scene_description, "prompt": prompt}


def critique_node(state: ChatState) -> dict:
    config = _as_config(state["image_config"])
    scene, issues = state.get("scene", ""), []
    if not scene.strip():
        issues.append("场景描述为空")
    # 参数缺失检查只在首轮做：refine 修不了参数，再查一遍只会死循环
    if not state.get("refined", False):
        for label, value in (("风格", config.style), ("色调", config.color_tone),
                             ("质感", config.texture)):
            if not value:
                issues.append(f"{label}未设置")
    return {"issues": issues}


def refine_node(state: ChatState, llm) -> dict:
    # 只修一轮：参数缺失属于用户配置问题，回传 issues 由上层提示；
    # 场景为空时重试一次生成
    out = {"refined": True}
    if not state.get("scene", "").strip():
        out.update(draft_node(state, llm))
    return out


def should_refine(state: ChatState) -> str:
    return "refine" if state.get("issues") else "done"
