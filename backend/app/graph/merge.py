from app.schemas.image_config import ImageConfig

_FIELDS = ("aspect_ratio", "resolution", "style", "color_tone", "texture")


def merge_config(preset: ImageConfig | None, form: ImageConfig | None,
                 dialogue: ImageConfig | None) -> ImageConfig:
    merged = preset.model_copy() if preset else ImageConfig()
    for source in (form, dialogue):
        if source is None:
            continue
        for f in _FIELDS:
            v = getattr(source, f)
            if v:
                setattr(merged, f, v)
        if source.extra:
            merged.extra = f"{merged.extra}；{source.extra}" if merged.extra else source.extra
    return merged
