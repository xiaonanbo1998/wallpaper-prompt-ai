from pathlib import Path

import yaml
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    default_model: str = "gpt-4o"
    uploads_ttl_days: int = 7
    uploads_max_bytes: int = 3 * 1024**3  # 3GB
    db_path: Path = BACKEND_DIR.parent / "data" / "app.db"
    uploads_dir: Path = BACKEND_DIR.parent / "data" / "uploads"


def get_settings() -> Settings:
    return Settings()


def load_yaml_defaults(path: Path = BACKEND_DIR / "config.yaml") -> dict:
    """config.yaml 可选：不存在返回空 dict。存默认参数与界面文案。"""
    if not path.exists():
        return {}
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}
