from pydantic import BaseModel

from app.schemas.image_config import TargetModel
from app.services import secrets

VISION_SUFFIX = "-vision"  # 预留


class ModelInfo(BaseModel):
    name: str
    provider: str
    vision: bool


ARK_BASE_URL = "https://ark.cn-beijing.volces.com/api/v3"
ARK_CODING_BASE_URL = "https://ark.cn-beijing.volces.com/api/coding"

MODEL_REGISTRY: dict[str, ModelInfo] = {
    "gpt-4o": ModelInfo(name="gpt-4o", provider="openai", vision=True),
    "gpt-4o-mini": ModelInfo(name="gpt-4o-mini", provider="openai", vision=True),
    "deepseek-chat": ModelInfo(name="deepseek-chat", provider="deepseek", vision=False),
    "qwen-plus": ModelInfo(name="qwen-plus", provider="dashscope", vision=False),
    "qwen-vl-plus": ModelInfo(name="qwen-vl-plus", provider="dashscope", vision=True),
    "doubao-seed-2-1-turbo-260628": ModelInfo(
        name="doubao-seed-2-1-turbo-260628", provider="ark", vision=True),
    "doubao-seed-2-1-lite-260915": ModelInfo(
        name="doubao-seed-2-1-lite-260915", provider="ark", vision=True),
    "ark-code-latest": ModelInfo(name="ark-code-latest", provider="ark_coding", vision=True),
    "kimi-k3.1-pro": ModelInfo(name="kimi-k3.1-pro", provider="ark_coding", vision=True),
    "doubao-seed-2-1-pro-260915": ModelInfo(
        name="doubao-seed-2-1-pro-260915", provider="ark_coding", vision=True),
}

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
    for name, info in MODEL_REGISTRY.items():
        if info.vision and model_available(info):
            return name
    raise NoSuitableModel(
        "没有可用的视觉模型（需配置 OPENAI_API_KEY、DASHSCOPE_API_KEY、"
        "ARK_API_KEY 或 ARK_CODING_API_KEY）")


def model_available(info: ModelInfo) -> bool:
    return bool(secrets.get_key(info.provider))


def build_chat_model(provider: str, key: str, name: str, temperature: float = 0.7):
    """provider → ChatModel，key 显式传入。验证与常规调用共用。"""
    if provider == "openai":
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model=name, api_key=key, temperature=temperature)
    if provider == "ark":
        # 火山方舟提供 OpenAI 兼容端点，直接复用 ChatOpenAI
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model=name, api_key=key, base_url=ARK_BASE_URL,
                          temperature=temperature)
    if provider == "ark_coding":
        # 火山引擎 Coding Plan：Anthropic 兼容端点，模型名可为控制台路由别名
        # （ark-code-latest/ark-code-test）或已开通的模型 ID（kimi-k3.1-pro 等）。
        # 不传 temperature：部分 thinking 模型只接受 1，交给服务端默认值。
        from langchain_anthropic import ChatAnthropic
        return ChatAnthropic(model=name, api_key=key, base_url=ARK_CODING_BASE_URL)
    if provider == "deepseek":
        from langchain_deepseek import ChatDeepSeek
        return ChatDeepSeek(model=name, api_key=key, temperature=temperature)
    from langchain_community.chat_models.tongyi import ChatTongyi
    return ChatTongyi(model=name, dashscope_api_key=key, temperature=temperature)


def get_llm(name: str):
    info = MODEL_REGISTRY.get(name)
    if info is None:
        raise KeyError(f"未注册的模型: {name}")
    key = secrets.get_key(info.provider)
    if not key:
        raise NoSuitableModel(f"模型 {name} 缺少 API key，请在界面设置中配置")
    return build_chat_model(info.provider, key, name)
