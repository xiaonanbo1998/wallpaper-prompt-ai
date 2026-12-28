import pytest

from app.llm.registry import (
    MODEL_REGISTRY,
    NoSuitableModel,
    model_available,
    pick_model,
    pick_vision_model,
)


@pytest.fixture(autouse=True)
def tmp_secrets(tmp_path, monkeypatch):
    """隔离 secrets.json，避免读到真实 data/secrets.json 中的 key。"""
    monkeypatch.setenv("DB_PATH", str(tmp_path / "app.db"))
    yield tmp_path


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


def test_pick_vision_model_respects_available_keys(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.setenv("DASHSCOPE_API_KEY", "sk-test")
    assert pick_vision_model() == "qwen-vl-plus"


def test_pick_vision_model_prefers_openai_when_both_set(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("DASHSCOPE_API_KEY", "sk-test")
    assert pick_vision_model() == "gpt-4o"


def test_pick_vision_model_no_keys_raises(monkeypatch):
    for k in ("OPENAI_API_KEY", "DEEPSEEK_API_KEY", "DASHSCOPE_API_KEY", "ARK_API_KEY",
              "ARK_CODING_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    with pytest.raises(NoSuitableModel):
        pick_vision_model()


def test_build_chat_model_ark_uses_openai_compat_base_url():
    from app.llm.registry import ARK_BASE_URL, build_chat_model

    llm = build_chat_model("ark", "ark-key", "doubao-seed-2-1-turbo-260628")
    assert llm.openai_api_base == ARK_BASE_URL


def test_build_chat_model_ark_coding_uses_anthropic_compat_base_url():
    from app.llm.registry import ARK_CODING_BASE_URL, build_chat_model

    llm = build_chat_model("ark_coding", "ark-key", "ark-code-latest")
    assert ARK_CODING_BASE_URL in llm.anthropic_api_url
    assert llm.model == "ark-code-latest"


def test_get_llm_raises_without_key(monkeypatch):
    from app.llm import registry

    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setenv("DB_PATH", "/nonexistent-tmp-secrets-dir/app.db")
    with pytest.raises(registry.NoSuitableModel, match="缺少 API key"):
        registry.get_llm("gpt-4o")
