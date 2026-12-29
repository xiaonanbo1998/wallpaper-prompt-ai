from typing import ClassVar

import pytest
from langchain_core.language_models import FakeListChatModel
from langchain_core.messages import AIMessageChunk

from app.graph.builder import build_graph
from app.schemas.image_config import ImageConfig, TargetModel


def _chunk(text: str):
    """单 chunk 包装（draft_node 读取 .content）。"""
    return AIMessageChunk(content=text)


class FakeStructuredLLM(FakeListChatModel):
    """FakeListChatModel：draft_node 走 llm.stream，按 responses 依次产出场景文本。"""


def test_graph_happy_path():
    llm = FakeStructuredLLM(responses=["unused"])
    graph = build_graph(llm=llm)
    result = graph.invoke({
        "image_config": ImageConfig(style="赛博朋克", color_tone="冷色").model_dump(),
        "preset_config": None,
        "dialogue": "",
        "image_description": "",
        "target_model": TargetModel.KLING.value,
        "llm_name": "",
        "scene": "",
        "prompt": "",
        "issues": [],
        "refined": False,
    })
    assert result["prompt"]
    assert "风格：赛博朋克" in result["prompt"]  # kling 格式
    assert result["issues"] == []


@pytest.mark.parametrize("target", list(TargetModel))
def test_dialogue_guides_the_model_without_being_appended_to_the_prompt(target):
    dialogue = "生成一张清凉的西瓜手机壁纸"

    class RecordingLLM(FakeListChatModel):
        def stream(self, messages):
            assert f"用户对话：{dialogue}" in messages[-1].content
            yield _chunk("冰块上的西瓜切片")

    result = build_graph(llm=RecordingLLM(responses=["unused"])).invoke({
        "image_config": ImageConfig(extra="自然光").model_dump(),
        "preset_config": {"extra": "留白"},
        "dialogue": dialogue,
        "image_description": "背景是木桌",
        "target_model": target.value,
    })
    assert dialogue not in result["prompt"]
    for detail in ("冰块上的西瓜切片", "自然光", "留白", "背景是木桌"):
        assert detail in result["prompt"]


def test_critique_flags_empty_scene_only():
    from app.graph.nodes import critique_node
    state = {"image_config": ImageConfig().model_dump(), "scene": "x", "prompt": "只有场景",
             "target_model": "gpt", "issues": []}
    out = critique_node(state)
    assert out["issues"] == []  # 可选参数缺失不算缺陷
    empty = critique_node({**state, "scene": ""})
    assert empty["issues"] == ["场景描述为空"]


def test_graph_terminates_after_one_refine_on_empty_scene():
    from app.graph.nodes import PromptDraft  # noqa: F401 兼容既有引用

    class EmptyThenRealLLM(FakeListChatModel):
        """首次 stream 返回空场景，第二次返回真实场景。"""
        calls: ClassVar[int] = 0

        def stream(self, messages):
            EmptyThenRealLLM.calls += 1
            scene = "最终场景描述" if EmptyThenRealLLM.calls > 1 else ""
            yield _chunk(scene)

    llm = EmptyThenRealLLM(responses=["unused"])
    EmptyThenRealLLM.calls = 0
    graph = build_graph(llm=llm)
    result = graph.invoke({
        "image_config": ImageConfig(style="赛博朋克", color_tone="冷色", texture="写实").model_dump(),
        "preset_config": None, "dialogue": "", "image_description": "",
        "target_model": TargetModel.KLING.value, "llm_name": "",
        "scene": "", "prompt": "", "issues": [], "refined": False,
    })
    assert EmptyThenRealLLM.calls == 2  # 首稿空场景 → refine 重试一次 → 终止
    assert result["issues"] == []
    assert result["scene"] == "最终场景描述"
    assert "风格：赛博朋克" in result["prompt"]
