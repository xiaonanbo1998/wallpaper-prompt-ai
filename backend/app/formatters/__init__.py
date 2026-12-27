from app.schemas.image_config import ImageConfig, TargetModel
from app.formatters.gpt import format_gpt
from app.formatters.jimeng import format_jimeng
from app.formatters.kling import format_kling

_FORMATTERS = {TargetModel.GPT: format_gpt, TargetModel.KLING: format_kling,
               TargetModel.JIMENG: format_jimeng}


def format_prompt(config: ImageConfig, scene: str, target: TargetModel) -> str:
    if not scene or not scene.strip():
        raise ValueError("scene 不能为空")
    return _FORMATTERS[target](config, scene.strip())
