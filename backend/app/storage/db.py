from sqlmodel import Session, SQLModel, create_engine

from app.config import get_settings
from app.storage import models  # noqa: F401 确保 metadata 已注册


def get_engine():
    s = get_settings()
    s.db_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(f"sqlite:///{s.db_path}")
    SQLModel.metadata.create_all(engine)
    return engine


_engine = None


def get_session():
    global _engine
    if _engine is None:
        _engine = get_engine()
    with Session(_engine) as session:
        yield session
