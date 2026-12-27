import os
from typing import Literal

from pydantic import BaseModel

from app.schemas.image_config import TargetModel

PROVIDER_ENV = {"openai": "OPENAI_API_KEY", "deepseek": "DEEPSEEK_API_KEY",
                "dashscope": "DASHSCOPE_API_KEY"}

VISION_SUFFIX = "-vision"


class ModelInfo(BaseModel):
    name: str
    provider: Literal["openai", "deepseek", "dashscope"]
    vision: bool


MODEL_REGISTRY: dict[str, ModelInfo] = {
    "gpt-4o": ModelInfo(name="gpt-4o", provider="openai", vision=True),
    "gpt-4o-mini": ModelInfo(name="gpt-4o-mini", provider="openai", vision=True),
    "deepseek-chat": ModelInfo(name="deepseek-chat", provider="deepseek", vision=False),
    "qwen-plus": ModelInfo(name="qwen-plus", provider="dashscope", vision=False),
    "qwen-vl-plus": ModelInfo(name="qwen-vl-plus", provider="dashscope", vision=True),
}

# 目标模型 → 驱动 LLM 的默认偏好（生成中文提示词优先国内模型）
TARGET_DEFAULTS: dict[TargetModel, str] = {
    TargetModel.GPT: "gpt-4o",
    TargetModel.KLING: "deepseek-chat",
    TargetModel.JIMENG: "qwen-plus",
}


class NoSuitableModel(Exception):
    pass


def _pick_from(registry: dict[str, ModelInfo], needs_vision: bool,
               preferred: str | None = None) -> str:
    if preferred and preferred in registry:
        info = registry[preferred]
        if not needs_vision or info.vision:
            return preferred
    for name, info in registry.items():
        if needs_vision and not info.vision:
            continue
        return name
    raise NoSuitableModel("注册表中没有满足 vision 需求的模型")


def pick_model(needs_vision: bool, preferred: str | None = None) -> str:
    return _pick_from(MODEL_REGISTRY, needs_vision, preferred)


def pick_vision_model() -> str:
    """按 API key 可用性挑选视觉模型，避免在未配置 key 时 500。"""
    vision_models = [n for n, m in MODEL_REGISTRY.items() if m.vision]
    for name in vision_models:
        if model_available(MODEL_REGISTRY[name]):
            return name
    raise NoSuitableModel("没有可用的视觉模型（需配置 OPENAI_API_KEY 或 DASHSCOPE_API_KEY）")


def model_available(info: ModelInfo) -> bool:
    return bool(os.environ.get(PROVIDER_ENV[info.provider]))


def get_llm(name: str):
    info = MODEL_REGISTRY.get(name)
    if info is None:
        raise KeyError(f"未注册的模型: {name}")
    if info.provider == "openai":
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model=name, temperature=0.7)
    if info.provider == "deepseek":
        from langchain_deepseek import ChatDeepSeek
        return ChatDeepSeek(model=name, temperature=0.7)
    from langchain_community.chat_models.tongyi import ChatTongyi
    return ChatTongyi(model=name, temperature=0.7)
