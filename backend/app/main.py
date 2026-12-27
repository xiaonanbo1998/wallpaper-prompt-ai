from fastapi import FastAPI
from pathlib import Path

from app.config import get_settings

app = FastAPI(title="Wallpaper Prompt Agent")


@app.get("/health")
def health():
    return {"status": "ok"}


def ensure_data_dirs() -> None:
    s = get_settings()
    s.db_path.parent.mkdir(parents=True, exist_ok=True)
    s.uploads_dir.mkdir(parents=True, exist_ok=True)
