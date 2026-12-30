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
    llm = FakeStructuredLLM(responses=["竖幅写实摄影，暖色街灯照亮雨后的道路。"])
    graph = build_graph(llm=llm)
    result = graph.invoke({
        "image_config": ImageConfig(aspect_ratio="2:3", style="写实摄影", color_tone="暖色").model_dump(),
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
    assert result["prompt"] == "竖幅写实摄影，暖色街灯照亮雨后的道路。画幅比例为 2:3，分辨率为 1080p。"
    assert result["issues"] == []


def test_graph_only_supplements_the_missing_spec():
    llm = FakeStructuredLLM(responses=["竖幅 ２：３，街灯以 6500K 色温打亮街景。"])
    result = build_graph(llm=llm).invoke({
        "image_config": {"aspect_ratio": "2:3", "resolution": "4K"},
        "target_model": TargetModel.GPT.value,
    })
    assert result["prompt"] == "竖幅 ２：３，街灯以 6500K 色温打亮街景。分辨率为 4K。"


@pytest.mark.parametrize("target", list(TargetModel))
def test_dialogue_guides_the_model_without_being_appended_to_the_prompt(target):
    dialogue = "生成一张 9:16、4K 的清凉西瓜手机壁纸"
    generated = "自然光下，木桌上的冰块围着西瓜切片，9:16 构图上方留白，4K 分辨率。"

    class RecordingLLM(FakeListChatModel):
        def stream(self, messages):
            assert f"用户对话：{dialogue}" in messages[-1].content
            for detail in ("自然光", "留白", "背景是木桌"):
                assert detail in messages[-1].content
            assert target.value in messages[0].content
            yield _chunk(generated[:8])
            yield _chunk(generated[8:])

    result = build_graph(llm=RecordingLLM(responses=["unused"])).invoke({
        "image_config": ImageConfig(extra="自然光").model_dump(),
        "preset_config": {"extra": "留白"},
        "dialogue": dialogue,
        "image_description": "背景是木桌",
        "target_model": target.value,
    })
    assert result["prompt"] == generated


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
    assert result["prompt"] == "最终场景描述。画幅比例为 16:9，分辨率为 1080p。"
