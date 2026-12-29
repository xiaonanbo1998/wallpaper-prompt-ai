from datetime import datetime, timezone

from sqlmodel import Field, SQLModel

from app.schemas.image_config import ImageConfig


class TemplateRecord(SQLModel, table=True):
    __tablename__ = "templates"
    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(index=True)
    aspect_ratio: str = "16:9"
    resolution: str = "1080p"
    style: str = ""
    color_tone: str = ""
    texture: str = ""
    extra: str = ""
    target_model: str = "gpt"
    remark: str = ""

    def to_image_config(self) -> ImageConfig:
        return ImageConfig(
            aspect_ratio=self.aspect_ratio, resolution=self.resolution,
            style=self.style, color_tone=self.color_tone,
            texture=self.texture, extra=self.extra,
        )


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class HistoryRecord(SQLModel, table=True):
    __tablename__ = "history"
    id: int | None = Field(default=None, primary_key=True)
    prompt: str
    image_config_json: str
    target_model: str
    llm_used: str
    created_at: datetime = Field(default_factory=utcnow)


class ConversationRecord(SQLModel, table=True):
    __tablename__ = "conversations"
    id: int | None = Field(default=None, primary_key=True)
    title: str
    pinned: bool = False
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class MessageRecord(SQLModel, table=True):
    __tablename__ = "messages"
    id: int | None = Field(default=None, primary_key=True)
    conversation_id: int = Field(index=True, foreign_key="conversations.id")
    role: str  # "user" | "assistant" | "error"（error=失败轮错误提示，仅前端渲染为错误气泡）
    text: str
    image_ids_json: str = "[]"
    image_purposes_json: str = "[]"
    # 发送时刻的参数快照（user 消息），用于历史消息还原气泡/结果卡片上的配置 tags
    image_config_json: str = "{}"
    created_at: datetime = Field(default_factory=utcnow)
