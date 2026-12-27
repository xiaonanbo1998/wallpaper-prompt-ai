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
    })
    assert result["prompt"]
    assert "风格：赛博朋克" in result["prompt"]  # kling 格式
    assert result["issues"] == []


def test_critique_flags_missing_style():
    from app.graph.nodes import critique_node
    state = {"image_config": ImageConfig().model_dump(), "scene": "x", "prompt": "只有场景",
             "target_model": "gpt", "issues": []}
    out = critique_node(state)
    assert len(out["issues"]) > 0
