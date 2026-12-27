import pytest

from app.llm.registry import MODEL_REGISTRY, NoSuitableModel, model_available, pick_model


def test_registry_has_vision_and_non_vision():
    assert any(m.vision for m in MODEL_REGISTRY.values())
    assert any(not m.vision for m in MODEL_REGISTRY.values())


def test_pick_model_vision():
    name = pick_model(needs_vision=True)
    assert MODEL_REGISTRY[name].vision is True


def test_pick_model_preferred():
    assert pick_model(needs_vision=False, preferred="deepseek-chat") == "deepseek-chat"


def test_pick_model_preferred_vision_mismatch_falls_back():
    name = pick_model(needs_vision=True, preferred="deepseek-chat")
    assert MODEL_REGISTRY[name].vision is True  # deepseek-chat 无 vision，自动回退


def test_model_available_checks_env(monkeypatch):
    info = MODEL_REGISTRY["gpt-4o"]
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    assert model_available(info) is False
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    assert model_available(info) is True


def test_no_suitable_model():
    with pytest.raises(NoSuitableModel):
        # 构造一个空注册表场景：直接调内部逻辑
        from app.llm.registry import _pick_from
        _pick_from({}, needs_vision=True, preferred=None)
