from app.schemas.image_config import ImageConfig


def format_jimeng(config: ImageConfig, scene: str) -> str:
    lines = [f"画面：{scene}"]
    for label, value in (("风格", config.style), ("色调", config.color_tone),
                         ("质感", config.texture)):
        if value:
            lines.append(f"{label}：{value}")
    lines.append(f"画幅比例 {config.aspect_ratio}，{config.resolution} 清晰度")
    if config.extra:
        lines.append(f"补充：{config.extra}")
    return "，".join(lines)
