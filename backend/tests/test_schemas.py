import pytest
from pydantic import ValidationError

from app.schemas.image_config import ImageConfig, TargetModel


def test_image_config_defaults():
    c = ImageConfig()
    assert c.aspect_ratio == "16:9"
    assert c.resolution == "1080p"
    assert c.style == ""


def test_image_config_rejects_bad_ratio():
    with pytest.raises(ValidationError):
        ImageConfig(aspect_ratio="7:3")


def test_image_config_allows_empty_ratio_as_unset():
    c = ImageConfig(aspect_ratio="")
    assert c.aspect_ratio == ""


def test_target_model_values():
    assert TargetModel("gpt") is TargetModel.GPT
    assert TargetModel.KLING.value == "kling"
    assert TargetModel.JIMENG.value == "jimeng"


def test_new_ratios_accepted():
    for r in ("3:4", "2:3", "3:2"):
        assert ImageConfig(aspect_ratio=r).aspect_ratio == r
