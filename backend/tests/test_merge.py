from app.graph.merge import merge_config
from app.schemas.image_config import ImageConfig


def test_dialogue_overrides_form_overrides_preset():
    preset = ImageConfig(style="赛博朋克", color_tone="冷色", resolution="4K")
    form = ImageConfig(style="极简", resolution="1080p")
    dialogue = ImageConfig(color_tone="暖色")
    merged = merge_config(preset, form, dialogue)
    assert merged.style == "极简"       # 表单覆盖预设
    assert merged.resolution == "1080p"  # 表单覆盖预设
    assert merged.color_tone == "暖色"   # 对话覆盖一切


def test_empty_fields_do_not_override():
    preset = ImageConfig(style="赛博朋克")
    dialogue = ImageConfig()
    merged = merge_config(None, preset, dialogue)
    assert merged.style == "赛博朋克"


def test_extra_concatenates():
    a = ImageConfig(extra="氛围感")
    b = ImageConfig(extra="无文字")
    merged = merge_config(None, a, b)
    assert merged.extra == "氛围感；无文字"


def test_none_sources():
    merged = merge_config(None, None, None)
    assert merged == ImageConfig()


def test_merge_does_not_mutate_preset():
    preset = ImageConfig(style="赛博朋克", extra="原始补充")
    dialogue = ImageConfig(color_tone="暖色", extra="对话补充")
    merged = merge_config(preset, None, dialogue)
    assert preset.style == "赛博朋克"          # preset 未被改写
    assert preset.extra == "原始补充"
    assert merged is not preset
    assert merged.color_tone == "暖色"
