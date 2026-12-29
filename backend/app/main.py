from fastapi import FastAPI
from pathlib import Path

from app.api.chat import router as chat_router
from app.api.conversations import router as conversations_router
from app.api.library import router as library_router
from app.api.models import router as models_router
from app.api.settings import router as settings_router
from app.api.uploads import router as uploads_router
from app.config import get_settings
from app.services.cleanup import cleanup_uploads

app = FastAPI(title="Wallpaper Prompt Agent")
app.include_router(models_router)
app.include_router(library_router)
app.include_router(conversations_router)
app.include_router(uploads_router)
app.include_router(chat_router)
app.include_router(settings_router)


@app.on_event("startup")
def startup_cleanup():
    s = get_settings()
    s.uploads_dir.mkdir(parents=True, exist_ok=True)
    cleanup_uploads(s.uploads_dir, s.uploads_ttl_days, s.uploads_max_bytes)
    _migrate_sqlite()


def _migrate_sqlite() -> None:
    """create_all 不改已有表：轻量补列（如 messages.image_config_json）。"""
    import logging

    from sqlalchemy import text
    from sqlmodel import Session

    from app.storage.db import get_engine
    from app.storage.models import MessageRecord  # noqa: F401 确保 metadata 已注册

    try:
        with Session(get_engine()) as s:
            cols = {r[1] for r in s.exec(text("PRAGMA table_info(messages)"))}
            if "image_config_json" not in cols:
                s.exec(text(
                    "ALTER TABLE messages ADD COLUMN image_config_json VARCHAR "
                    "DEFAULT '{}' NOT NULL"))
                s.commit()
    except Exception:  # noqa: BLE001 迁移失败不阻断启动，落库时报错更可见
        logging.getLogger(__name__).warning("sqlite 轻量迁移失败", exc_info=True)


@app.get("/health")
def health():
    return {"status": "ok"}


def ensure_data_dirs() -> None:
    s = get_settings()
    s.db_path.parent.mkdir(parents=True, exist_ok=True)
    s.uploads_dir.mkdir(parents=True, exist_ok=True)
