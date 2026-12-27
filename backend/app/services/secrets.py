import json
import os
from pathlib import Path

from app.config import get_settings

PROVIDER_ENV = {"openai": "OPENAI_API_KEY", "deepseek": "DEEPSEEK_API_KEY",
                "dashscope": "DASHSCOPE_API_KEY"}
KNOWN_PROVIDERS = ("openai", "deepseek", "dashscope")


def _secrets_path() -> Path:
    return get_settings().db_path.parent / "secrets.json"


def _read() -> dict:
    p = _secrets_path()
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        return {str(k): str(v) for k, v in data.items()} if isinstance(data, dict) else {}
    except (json.JSONDecodeError, OSError):
        return {}  # 损坏视为空，下次 set 重建


def _write(data: dict) -> None:
    p = _secrets_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(p)


def get_key(provider: str) -> str | None:
    """优先级：secrets.json > 环境变量。"""
    data = _read()
    if data.get(provider):
        return data[provider]
    env_name = PROVIDER_ENV.get(provider, "")
    return os.environ.get(env_name) or None


def set_key(provider: str, key: str) -> None:
    data = _read()
    data[provider] = key
    _write(data)


def delete_key(provider: str) -> None:
    data = _read()
    data.pop(provider, None)
    _write(data)


def all_keys() -> dict[str, str]:
    merged = {}
    for provider in KNOWN_PROVIDERS:
        key = get_key(provider)
        if key:
            merged[provider] = key
    return merged
