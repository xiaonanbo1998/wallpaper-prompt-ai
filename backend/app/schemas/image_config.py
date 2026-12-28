from enum import Enum

from pydantic import BaseModel, field_validator

ALLOWED_RATIOS = {"16:9", "9:16", "1:1", "4:3", "21:9", "3:4", "2:3", "3:2"}


class ImageConfig(BaseModel):
    aspect_ratio: str = "16:9"
    resolution: str = "1080p"
    style: str = ""
    color_tone: str = ""
    texture: str = ""
    extra: str = ""

    @field_validator("aspect_ratio")
    @classmethod
    def check_ratio(cls, v: str) -> str:
        if v and v not in ALLOWED_RATIOS:  # "" 表示未设置（对话源占位），放行
            raise ValueError(f"aspect_ratio 必须是 {sorted(ALLOWED_RATIOS)} 之一")
        return v

    @property
    def aspect_ratio_valid(self) -> bool:
        return self.aspect_ratio in ALLOWED_RATIOS


class TargetModel(str, Enum):
    GPT = "gpt"
    KLING = "kling"
    JIMENG = "jimeng"
