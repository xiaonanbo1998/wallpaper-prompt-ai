import pytest

from app.formatters import format_prompt
from app.schemas.image_config import ImageConfig, TargetModel

CFG = ImageConfig(aspect_ratio="16:9", resolution="4K", style="赛博朋克",
                  color_tone="冷色霓虹", texture="写实渲染", extra="无文字元素")


def test_gpt_style_is_natural_language():
    out = format_prompt(CFG, "未来都市的雨夜街景", TargetModel.GPT)
    assert "未来都市的雨夜街景" in out
    assert "赛博朋克" in out and "冷色霓虹" in out and "写实渲染" in out
    assert "16:9" in out and "4K" in out
    assert "无文字元素" in out
    assert "风格：" not in out  # GPT 系不用结构化标签


def test_kling_style_is_structured():
    out = format_prompt(CFG, "未来都市的雨夜街景", TargetModel.KLING)
    assert "风格：赛博朋克" in out
    assert "色调：冷色霓虹" in out
    assert "质感：写实渲染" in out
    assert "画幅：16:9" in out


def test_jimeng_style_is_structured():
    out = format_prompt(CFG, "未来都市的雨夜街景", TargetModel.JIMENG)
    assert "画面：未来都市的雨夜街景" in out
    assert "质感：写实渲染" in out


def test_empty_scene_raises():
    with pytest.raises(ValueError):
        format_prompt(CFG, "", TargetModel.GPT)
