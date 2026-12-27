from app.presets.loader import load_builtin_presets


def test_builtin_presets_exist():
    presets = load_builtin_presets()
    assert len(presets) >= 3
    names = {p["name"] for p in presets}
    assert "赛博朋克夜景" in names
    for p in presets:
        assert p["aspect_ratio"] in {"16:9", "9:16", "1:1", "4:3", "21:9"}
        assert p["target_model"] in {"gpt", "kling", "jimeng"}
