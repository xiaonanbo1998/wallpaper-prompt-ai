from pathlib import Path

import yaml

PRESETS_DIR = Path(__file__).resolve().parent


def load_builtin_presets(path: Path | None = None) -> list[dict]:
    file = path or PRESETS_DIR / "builtin.yaml"
    data = yaml.safe_load(file.read_text(encoding="utf-8")) or []
    return [dict(p) for p in data]
