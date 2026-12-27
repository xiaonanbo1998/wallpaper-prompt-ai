from app.schemas.image_config import ImageConfig


def format_gpt(config: ImageConfig, scene: str) -> str:
    parts = [scene]
    style_bits = "、".join(b for b in (config.style, config.color_tone, config.texture) if b)
    if style_bits:
        parts.append(f"整体呈现{style_bits}的视觉风格")
    parts.append(f"{config.aspect_ratio} 画幅比例，{config.resolution} 高清壁纸")
    if config.extra:
        parts.append(config.extra)
    return "，".join(parts)
