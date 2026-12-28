from typing import TypedDict


class ChatState(TypedDict):
    image_config: dict
    preset_config: dict | None
    dialogue: str
    image_description: str
    target_model: str
    llm_name: str
    scene: str
    prompt: str
    issues: list[str]
    history: list[dict]  # 近期对话 [{"role", "text"}]，仅 draft 拼接进 prompt
    # 是否已执行过一轮 refine（参数缺失检查只在首轮做，保证"只修一轮"）
    refined: bool
