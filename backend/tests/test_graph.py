from typing import ClassVar

from langchain_core.language_models import FakeListChatModel

from app.graph.builder import build_graph
from app.schemas.image_config import ImageConfig, TargetModel


class FakeStructuredLLM(FakeListChatModel):
    """FakeListChatModel + with_structured_output 支持。"""
    def with_structured_output(self, schema, **kwargs):
        class FakeStructured:
            def __init__(self, parent):
                self.parent = parent
                self._i = 0
            def invoke(self, messages):
                from app.graph.nodes import PromptDraft
                return PromptDraft(scene_description="未来都市雨夜霓虹街景")
        return FakeStructured(self)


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


def test_critique_flags_empty_scene_only():
    from app.graph.nodes import critique_node
    state = {"image_config": ImageConfig().model_dump(), "scene": "x", "prompt": "只有场景",
             "target_model": "gpt", "issues": []}
    out = critique_node(state)
    assert out["issues"] == []  # 可选参数缺失不算缺陷
    empty = critique_node({**state, "scene": ""})
    assert empty["issues"] == ["场景描述为空"]


def test_graph_terminates_after_one_refine_on_empty_scene():
    from app.graph.nodes import PromptDraft

    class EmptyThenRealLLM(FakeStructuredLLM):
        calls: ClassVar[int] = 0
        def with_structured_output(self, schema, **kwargs):
            class C:
                def invoke(self, messages):
                    EmptyThenRealLLM.calls += 1
                    scene = "最终场景描述" if EmptyThenRealLLM.calls > 1 else ""
                    return PromptDraft(scene_description=scene)
            return C()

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
