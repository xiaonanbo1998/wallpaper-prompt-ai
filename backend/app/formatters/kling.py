from app.schemas.image_config import ImageConfig


def format_kling(config: ImageConfig, scene: str) -> str:
    lines = [scene]
    for label, value in (("风格", config.style), ("色调", config.color_tone),
                         ("质感", config.texture)):
        if value:
            lines.append(f"{label}：{value}")
    lines.append(f"画幅：{config.aspect_ratio}，分辨率：{config.resolution}")
    if config.extra:
        lines.append(config.extra)
    return "；".join(lines)
