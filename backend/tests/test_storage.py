from sqlmodel import Session, create_engine, SQLModel

from app.storage.models import TemplateRecord, HistoryRecord
from app.storage.sqlite import SqliteTemplateRepo, SqliteHistoryRepo
from app.schemas.image_config import ImageConfig


def make_session():
    engine = create_engine("sqlite://", echo=False)
    SQLModel.metadata.create_all(engine)
    return Session(engine)


def test_template_crud():
    with make_session() as s:
        repo = SqliteTemplateRepo(s)
        rec = TemplateRecord(name="赛博朋克夜景", aspect_ratio="16:9", resolution="4K",
                             style="赛博朋克", color_tone="冷色霓虹", texture="写实",
                             extra="", target_model="kling", remark="测试")
        saved = repo.save(rec)
        assert saved.id is not None
        assert repo.list_all()[0].name == "赛博朋克夜景"
        cfg = repo.list_all()[0].to_image_config()
        assert isinstance(cfg, ImageConfig)
        assert cfg.style == "赛博朋克"
        assert repo.delete(saved.id) is True
        assert repo.list_all() == []
        assert repo.delete(saved.id) is False


def test_history_crud():
    with make_session() as s:
        repo = SqliteHistoryRepo(s)
        rec = HistoryRecord(prompt="p1", image_config_json='{"aspect_ratio":"16:9"}',
                            target_model="gpt", llm_used="gpt-4o")
        added = repo.add(rec)
        assert added.id is not None
        assert repo.list_all()[0].prompt == "p1"
        assert repo.delete(added.id) is True
