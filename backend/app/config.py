import os
from pathlib import Path

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent

# 把 backend/.env 注入 os.environ，使 secrets.get_key 的环境变量兜底能看到 .env 里的 key
load_dotenv(BACKEND_DIR / ".env")


class Settings(BaseSettings):
    # extra="ignore"：兼容用户 .env 里已有的 OPENAI_API_KEY 等额外变量，避免启动即 ValidationError
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    default_model: str = "gpt-4o"
    uploads_ttl_days: int = 7
    uploads_max_bytes: int = 3 * 1024**3  # 3GB
    db_path: Path = BACKEND_DIR.parent / "data" / "app.db"
    uploads_dir: Path = BACKEND_DIR.parent / "data" / "uploads"


def get_settings() -> Settings:
    return Settings()

