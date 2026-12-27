# 壁纸提示词智能体实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本地运行的图片提示词生成智能体：表单 + 预设 + 对话三合一配置，产出适配 GPT 系 / 可灵 / 即梦的提示词，含图片参考分析与参数建议回填。

**Architecture:** FastAPI 后端承载 LangGraph 工作流（config_parse → draft → critique → refine），Repository 接口隔离 SQLite 存储（为二期 MCP 预留），React 18 + Ant Design 5 前端通过 SSE 与后端交互。

**Tech Stack:** Python 3.11 / FastAPI / LangGraph / SQLModel / Pillow；React 18 / TypeScript / Vite / Ant Design 5 / Zustand / Tailwind CSS。

**Spec:** `docs/superpowers/specs/2026-12-27-wallpaper-prompt-agent-design.md`

## Global Constraints

- Python ≥ 3.11；Node ≥ 18
- API key 一律放 `.env`，不入库不入 git（`.gitignore` 含 `.env`、`data/`、`node_modules/`）
- uploads 限制：单文件 ≤ 10MB，格式 png/jpeg/webp；长边压缩至 1568px 转 webp
- uploads 清理：单文件 7 天 TTL；`data/uploads/` 总量上限 3GB（3 * 1024³ 字节），超限按最旧优先删除
- SSE 错误事件统一格式：`{"code": ..., "message": ..., "retryable": true|false}`
- config_parse 优先级：对话指令 > 表单 > 预设
- 驱动 LLM 带 `vision: bool` 标记；含图片自动路由 vision 模型
- 一期不做：生图 API 调用、Midjourney/SD 参数语法、多用户

---

### Task 1: 后端脚手架 + 配置加载

**Files:**
- Create: `backend/pyproject.toml`, `backend/app/__init__.py`, `backend/app/main.py`, `backend/app/config.py`, `backend/config.yaml.example`, `backend/tests/__init__.py`, `backend/tests/test_health.py`, `backend/tests/test_config.py`, `.gitignore`

**Interfaces:**
- Produces: `app.config.Settings`（pydantic-settings 单例 `get_settings()`，字段 `default_model: str`、`uploads_dir: Path`、`db_path: Path`、`uploads_ttl_days: int = 7`、`uploads_max_bytes: int = 3 * 1024**3`）；FastAPI app，`GET /health` 返回 `{"status": "ok"}`

- [ ] **Step 1: 初始化项目与依赖**

`backend/pyproject.toml`:

```toml
[project]
name = "wallpaper-prompt-agent"
version = "0.1.0"
requires-python = ">=3.11"
dependencies = [
    "fastapi>=0.115",
    "uvicorn[standard]>=0.30",
    "sqlmodel>=0.0.22",
    "langchain-core>=0.3",
    "langgraph>=0.2",
    "langchain-openai>=0.2",
    "langchain-deepseek>=0.1",
    "langchain-community>=0.3",
    "pillow>=10.0",
    "pyyaml>=6.0",
    "python-multipart>=0.0.9",
    "pydantic-settings>=2.0",
]

[dependency-groups]
dev = ["pytest>=8.0", "pytest-asyncio>=0.24", "httpx>=0.27"]

[tool.pytest.ini_options]
testpaths = ["tests"]
asyncio_mode = "auto"
```

`.gitignore`（仓库根目录）:

```
.env
data/
node_modules/
__pycache__/
*.pyc
dist/
.venv/
```

运行: `cd backend && uv sync`
Expected: 创建 `.venv`，依赖安装成功。

- [ ] **Step 2: 写失败测试（健康检查 + 配置）**

`backend/tests/test_health.py`:

```python
from fastapi.testclient import TestClient
from app.main import app


def test_health():
    client = TestClient(app)
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}
```

`backend/tests/test_config.py`:

```python
from app.config import Settings


def test_settings_defaults():
    s = Settings()
    assert s.uploads_ttl_days == 7
    assert s.uploads_max_bytes == 3 * 1024**3
    assert s.default_model == "gpt-4o"


def test_settings_env_override(monkeypatch):
    monkeypatch.setenv("DEFAULT_MODEL", "deepseek-chat")
    s = Settings()
    assert s.default_model == "deepseek-chat"
```

- [ ] **Step 3: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_health.py tests/test_config.py -v`
Expected: FAIL，`ModuleNotFoundError: No module named 'app'`。

- [ ] **Step 4: 最小实现**

`backend/app/config.py`:

```python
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
```

`backend/config.yaml.example`:

```yaml
# 复制为 config.yaml 按需覆盖
image_config:
  aspect_ratio: "16:9"
  resolution: "1080p"
```

`backend/app/main.py`:

```python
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
```

`backend/app/__init__.py`、`backend/tests/__init__.py`、`backend/app/api/__init__.py`、`backend/app/graph/__init__.py`、`backend/app/storage/__init__.py`、`backend/app/formatters/__init__.py`、`backend/app/llm/__init__.py`、`backend/app/schemas/__init__.py` 均为空文件。

- [ ] **Step 5: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_health.py tests/test_config.py -v`
Expected: 3 passed。

- [ ] **Step 6: Commit**

```bash
git add .gitignore backend/pyproject.toml backend/uv.lock backend/app backend/tests backend/config.yaml.example
git commit -m "feat: 后端脚手架与配置加载"
```

---

### Task 2: 核心数据模型 ImageConfig / TargetModel

**Files:**
- Create: `backend/app/schemas/image_config.py`
- Test: `backend/tests/test_schemas.py`

**Interfaces:**
- Produces: `ImageConfig`（字段 `aspect_ratio: str = "16:9"`、`resolution: str = "1080p"`、`style: str = ""`、`color_tone: str = ""`、`texture: str = ""`、`extra: str = ""`，校验 aspect_ratio ∈ {"16:9","9:16","1:1","4:3","21:9"}）；`TargetModel(str, Enum)`：`GPT="gpt"`, `KLING="kling"`, `JIMENG="jimeng"`

- [ ] **Step 1: 写失败测试**

`backend/tests/test_schemas.py`:

```python
import pytest
from pydantic import ValidationError

from app.schemas.image_config import ImageConfig, TargetModel


def test_image_config_defaults():
    c = ImageConfig()
    assert c.aspect_ratio == "16:9"
    assert c.resolution == "1080p"
    assert c.style == ""


def test_image_config_rejects_bad_ratio():
    with pytest.raises(ValidationError):
        ImageConfig(aspect_ratio="7:3")


def test_target_model_values():
    assert TargetModel("gpt") is TargetModel.GPT
    assert TargetModel.KLING.value == "kling"
    assert TargetModel.JIMENG.value == "jimeng"
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_schemas.py -v`
Expected: FAIL，`ModuleNotFoundError`。

- [ ] **Step 3: 实现**

`backend/app/schemas/image_config.py`:

```python
from enum import Enum

from pydantic import BaseModel

ALLOWED_RATIOS = {"16:9", "9:16", "1:1", "4:3", "21:9"}


class ImageConfig(BaseModel):
    aspect_ratio: str = "16:9"
    resolution: str = "1080p"
    style: str = ""
    color_tone: str = ""
    texture: str = ""
    extra: str = ""

    @property
    def aspect_ratio_valid(self) -> bool:
        return self.aspect_ratio in ALLOWED_RATIOS


class TargetModel(str, Enum):
    GPT = "gpt"
    KLING = "kling"
    JIMENG = "jimeng"
```

补上校验（放同文件，使用 field_validator）：

```python
from pydantic import BaseModel, field_validator


class ImageConfig(BaseModel):
    # ...字段同上...
    @field_validator("aspect_ratio")
    @classmethod
    def check_ratio(cls, v: str) -> str:
        if v and v not in ALLOWED_RATIOS:  # "" 表示未设置（对话源占位），放行
            raise ValueError(f"aspect_ratio 必须是 {sorted(ALLOWED_RATIOS)} 之一")
        return v
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_schemas.py -v`
Expected: 3 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/schemas backend/tests/test_schemas.py
git commit -m "feat: ImageConfig 与 TargetModel 数据模型"
```

---

### Task 3: Repository 接口 + SQLite 实现（MCP 预留）

**Files:**
- Create: `backend/app/storage/interfaces.py`, `backend/app/storage/sqlite.py`
- Test: `backend/tests/test_storage.py`

**Interfaces:**
- Produces:
  - `TemplateRecord(SQLModel)`：`id: int|None`, `name: str`, `aspect_ratio/resolution/style/color_tone/texture/extra: str`, `target_model: str`, `remark: str = ""`，方法 `to_image_config() -> ImageConfig`
  - `HistoryRecord(SQLModel)`：`id`, `prompt: str`, `image_config_json: str`, `target_model: str`, `llm_used: str`, `created_at: datetime`
  - `TemplateRepo` Protocol：`list_all() -> list[TemplateRecord]`、`save(rec) -> TemplateRecord`、`delete(id: int) -> bool`
  - `HistoryRepo` Protocol：`list_all(limit=100) -> list[HistoryRecord]`、`add(rec) -> HistoryRecord`、`delete(id: int) -> bool`
  - `SqliteTemplateRepo(session)`, `SqliteHistoryRepo(session)`；`get_session()` 依赖工厂（`backend/app/storage/db.py`）

- [ ] **Step 1: 写失败测试**

`backend/tests/test_storage.py`:

```python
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
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_storage.py -v`
Expected: FAIL，`No module named 'app.storage.models'`。

- [ ] **Step 3: 实现**

`backend/app/storage/models.py`:

```python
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
```

`backend/app/storage/interfaces.py`:

```python
from typing import Protocol

from app.storage.models import HistoryRecord, TemplateRecord


class TemplateRepo(Protocol):
    def list_all(self) -> list[TemplateRecord]: ...
    def save(self, rec: TemplateRecord) -> TemplateRecord: ...
    def delete(self, rec_id: int) -> bool: ...


class HistoryRepo(Protocol):
    def list_all(self, limit: int = 100) -> list[HistoryRecord]: ...
    def add(self, rec: HistoryRecord) -> HistoryRecord: ...
    def delete(self, rec_id: int) -> bool: ...
```

`backend/app/storage/sqlite.py`:

```python
from sqlmodel import Session, select

from app.storage.models import HistoryRecord, TemplateRecord


class SqliteTemplateRepo:
    def __init__(self, session: Session):
        self.session = session

    def list_all(self) -> list[TemplateRecord]:
        return list(self.session.exec(select(TemplateRecord).order_by(TemplateRecord.id)))

    def save(self, rec: TemplateRecord) -> TemplateRecord:
        self.session.add(rec)
        self.session.commit()
        self.session.refresh(rec)
        return rec

    def delete(self, rec_id: int) -> bool:
        rec = self.session.get(TemplateRecord, rec_id)
        if rec is None:
            return False
        self.session.delete(rec)
        self.session.commit()
        return True


class SqliteHistoryRepo:
    def __init__(self, session: Session):
        self.session = session

    def list_all(self, limit: int = 100) -> list[HistoryRecord]:
        return list(self.session.exec(
            select(HistoryRecord).order_by(HistoryRecord.id.desc()).limit(limit)))

    def add(self, rec: HistoryRecord) -> HistoryRecord:
        self.session.add(rec)
        self.session.commit()
        self.session.refresh(rec)
        return rec

    def delete(self, rec_id: int) -> bool:
        rec = self.session.get(HistoryRecord, rec_id)
        if rec is None:
            return False
        self.session.delete(rec)
        self.session.commit()
        return True
```

`backend/app/storage/db.py`:

```python
from sqlmodel import Session, create_engine
from app.config import get_settings
from app.storage.models import SQLModel  # noqa: F401 确保 metadata 已注册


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
```

注意：`SQLModel` 需从 `sqlmodel` 导入（`from sqlmodel import SQLModel`），上面 `db.py` 修正为：

```python
from sqlmodel import Session, SQLModel, create_engine
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_storage.py -v`
Expected: 2 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/storage backend/tests/test_storage.py
git commit -m "feat: Repository 接口与 SQLite 实现"
```

---

### Task 4: 内置预设加载

**Files:**
- Create: `backend/app/presets/__init__.py`, `backend/app/presets/builtin.yaml`, `backend/app/presets/loader.py`
- Test: `backend/tests/test_presets.py`

**Interfaces:**
- Produces: `load_builtin_presets() -> list[dict]`，每个 dict 含 `name, aspect_ratio, resolution, style, color_tone, texture, extra, target_model, remark`

- [ ] **Step 1: 写失败测试**

`backend/tests/test_presets.py`:

```python
from app.presets.loader import load_builtin_presets


def test_builtin_presets_exist():
    presets = load_builtin_presets()
    assert len(presets) >= 3
    names = {p["name"] for p in presets}
    assert "赛博朋克夜景" in names
    for p in presets:
        assert p["aspect_ratio"] in {"16:9", "9:16", "1:1", "4:3", "21:9"}
        assert p["target_model"] in {"gpt", "kling", "jimeng"}
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_presets.py -v`
Expected: FAIL，`No module named 'app.presets'`。

- [ ] **Step 3: 实现**

`backend/app/presets/builtin.yaml`:

```yaml
- name: 赛博朋克夜景
  aspect_ratio: "16:9"
  resolution: 4K
  style: 赛博朋克
  color_tone: 冷色霓虹
  texture: 写实渲染
  extra: ""
  target_model: kling
  remark: 霓虹灯都市夜景壁纸

- name: 极简自然晨光
  aspect_ratio: "21:9"
  resolution: 2K
  style: 极简摄影
  color_tone: 暖色柔光
  texture: 胶片颗粒
  extra: ""
  target_model: gpt
  remark: 宽幅晨光风景

- name: 吉卜力手绘
  aspect_ratio: "16:9"
  resolution: 1080p
  style: 吉卜力
  color_tone: 明亮清新
  texture: 手绘水彩
  extra: ""
  target_model: jimeng
  remark: 动画风格插画壁纸
```

`backend/app/presets/loader.py`:

```python
from pathlib import Path

import yaml

PRESETS_DIR = Path(__file__).resolve().parent


def load_builtin_presets(path: Path | None = None) -> list[dict]:
    file = path or PRESETS_DIR / "builtin.yaml"
    data = yaml.safe_load(file.read_text(encoding="utf-8")) or []
    return [dict(p) for p in data]
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_presets.py -v`
Expected: 1 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/presets backend/tests/test_presets.py
git commit -m "feat: 内置预设加载"
```

---

### Task 5: 目标模型格式化器（纯函数）

**Files:**
- Create: `backend/app/formatters/gpt.py`, `backend/app/formatters/kling.py`, `backend/app/formatters/jimeng.py`, `backend/app/formatters/__init__.py`（已有，补充导出）
- Test: `backend/tests/test_formatters.py`

**Interfaces:**
- Consumes: `ImageConfig`（Task 2）
- Produces: `format_prompt(config: ImageConfig, scene: str, target: TargetModel) -> str`（在 `formatters/__init__.py` 统一导出；scene 为空时抛 `ValueError`）

- [ ] **Step 1: 写失败测试**

`backend/tests/test_formatters.py`:

```python
import pytest

from app.formatters import format_prompt
from app.schemas.image_config import ImageConfig, TargetModel

CFG = ImageConfig(aspect_ratio="16:9", resolution="4K", style="赛博朋克",
                  color_tone="冷色霓虹", texture="写实渲染", extra="无文字元素")


def test_gpt_style_is_natural_language():
    out = format_prompt(CFG, "未来都市的雨夜街景", TargetModel.GPT)
    assert "未来都市的雨夜街景" in out
    assert "赛博朋克" in out and "冷色霓虹" in out and "写实渲染" in out
    assert "16:9" in out and "4K" in out
    assert "无文字元素" in out
    assert "风格：" not in out  # GPT 系不用结构化标签


def test_kling_style_is_structured():
    out = format_prompt(CFG, "未来都市的雨夜街景", TargetModel.KLING)
    assert "风格：赛博朋克" in out
    assert "色调：冷色霓虹" in out
    assert "质感：写实渲染" in out
    assert "画幅：16:9" in out


def test_jimeng_style_is_structured():
    out = format_prompt(CFG, "未来都市的雨夜街景", TargetModel.JIMENG)
    assert "画面：未来都市的雨夜街景" in out
    assert "质感：写实渲染" in out


def test_empty_scene_raises():
    with pytest.raises(ValueError):
        format_prompt(CFG, "", TargetModel.GPT)
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_formatters.py -v`
Expected: FAIL，`ImportError: cannot import name 'format_prompt'`。

- [ ] **Step 3: 实现**

`backend/app/formatters/gpt.py`:

```python
from app.schemas.image_config import ImageConfig


def format_gpt(config: ImageConfig, scene: str) -> str:
    parts = [scene]
    style_bits = "、".join(b for b in (config.style, config.color_tone, config.texture) if b)
    if style_bits:
        parts.append(f"整体呈现{style_bits}的视觉风格")
    parts.append(f"{config.aspect_ratio} 画幅比例，{config.resolution} 高清壁纸")
    if config.extra:
        parts.append(config.extra)
    return "，".join(parts)
```

`backend/app/formatters/kling.py`:

```python
from app.schemas.image_config import ImageConfig


def format_kling(config: ImageConfig, scene: str) -> str:
    lines = [scene]
    for label, value in (("风格", config.style), ("色调", config.color_tone),
                         ("质感", config.texture)):
        if value:
            lines.append(f"{label}：{value}")
    lines.append(f"画幅：{config.aspect_ratio}，分辨率：{config.resolution}")
    if config.extra:
        lines.append(config.extra)
    return "；".join(lines)
```

`backend/app/formatters/jimeng.py`:

```python
from app.schemas.image_config import ImageConfig


def format_jimeng(config: ImageConfig, scene: str) -> str:
    lines = [f"画面：{scene}"]
    for label, value in (("风格", config.style), ("色调", config.color_tone),
                         ("质感", config.texture)):
        if value:
            lines.append(f"{label}：{value}")
    lines.append(f"画幅比例 {config.aspect_ratio}，{config.resolution} 清晰度")
    if config.extra:
        lines.append(f"补充：{config.extra}")
    return "，".join(lines)
```

`backend/app/formatters/__init__.py`:

```python
from app.schemas.image_config import ImageConfig, TargetModel
from app.formatters.gpt import format_gpt
from app.formatters.jimeng import format_jimeng
from app.formatters.kling import format_kling

_FORMATTERS = {TargetModel.GPT: format_gpt, TargetModel.KLING: format_kling,
               TargetModel.JIMENG: format_jimeng}


def format_prompt(config: ImageConfig, scene: str, target: TargetModel) -> str:
    if not scene or not scene.strip():
        raise ValueError("scene 不能为空")
    return _FORMATTERS[target](config, scene.strip())
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_formatters.py -v`
Expected: 4 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/formatters backend/tests/test_formatters.py
git commit -m "feat: 三目标模型提示词格式化器"
```

---

### Task 6: LLM 注册表 + 可用性检查

**Files:**
- Create: `backend/app/llm/registry.py`
- Test: `backend/tests/test_llm_registry.py`

**Interfaces:**
- Consumes: `get_settings()`（Task 1）
- Produces: `ModelInfo(BaseModel)`：`name: str`、`provider: Literal["openai","deepseek","dashscope"]`、`vision: bool`；`MODEL_REGISTRY: dict[str, ModelInfo]`；`pick_model(needs_vision: bool, preferred: str | None = None) -> str`（无匹配抛 `NoSuitableModel`）；`model_available(info: ModelInfo) -> bool`（按 provider 检查环境变量 API key）；`get_llm(name: str) -> BaseChatModel`；`GET /api/models` 路由返回 `[{name, provider, vision, available}]`

- [ ] **Step 1: 写失败测试**

`backend/tests/test_llm_registry.py`:

```python
import pytest

from app.llm.registry import MODEL_REGISTRY, NoSuitableModel, model_available, pick_model


def test_registry_has_vision_and_non_vision():
    assert any(m.vision for m in MODEL_REGISTRY.values())
    assert any(not m.vision for m in MODEL_REGISTRY.values())


def test_pick_model_vision():
    name = pick_model(needs_vision=True)
    assert MODEL_REGISTRY[name].vision is True


def test_pick_model_preferred():
    assert pick_model(needs_vision=False, preferred="deepseek-chat") == "deepseek-chat"


def test_pick_model_preferred_vision_mismatch_falls_back():
    name = pick_model(needs_vision=True, preferred="deepseek-chat")
    assert MODEL_REGISTRY[name].vision is True  # deepseek-chat 无 vision，自动回退


def test_model_available_checks_env(monkeypatch):
    info = MODEL_REGISTRY["gpt-4o"]
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    assert model_available(info) is False
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    assert model_available(info) is True


def test_no_suitable_model():
    with pytest.raises(NoSuitableModel):
        # 构造一个空注册表场景：直接调内部逻辑
        from app.llm.registry import _pick_from
        _pick_from({}, needs_vision=True, preferred=None)
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_llm_registry.py -v`
Expected: FAIL，`No module named 'app.llm.registry'`。

- [ ] **Step 3: 实现**

`backend/app/llm/registry.py`:

```python
import os
from typing import Literal

from pydantic import BaseModel

from app.schemas.image_config import TargetModel

PROVIDER_ENV = {"openai": "OPENAI_API_KEY", "deepseek": "DEEPSEEK_API_KEY",
                "dashscope": "DASHSCOPE_API_KEY"}

VISION_SUFFIX = "-vision"


class ModelInfo(BaseModel):
    name: str
    provider: Literal["openai", "deepseek", "dashscope"]
    vision: bool


MODEL_REGISTRY: dict[str, ModelInfo] = {
    "gpt-4o": ModelInfo(name="gpt-4o", provider="openai", vision=True),
    "gpt-4o-mini": ModelInfo(name="gpt-4o-mini", provider="openai", vision=True),
    "deepseek-chat": ModelInfo(name="deepseek-chat", provider="deepseek", vision=False),
    "qwen-plus": ModelInfo(name="qwen-plus", provider="dashscope", vision=False),
    "qwen-vl-plus": ModelInfo(name="qwen-vl-plus", provider="dashscope", vision=True),
}

# 目标模型 → 驱动 LLM 的默认偏好（生成中文提示词优先国内模型）
TARGET_DEFAULTS: dict[TargetModel, str] = {
    TargetModel.GPT: "gpt-4o",
    TargetModel.KLING: "deepseek-chat",
    TargetModel.JIMENG: "qwen-plus",
}


class NoSuitableModel(Exception):
    pass


def _pick_from(registry: dict[str, ModelInfo], needs_vision: bool,
               preferred: str | None = None) -> str:
    if preferred and preferred in registry:
        info = registry[preferred]
        if not needs_vision or info.vision:
            return preferred
    for name, info in registry.items():
        if needs_vision and not info.vision:
            continue
        return name
    raise NoSuitableModel("注册表中没有满足 vision 需求的模型")


def pick_model(needs_vision: bool, preferred: str | None = None) -> str:
    return _pick_from(MODEL_REGISTRY, needs_vision, preferred)


def model_available(info: ModelInfo) -> bool:
    return bool(os.environ.get(PROVIDER_ENV[info.provider]))


def get_llm(name: str):
    info = MODEL_REGISTRY.get(name)
    if info is None:
        raise KeyError(f"未注册的模型: {name}")
    if info.provider == "openai":
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model=name, temperature=0.7)
    if info.provider == "deepseek":
        from langchain_deepseek import ChatDeepSeek
        return ChatDeepSeek(model=name, temperature=0.7)
    from langchain_community.chat_models.tongyi import ChatTongyi
    return ChatTongyi(model=name, temperature=0.7)
```

`backend/app/api/models.py`:

```python
from fastapi import APIRouter

from app.llm.registry import MODEL_REGISTRY, model_available

router = APIRouter(prefix="/api")


@router.get("/models")
def list_models():
    return [{"name": m.name, "provider": m.provider, "vision": m.vision,
             "available": model_available(m)} for m in MODEL_REGISTRY.values()]
```

`backend/app/main.py` 追加：

```python
from app.api.models import router as models_router
app.include_router(models_router)
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_llm_registry.py -v`
Expected: 6 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/llm backend/app/api/models.py backend/tests/test_llm_registry.py backend/app/main.py
git commit -m "feat: LLM 注册表与 vision 能力路由"
```

---

### Task 7: config_parse 三来源合并（纯逻辑）

**Files:**
- Create: `backend/app/graph/merge.py`
- Test: `backend/tests/test_merge.py`

**Interfaces:**
- Consumes: `ImageConfig`（Task 2）
- Produces: `merge_config(preset: ImageConfig | None, form: ImageConfig | None, dialogue: ImageConfig | None) -> ImageConfig`——优先级 对话 > 表单 > 预设；标量字段后来源非空则覆盖；`extra` 非空时**拼接**（`"；"` 连接）而非覆盖

- [ ] **Step 1: 写失败测试**

`backend/tests/test_merge.py`:

```python
from app.graph.merge import merge_config
from app.schemas.image_config import ImageConfig


def test_dialogue_overrides_form_overrides_preset():
    preset = ImageConfig(style="赛博朋克", color_tone="冷色", resolution="4K")
    form = ImageConfig(style="极简", resolution="1080p")
    dialogue = ImageConfig(color_tone="暖色")
    merged = merge_config(preset, form, dialogue)
    assert merged.style == "极简"       # 表单覆盖预设
    assert merged.resolution == "1080p"  # 表单覆盖预设
    assert merged.color_tone == "暖色"   # 对话覆盖一切


def test_empty_fields_do_not_override():
    preset = ImageConfig(style="赛博朋克")
    dialogue = ImageConfig()
    merged = merge_config(None, preset, dialogue)
    assert merged.style == "赛博朋克"


def test_extra_concatenates():
    a = ImageConfig(extra="氛围感")
    b = ImageConfig(extra="无文字")
    merged = merge_config(None, a, b)
    assert merged.extra == "氛围感；无文字"


def test_none_sources():
    merged = merge_config(None, None, None)
    assert merged == ImageConfig()
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_merge.py -v`
Expected: FAIL，`No module named 'app.graph.merge'`。

- [ ] **Step 3: 实现**

`backend/app/graph/merge.py`:

```python
from app.schemas.image_config import ImageConfig

_FIELDS = ("aspect_ratio", "resolution", "style", "color_tone", "texture")


def merge_config(preset: ImageConfig | None, form: ImageConfig | None,
                 dialogue: ImageConfig | None) -> ImageConfig:
    merged = preset.model_copy() if preset else ImageConfig()
    for source in (form, dialogue):
        if source is None:
            continue
        for f in _FIELDS:
            v = getattr(source, f)
            if v:
                setattr(merged, f, v)
        if source.extra:
            merged.extra = f"{merged.extra}；{source.extra}" if merged.extra else source.extra
    return merged
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_merge.py -v`
Expected: 4 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/graph/merge.py backend/tests/test_merge.py
git commit -m "feat: 三来源参数合并逻辑"
```

---

### Task 8: LangGraph 工作流（节点 + 图组装）

**Files:**
- Create: `backend/app/graph/state.py`, `backend/app/graph/nodes.py`, `backend/app/graph/builder.py`
- Test: `backend/tests/test_graph.py`

**Interfaces:**
- Consumes: `merge_config`（Task 7）、`format_prompt`（Task 5）、`pick_model/get_llm`（Task 6）、`ImageConfig/TargetModel`（Task 2）
- Produces:
  - `ChatState(TypedDict)`：`image_config: dict`、`preset_config: dict | None`、`dialogue: str`、`image_description: str`、`target_model: str`、`llm_name: str`、`scene: str`、`prompt: str`、`issues: list[str]`
  - `PromptDraft(BaseModel)`：`scene_description: str`
  - `parse_config(state) -> dict`、`draft_node(state) -> dict`、`critique_node(state) -> dict`、`refine_node(state) -> dict`、`should_refine(state) -> str`（返回 `"refine"` 或 `"done"`，只修一轮）
  - `build_graph(llm=None) -> CompiledGraph`（llm 参数供测试注入 fake）

- [ ] **Step 1: 写失败测试**

`backend/tests/test_graph.py`:

```python
from langchain_core.language_models import FakeListChatModel

from app.graph.builder import build_graph
from app.schemas.image_config import ImageConfig, TargetModel


class FakeStructuredLLM(FakeListChatModel):
    """FakeListChatModel + with_structured_output 支持。"""
    def with_structured_output(self, schema, **kwargs):
        class FakeStructured:
            def __init__(self, parent):
                self.parent = parent
                self._i = 0
            def invoke(self, messages):
                from app.graph.nodes import PromptDraft
                return PromptDraft(scene_description="未来都市雨夜霓虹街景")
        return FakeStructured(self)


def test_graph_happy_path():
    llm = FakeStructuredLLM(responses=["unused"])
    graph = build_graph(llm=llm)
    result = graph.invoke({
        "image_config": ImageConfig(style="赛博朋克", color_tone="冷色").model_dump(),
        "preset_config": None,
        "dialogue": "",
        "image_description": "",
        "target_model": TargetModel.KLING.value,
        "llm_name": "",
        "scene": "",
        "prompt": "",
        "issues": [],
    })
    assert result["prompt"]
    assert "风格：赛博朋克" in result["prompt"]  # kling 格式
    assert result["issues"] == []


def test_critique_flags_missing_style():
    from app.graph.nodes import critique_node
    state = {"image_config": ImageConfig().model_dump(), "scene": "x", "prompt": "只有场景",
             "target_model": "gpt", "issues": []}
    out = critique_node(state)
    assert len(out["issues"]) > 0
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_graph.py -v`
Expected: FAIL，`No module named 'app.graph.builder'`。

- [ ] **Step 3: 实现**

`backend/app/graph/state.py`:

```python
from typing import TypedDict


class ChatState(TypedDict):
    image_config: dict
    preset_config: dict | None
    dialogue: str
    image_description: str
    target_model: str
    llm_name: str
    scene: str
    prompt: str
    issues: list[str]
    refined: bool  # 只修一轮门控
```

`backend/app/graph/nodes.py`:

```python
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel

from app.formatters import format_prompt
from app.graph.merge import merge_config
from app.schemas.image_config import ImageConfig, TargetModel


class PromptDraft(BaseModel):
    scene_description: str


SYSTEM_DRAFT = (
    "你是壁纸提示词撰写专家。根据参数配置、用户对话与参考图描述，"
    "撰写一段富有画面感的场景描述（scene_description），150字以内，"
    "不包含风格/色调/质感等参数复述（参数会另行拼接），不包含任何文字内容。"
)


def _as_config(d: dict) -> ImageConfig:
    return ImageConfig(**(d or {}))


def parse_config(state: ChatState) -> dict:
    preset = ImageConfig(**(state.get("preset_config") or {})) if state.get("preset_config") else None
    # 对话源：aspect_ratio/resolution 用 "" 表示"未设置"，
    # 避免架构默认值(16:9/1080p)假借"对话指令"覆盖表单
    dialogue_src = ImageConfig(aspect_ratio="", resolution="",
                               extra=state.get("dialogue", ""))
    merged = merge_config(preset, _as_config(state.get("image_config")), dialogue_src)
    desc = state.get("image_description") or ""
    if desc:
        merged.extra = f"{merged.extra}；参考图：{desc}" if merged.extra else f"参考图：{desc}"
    return {"image_config": merged.model_dump()}


def draft_node(state: ChatState, llm) -> dict:
    draft_chain = llm.with_structured_output(PromptDraft)
    user_content = (
        f"参数：{state['image_config']}\n"
        f"用户对话：{state.get('dialogue') or '（无）'}\n"
        f"参考图描述：{state.get('image_description') or '（无）'}"
    )
    result = draft_chain.invoke([SystemMessage(content=SYSTEM_DRAFT),
                                 HumanMessage(content=user_content)])
    config = _as_config(state["image_config"])
    if not result.scene_description.strip():
        # 空场景交给 critique→refine 重试，不在此处抛错（format_prompt 会拒绝空场景）
        return {"scene": result.scene_description, "prompt": ""}
    prompt = format_prompt(config, result.scene_description,
                           TargetModel(state["target_model"]))
    return {"scene": result.scene_description, "prompt": prompt}


def critique_node(state: ChatState) -> dict:
    # 风格/色调/质感是可选字段：用户不设置是合法选择，参数完整性归前端表单管。
    # 图内只检查真正的缺陷：场景为空。
    scene, issues = state.get("scene", ""), []
    if not scene.strip():
        issues.append("场景描述为空")
    return {"issues": issues}


def refine_node(state: ChatState, llm) -> dict:
    # 只修一轮：场景为空时重试一次生成（同时置位 refined 门控）
    if not state.get("scene", "").strip():
        out = draft_node(state, llm)
        return {**out, "refined": True}
    return {"refined": True}


def should_refine(state: ChatState) -> str:
    return "refine" if state.get("issues") and not state.get("refined") else "done"
```

`backend/app/graph/builder.py`:

```python
from functools import partial

from langgraph.graph import END, StateGraph

from app.graph import nodes
from app.graph.state import ChatState


def build_graph(llm=None):
    if llm is None:
        from app.llm.registry import get_llm, pick_model
        llm = get_llm(pick_model(needs_vision=False))

    g = StateGraph(ChatState)
    g.add_node("parse_config", nodes.parse_config)
    g.add_node("draft", partial(nodes.draft_node, llm=llm))
    g.add_node("critique", nodes.critique_node)
    g.add_node("refine", partial(nodes.refine_node, llm=llm))
    g.set_entry_point("parse_config")
    g.add_edge("parse_config", "draft")
    g.add_edge("draft", "critique")
    g.add_conditional_edges("critique", nodes.should_refine,
                            {"refine": "refine", "done": END})
    g.add_edge("refine", "critique")
    return g.compile()
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_graph.py tests/test_merge.py -v`
Expected: 全部 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/graph backend/tests/test_graph.py
git commit -m "feat: LangGraph 提示词生成工作流"
```

---

### Task 9: 预设/历史/模板 API 路由

**Files:**
- Create: `backend/app/api/library.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_api_library.py`

**Interfaces:**
- Consumes: `SqliteTemplateRepo/SqliteHistoryRepo/get_session`（Task 3）、`load_builtin_presets`（Task 4）
- Produces:
  - `GET /api/presets` → 内置预设列表
  - `GET /api/templates`、`POST /api/templates`（body: TemplateRecord 字段）、`DELETE /api/templates/{id}`
  - `GET /api/history?limit=100`、`DELETE /api/history/{id}`

- [ ] **Step 1: 写失败测试**

`backend/tests/test_api_library.py`:

```python
from fastapi.testclient import TestClient

from app.main import app


def test_list_builtin_presets():
    client = TestClient(app)
    resp = client.get("/api/presets")
    assert resp.status_code == 200
    assert len(resp.json()) >= 3


def test_template_roundtrip(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH_OVERRIDE", str(tmp_path / "t.db"))
    from app.storage import db as db_mod
    monkeypatch.setattr(db_mod, "_engine", None)
    monkeypatch.setattr(db_mod, "get_engine", lambda: __import__("sqlmodel").create_engine(f"sqlite:///{tmp_path}/t.db"))
    client = TestClient(app)
    resp = client.post("/api/templates", json={
        "name": "测试模板", "aspect_ratio": "16:9", "resolution": "4K",
        "style": "赛博朋克", "color_tone": "冷色", "texture": "写实",
        "extra": "", "target_model": "kling", "remark": ""})
    assert resp.status_code == 200
    tid = resp.json()["id"]
    assert client.get("/api/templates").json()[0]["name"] == "测试模板"
    assert client.delete(f"/api/templates/{tid}").status_code == 200
    assert client.get("/api/templates").json() == []
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_api_library.py -v`
Expected: FAIL，404 / AssertionError。

- [ ] **Step 3: 实现**

`backend/app/api/library.py`:

```python
from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session

from app.presets.loader import load_builtin_presets
from app.storage.db import get_session
from app.storage.models import HistoryRecord, TemplateRecord
from app.storage.sqlite import SqliteHistoryRepo, SqliteTemplateRepo

router = APIRouter(prefix="/api")


@router.get("/presets")
def presets():
    return load_builtin_presets()


@router.get("/templates")
def list_templates(session: Session = Depends(get_session)):
    return SqliteTemplateRepo(session).list_all()


@router.post("/templates")
def save_template(rec: TemplateRecord, session: Session = Depends(get_session)):
    return SqliteTemplateRepo(session).save(rec)


@router.delete("/templates/{rec_id}")
def delete_template(rec_id: int, session: Session = Depends(get_session)):
    if not SqliteTemplateRepo(session).delete(rec_id):
        raise HTTPException(404, "模板不存在")
    return {"ok": True}


@router.get("/history")
def list_history(limit: int = 100, session: Session = Depends(get_session)):
    return SqliteHistoryRepo(session).list_all(limit)


@router.delete("/history/{rec_id}")
def delete_history(rec_id: int, session: Session = Depends(get_session)):
    if not SqliteHistoryRepo(session).delete(rec_id):
        raise HTTPException(404, "记录不存在")
    return {"ok": True}
```

`backend/app/main.py` 追加：

```python
from app.api.library import router as library_router
app.include_router(library_router)
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_api_library.py -v`
Expected: 2 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/api/library.py backend/app/main.py backend/tests/test_api_library.py
git commit -m "feat: 预设/模板/历史 API"
```

---

### Task 10: 图片上传 + 即时分析 + 清理

**Files:**
- Create: `backend/app/services/__init__.py`, `backend/app/services/cleanup.py`, `backend/app/services/image_analysis.py`, `backend/app/api/uploads.py`
- Modify: `backend/app/main.py`（启动时清扫）
- Test: `backend/tests/test_uploads.py`, `backend/tests/test_cleanup.py`

**Interfaces:**
- Consumes: `Settings`（Task 1）、`get_llm/pick_model/MODEL_REGISTRY`（Task 6）
- Produces:
  - `cleanup_uploads(directory: Path, ttl_days: int, max_bytes: int, now: float | None = None) -> int`（返回删除文件数）
  - `analyze_image(image_path: Path, llm) -> ImageAnalysis`；`ImageAnalysis(BaseModel)`：`description: str`、`suggested_config: ImageConfig`
  - `POST /api/uploads`（multipart `file` + form 字段 `purpose: "analyze"|"reference"`）→ `{"image_id": str, "url": str, "analysis": {...}}`；校验失败返回 422 `{"detail": "..."}`

- [ ] **Step 1: 写失败测试（清理逻辑）**

`backend/tests/test_cleanup.py`:

```python
import os
import time

from app.services.cleanup import cleanup_uploads


def make_file(path, age_seconds, size=100):
    path.write_bytes(b"x" * size)
    old = time.time() - age_seconds
    os.utime(path, (old, old))


def test_ttl_cleanup(tmp_path):
    make_file(tmp_path / "old.webp", age_seconds=8 * 24 * 3600)
    make_file(tmp_path / "new.webp", age_seconds=3600)
    deleted = cleanup_uploads(tmp_path, ttl_days=7, max_bytes=3 * 1024**3)
    assert deleted == 1
    assert (tmp_path / "new.webp").exists()
    assert not (tmp_path / "old.webp").exists()


def test_size_cap_deletes_oldest(tmp_path):
    # 上限 300 字节，放 3 个各 100 字节、修改时间递增的文件
    for i, name in enumerate(["a.webp", "b.webp", "c.webp"]):
        make_file(tmp_path / name, age_seconds=(3 - i) * 1000)
    deleted = cleanup_uploads(tmp_path, ttl_days=7, max_bytes=300)
    assert deleted >= 1
    assert not (tmp_path / "a.webp").exists()  # 最旧的先删
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_cleanup.py -v`
Expected: FAIL，`No module named 'app.services'`。

- [ ] **Step 3: 实现清理**

`backend/app/services/cleanup.py`:

```python
import time
from pathlib import Path

TTL_SECONDS_PER_DAY = 24 * 3600


def cleanup_uploads(directory: Path, ttl_days: int, max_bytes: int,
                    now: float | None = None) -> int:
    if not directory.exists():
        return 0
    now = now or time.time()
    files = sorted(directory.iterdir(), key=lambda p: p.stat().st_mtime)
    deleted = 0
    ttl = ttl_days * TTL_SECONDS_PER_DAY
    for f in list(files):
        if now - f.stat().st_mtime > ttl:
            f.unlink()
            files.remove(f)
            deleted += 1
    total = sum(f.stat().st_size for f in files)
    for f in list(files):  # mtime 升序 = 最旧优先
        if total <= max_bytes:
            break
        total -= f.stat().st_size
        f.unlink()
        files.remove(f)
        deleted += 1
    return deleted
```

- [ ] **Step 4: 运行清理测试确认通过**

Run: `cd backend && uv run pytest tests/test_cleanup.py -v`
Expected: 2 passed。

- [ ] **Step 5: 写失败测试（上传接口）**

`backend/tests/test_uploads.py`:

```python
import io

from fastapi.testclient import TestClient
from PIL import Image

from app.main import app


def make_png(size=(100, 100)):
    buf = io.BytesIO()
    Image.new("RGB", size, "blue").save(buf, format="PNG")
    return buf.getvalue()


def test_upload_rejects_bad_type(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOADS_DIR_OVERRIDE", str(tmp_path))
    from app.config import get_settings
    monkeypatch.setattr("app.api.uploads._settings", None)  # 强制重读
    client = TestClient(app)
    resp = client.post("/api/uploads",
                       files={"file": ("x.txt", b"notanimage", "text/plain")},
                       data={"purpose": "analyze"})
    assert resp.status_code == 422


def test_upload_ok(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOADS_DIR_OVERRIDE", str(tmp_path))
    monkeypatch.setattr("app.api.uploads._settings", None)
    monkeypatch.setattr("app.api.uploads.analyze_image",
                        lambda path, llm: {"description": "夜景", "suggested_config": {}})
    client = TestClient(app)
    resp = client.post("/api/uploads",
                       files={"file": ("x.png", make_png(), "image/png")},
                       data={"purpose": "analyze"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["analysis"]["description"] == "夜景"
    assert (tmp_path / f"{body['image_id']}.webp").exists()
```

- [ ] **Step 6: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_uploads.py -v`
Expected: FAIL，404。

- [ ] **Step 7: 实现分析与上传接口**

`backend/app/services/image_analysis.py`:

```python
import base64

from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel

from app.schemas.image_config import ImageConfig

ANALYSIS_SYSTEM = (
    "你是壁纸参数分析师。分析用户上传的图片，输出 description（60字以内的画面描述）"
    "与 suggested_config（推断的壁纸参数，无法推断的字段留空字符串）。"
)


class ImageAnalysis(BaseModel):
    description: str
    suggested_config: ImageConfig


def analyze_image(image_path, llm) -> ImageAnalysis:
    b64 = base64.b64encode(image_path.read_bytes()).decode()
    result = llm.with_structured_output(ImageAnalysis).invoke([
        SystemMessage(content=ANALYSIS_SYSTEM),
        HumanMessage(content=[{"type": "image_url", "image_url": {"url": f"data:image/webp;base64,{b64}"}}],
                     ),
    ])
    return result
```

`backend/app/api/uploads.py`:

```python
import uuid
from io import BytesIO

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image

from app.config import get_settings
from app.services.image_analysis import ImageAnalysis, analyze_image

router = APIRouter(prefix="/api")

MAX_UPLOAD = 10 * 1024 * 1024
ALLOWED = {"image/png", "image/jpeg", "image/webp"}
MAX_SIDE = 1568
_settings = None  # 测试可重置


def _cfg():
    global _settings
    if _settings is None:
        _settings = get_settings()
    return _settings


def _compress_to_webp(data: bytes, out_path):
    img = Image.open(BytesIO(data))
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    img.save(out_path, "WEBP", quality=85)


@router.post("/uploads")
async def upload_image(file: UploadFile = File(...), purpose: str = Form("analyze")):
    if file.content_type not in ALLOWED:
        raise HTTPException(422, f"仅支持 {sorted(ALLOWED)}，收到 {file.content_type}")
    data = await file.read()
    if len(data) > MAX_UPLOAD:
        raise HTTPException(422, "文件超过 10MB 限制")
    cfg = _cfg()
    cfg.uploads_dir.mkdir(parents=True, exist_ok=True)
    image_id = uuid.uuid4().hex
    out_path = cfg.uploads_dir / f"{image_id}.webp"
    _compress_to_webp(data, out_path)

    if purpose == "analyze":
        from app.llm.registry import get_llm, pick_model
        llm = get_llm(pick_model(needs_vision=True))
        result = analyze_image(out_path, llm)
        analysis = result.model_dump()
    else:
        analysis = None

    return {"image_id": image_id, "url": f"/api/uploads/{image_id}", "analysis": analysis}


@router.get("/uploads/{image_id}")
def get_image(image_id: str):
    path = _cfg().uploads_dir / f"{image_id}.webp"
    if not path.exists():
        raise HTTPException(404, "图片不存在或已清理")
    return FileResponse(path, media_type="image/webp")
```

`backend/app/main.py` 追加：

```python
from app.api.uploads import router as uploads_router
from app.services.cleanup import cleanup_uploads

app.include_router(uploads_router)

@app.on_event("startup")
def startup_cleanup():
    s = get_settings()
    s.uploads_dir.mkdir(parents=True, exist_ok=True)
    cleanup_uploads(s.uploads_dir, s.uploads_ttl_days, s.uploads_max_bytes)
```

注意：`app/api/uploads.py` 测试里的 `_settings` 重置——`monkeypatch.setattr("app.api.uploads._settings", None)` 已对应此全局变量；上传成功后追加一次 `cleanup_uploads(cfg.uploads_dir, cfg.uploads_ttl_days, cfg.uploads_max_bytes)` 调用（3GB 上限检查点）。

- [ ] **Step 8: 运行确认通过**

Run: `cd backend && uv run pytest tests/test_uploads.py tests/test_cleanup.py -v`
Expected: 4 passed。

- [ ] **Step 9: Commit**

```bash
git add backend/app/services backend/app/api/uploads.py backend/app/main.py backend/tests/test_uploads.py backend/tests/test_cleanup.py
git commit -m "feat: 图片上传、即时分析与 3GB/TTL 清理"
```

---

### Task 11: /api/chat SSE 端点

**Files:**
- Create: `backend/app/api/chat.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_api_chat.py`

**Interfaces:**
- Consumes: `build_graph`（Task 8）、`pick_model`（Task 6）、`SqliteHistoryRepo`（Task 3）、`load_builtin_presets`（Task 4，预设按名字匹配）
- Produces:
  - `ChatRequest(BaseModel)`：`image_config: ImageConfig`、`dialogue: str = ""`、`image_description: str = ""`、`target_model: TargetModel = GPT`、`preset_name: str | None = None`、`llm_name: str | None = None`
  - `POST /api/chat` → `text/event-stream`，事件：
    - `event: stage` / `data: {"stage": "parsing"|"drafting"}`（无 done 事件，final 即完成）
    - `event: final` / `data: {"prompt": ..., "image_config": {...}, "llm_used": ..., "issues": [...]}`
    - `event: error` / `data: {"code": "llm_error", "message": ..., "retryable": true}`（无 key / 模型不可用一律拦截，不静默回退其他模型）
  - final 成功后写入 HistoryRepo

- [ ] **Step 1: 写失败测试**

`backend/tests/test_api_chat.py`:

```python
import json

from fastapi.testclient import TestClient

from app.main import app


def parse_sse(text):
    events = []
    for block in text.strip().split("\n\n"):
        lines = block.strip().splitlines()
        event = next(l[7:] for l in lines if l.startswith("event: "))
        data = json.loads(next(l[6:] for l in lines if l.startswith("data: ")))
        events.append((event, data))
    return events


def test_chat_stream(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH_OVERRIDE", "1")
    from app.storage import db as db_mod
    import sqlmodel
    monkeypatch.setattr(db_mod, "_engine", None)
    monkeypatch.setattr(db_mod, "get_engine",
                        lambda: sqlmodel.create_engine(f"sqlite:///{tmp_path}/c.db"))

    class FakeStructured:
        def with_structured_output(self, schema, **kw):
            from app.graph.nodes import PromptDraft

            class C:
                def invoke(self, messages):
                    return PromptDraft(scene_description="测试场景描述")
            return C()

    from app.api import chat as chat_mod
    fake_graph = None
    import app.graph.builder as builder_mod

    def fake_build(llm=None):
        from langgraph.graph import END, StateGraph
        from app.graph.state import ChatState

        g = StateGraph(ChatState)
        g.add_node("parse_config", lambda s: {"prompt": "测试提示词", "issues": [],
                                              "image_config": s["image_config"]})
        g.set_entry_point("parse_config")
        g.add_edge("parse_config", END)
        return g.compile()

    monkeypatch.setattr(chat_mod, "build_graph", fake_build)
    client = TestClient(app)
    resp = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "16:9", "resolution": "4K"},
        "dialogue": "", "target_model": "gpt"})
    assert resp.status_code == 200
    events = parse_sse(resp.text)
    kinds = [e[0] for e in events]
    assert "final" in kinds
    final = next(d for k, d in events if k == "final")
    assert final["prompt"] == "测试提示词"
    assert final["llm_used"]  # 记录了使用的模型名


def test_chat_error_event(monkeypatch):
    from app.api import chat as chat_mod

    def boom(**kw):
        raise RuntimeError("api down")

    monkeypatch.setattr(chat_mod, "build_graph", boom)
    client = TestClient(app)
    resp = client.post("/api/chat", json={
        "image_config": {"aspect_ratio": "16:9"}, "dialogue": "", "target_model": "gpt"})
    events = parse_sse(resp.text)
    err = next(d for k, d in events if k == "error")
    assert err["code"] == "llm_error"
    assert err["retryable"] is True
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && uv run pytest tests/test_api_chat.py -v`
Expected: FAIL，404。

- [ ] **Step 3: 实现**

`backend/app/api/chat.py`:

```python
import json

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlmodel import Session

from app.graph.builder import build_graph
from app.llm.registry import pick_model, get_llm, model_available, MODEL_REGISTRY
from app.schemas.image_config import ImageConfig, TargetModel
from app.storage.db import get_session
from app.storage.models import HistoryRecord
from app.storage.sqlite import SqliteHistoryRepo

router = APIRouter(prefix="/api")


class ChatRequest(BaseModel):
    image_config: ImageConfig
    dialogue: str = ""
    image_description: str = ""
    target_model: TargetModel = TargetModel.GPT
    preset_name: str | None = None
    llm_name: str | None = None


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _resolve_preset(name: str | None) -> dict | None:
    if not name:
        return None
    from app.presets.loader import load_builtin_presets
    from app.storage.db import get_engine
    from sqlmodel import Session
    # 用户模板优先，其次内置预设
    with Session(get_engine()) as s:
        for t in SqliteTemplateRepo(s).list_all():
            if t.name == name:
                return t.model_dump(exclude={"id"})
    for p in load_builtin_presets():
        if p["name"] == name:
            return p
    return None


@router.post("/chat")
async def chat(req: ChatRequest, session: Session = Depends(get_session)):
    async def stream():
        try:
            llm_name = req.llm_name or pick_model(needs_vision=False)
            llm = get_llm(llm_name)
            if not model_available(MODEL_REGISTRY[llm_name]):
                raise RuntimeError(f"模型 {llm_name} 缺少 API key，请先在 .env 配置")
            yield _sse("stage", {"stage": "parsing"})
            graph = build_graph(llm=llm)
            state = {
                "image_config": req.image_config.model_dump(),
                "preset_config": _resolve_preset(req.preset_name),
                "dialogue": req.dialogue,
                "image_description": req.image_description,
                "target_model": req.target_model.value,
                "llm_name": llm_name,
                "scene": "", "prompt": "", "issues": [],
            }
            yield _sse("stage", {"stage": "drafting"})
            result = await graph.ainvoke(state)
            yield _sse("final", {
                "prompt": result.get("prompt", ""),
                "image_config": result.get("image_config"),
                "llm_used": llm_name,
                "issues": result.get("issues", []),
            })
            SqliteHistoryRepo(session).add(HistoryRecord(
                prompt=result.get("prompt", ""),
                image_config_json=req.image_config.model_dump_json(),
                target_model=req.target_model.value,
                llm_used=llm_name,
            ))
        except Exception as e:  # noqa: BLE001 统一错误事件协议
            yield _sse("error", {"code": "llm_error", "message": str(e), "retryable": True})

    return StreamingResponse(stream(), media_type="text/event-stream")
```

`backend/app/main.py` 追加：

```python
from app.api.chat import router as chat_router
app.include_router(chat_router)
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && uv run pytest tests/ -v`
Expected: 全部 passed（回归所有已实现测试）。

- [ ] **Step 5: Commit**

```bash
git add backend/app/api/chat.py backend/app/main.py backend/tests/test_api_chat.py
git commit -m "feat: /api/chat SSE 端点与历史落库"
```

---

### Task 12: 前端脚手架（React 18 + Vite + AntD + Zustand + Tailwind）

**Files:**
- Create: `frontend/`（Vite 脚手架）、`frontend/src/App.tsx`、`frontend/src/api/client.ts`、`frontend/vite.config.ts`（代理配置）

**Interfaces:**
- Produces: `api/client.ts` 中 `API_BASE = "/api"`（Vite dev proxy → `http://localhost:8000`）；App 渲染三栏布局骨架（左：ParamPanel 占位；右：ChatPanel 占位；顶：AntD Layout.Header 标题）

- [ ] **Step 1: 脚手架与依赖**

```bash
cd F:/work/ai/wallpaper-promp
npm create vite@latest frontend -- --template react-ts
cd frontend
npm install
npm install antd zustand @ant-design/icons
npm install -D tailwindcss postcss autoprefixer
```

- [ ] **Step 2: Tailwind 与代理配置**

`frontend/vite.config.ts`:

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:8000' } },
})
```

`tailwind.config.js` + `postcss.config.js` 按官方 v3 初始化（`npx tailwindcss init -p`），`frontend/src/index.css` 头部加 `@tailwind base; @tailwind components; @tailwind utilities;`。

- [ ] **Step 3: App 布局骨架**

`frontend/src/App.tsx`:

```tsx
import { Layout } from 'antd'

export default function App() {
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Header style={{ color: '#fff' }}>壁纸提示词智能体</Layout.Header>
      <Layout.Content style={{ display: 'flex', gap: 16, padding: 16 }}>
        <div id="param-panel" style={{ width: 380 }}>参数面板（Task 13）</div>
        <div id="chat-panel" style={{ flex: 1 }}>对话区（Task 15）</div>
      </Layout.Content>
    </Layout>
  )
}
```

`frontend/src/api/client.ts`:

```ts
export const API_BASE = '/api'

export async function getJSON<T>(path: string): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`)
  if (!resp.ok) throw new Error(`${resp.status}`)
  return resp.json()
}

export async function sendJSON<T>(path: string, method: string, body: unknown): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!resp.ok) throw new Error(`${resp.status}`)
  return resp.json()
}
```

- [ ] **Step 4: 验证构建**

Run: `cd frontend && npm run build`
Expected: 构建成功无 TS 错误。

- [ ] **Step 5: Commit**

```bash
git add frontend
git commit -m "feat: React 18 前端脚手架"
```

---

### Task 13: 参数面板 + Zustand 配置 Store

**Files:**
- Create: `frontend/src/stores/configStore.ts`, `frontend/src/components/ParamPanel.tsx`
- Modify: `frontend/src/App.tsx`（挂载 ParamPanel）

**Interfaces:**
- Consumes: `ImageConfig` 后端 schema（前端镜像类型）、`/api/models`、`/api/presets`
- Produces: `useConfigStore`：`{ config: ImageConfig; setField(k, v); applySuggestion(partial: Partial<ImageConfig>); targetModel: string; setTargetModel; llmName: string; setLLMName }`；类型 `ImageConfig { aspect_ratio; resolution; style; color_tone; texture; extra }`

- [ ] **Step 1: Store**

`frontend/src/stores/configStore.ts`:

```ts
import { create } from 'zustand'

export interface ImageConfig {
  aspect_ratio: string
  resolution: string
  style: string
  color_tone: string
  texture: string
  extra: string
}

export const DEFAULT_CONFIG: ImageConfig = {
  aspect_ratio: '16:9',
  resolution: '1080p',
  style: '',
  color_tone: '',
  texture: '',
  extra: '',
}

interface ConfigState {
  config: ImageConfig
  targetModel: 'gpt' | 'kling' | 'jimeng'
  llmName: string
  setField: (k: keyof ImageConfig, v: string) => void
  setTargetModel: (v: 'gpt' | 'kling' | 'jimeng') => void
  setLLMName: (v: string) => void
  applySuggestion: (partial: Partial<ImageConfig>) => void
  reset: () => void
}

export const useConfigStore = create<ConfigState>((set) => ({
  config: DEFAULT_CONFIG,
  targetModel: 'gpt',
  llmName: '',
  setField: (k, v) => set((s) => ({ config: { ...s.config, [k]: v } })),
  setTargetModel: (v) => set({ targetModel: v }),
  setLLMName: (v) => set({ llmName: v }),
  applySuggestion: (partial) =>
    set((s) => ({ config: { ...s.config, ...partial } })),
  reset: () => set({ config: DEFAULT_CONFIG }),
}))
```

- [ ] **Step 2: ParamPanel 组件**

`frontend/src/components/ParamPanel.tsx`:

```tsx
import { Card, Col, Form, Input, Row, Select } from 'antd'
import { useConfigStore } from '../stores/configStore'

const RATIOS = ['16:9', '9:16', '1:1', '4:3', '21:9']
const RESOLUTIONS = ['1080p', '2K', '4K']
const STYLES = ['写实摄影', '赛博朋克', '吉卜力', '极简', '油画', '国风']
const TONES = ['冷色', '暖色', '黑白', '高饱和', '低饱和', '霓虹']
const TEXTURES = ['写实', '油画', '水彩', '3D渲染', '胶片颗粒', '磨砂']

export default function ParamPanel() {
  const { config, setField } = useConfigStore()
  return (
    <Card title="图片参数" style={{ width: 380 }}>
      <Form layout="vertical" size="small">
        <Row gutter={8}>
          <Col span={12}>
            <Form.Item label="画幅比例">
              <Select value={config.aspect_ratio} onChange={(v) => setField('aspect_ratio', v)}
                options={RATIOS.map((r) => ({ value: r }))} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="分辨率">
              <Select value={config.resolution} onChange={(v) => setField('resolution', v)}
                options={RESOLUTIONS.map((r) => ({ value: r }))} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item label="风格">
          <Select mode="combobox" value={config.style} onChange={(v) => setField('style', v)}
            options={STYLES.map((s) => ({ value: s }))} placeholder="选择或输入" />
        </Form.Item>
        <Form.Item label="色调">
          <Select mode="combobox" value={config.color_tone} onChange={(v) => setField('color_tone', v)}
            options={TONES.map((s) => ({ value: s }))} placeholder="选择或输入" />
        </Form.Item>
        <Form.Item label="质感">
          <Select mode="combobox" value={config.texture} onChange={(v) => setField('texture', v)}
            options={TEXTURES.map((s) => ({ value: s }))} placeholder="选择或输入" />
        </Form.Item>
        <Form.Item label="补充描述">
          <Input.TextArea rows={2} value={config.extra}
            onChange={(e) => setField('extra', e.target.value)} />
        </Form.Item>
      </Form>
    </Card>
  )
}
```

`App.tsx` 中占位 div 替换为 `<ParamPanel />`。目标模型与 LLM 选择器（Select，数据来自 `GET /api/models` 与目标模型三选项）也放入 ParamPanel 顶部。

- [ ] **Step 3: 验证**

Run: `cd frontend && npm run build`
Expected: 构建成功。`npm run dev` + `cd backend && uv run uvicorn app.main:app --port 8000` 后浏览器打开 `http://localhost:5173` 面板可见。

- [ ] **Step 4: Commit**

```bash
git add frontend/src
git commit -m "feat: 参数面板与配置 store"
```

---

### Task 14: 预设卡片与模板管理

**Files:**
- Create: `frontend/src/components/PresetCards.tsx`, `frontend/src/api/library.ts`, `frontend/src/types.ts`
- Modify: `frontend/src/App.tsx`（PresetCards 置于 ParamPanel 上方）

**Interfaces:**
- Consumes: `/api/presets`、`/api/templates`、`useConfigStore.applySuggestion`
- Produces: `types.ts` 的 `PresetDTO { name; aspect_ratio; resolution; style; color_tone; texture; extra; target_model; remark }`；`library.ts` 的 `listPresets()/listTemplates()/saveTemplate()/deleteTemplate()/deleteHistory()/listHistory()`

- [ ] **Step 1: 类型与 API 封装**

`frontend/src/types.ts`:

```ts
export interface PresetDTO {
  name: string
  aspect_ratio: string
  resolution: string
  style: string
  color_tone: string
  texture: string
  extra: string
  target_model: string
  remark: string
}

export interface HistoryDTO {
  id: number
  prompt: string
  image_config_json: string
  target_model: string
  llm_used: string
  created_at: string
}
```

`frontend/src/api/library.ts`:

```ts
import { getJSON, sendJSON } from './client'
import type { HistoryDTO, PresetDTO } from '../types'

export const listPresets = () => getJSON<PresetDTO[]>('/presets')
export const listTemplates = () => getJSON<PresetDTO[]>('/templates')
export const saveTemplate = (p: PresetDTO) => sendJSON<PresetDTO>('/templates', 'POST', p)
export const deleteTemplate = (id: number) => sendJSON(`/templates/${id}`, 'DELETE', null)
export const listHistory = () => getJSON<HistoryDTO[]>('/history')
export const deleteHistory = (id: number) => sendJSON(`/history/${id}`, 'DELETE', null)
```

- [ ] **Step 2: PresetCards 组件**

`frontend/src/components/PresetCards.tsx`:

```tsx
import { Button, Card, Popconfirm, Space, Tag, message } from 'antd'
import { useEffect, useState } from 'react'
import { listPresets, listTemplates, saveTemplate, deleteTemplate } from '../api/library'
import type { PresetDTO } from '../types'
import { useConfigStore } from '../stores/configStore'

export default function PresetCards() {
  const [presets, setPresets] = useState<PresetDTO[]>([])
  const [templates, setTemplates] = useState<PresetDTO[]>([])
  const { applySuggestion, config, targetModel, setTargetModel } = useConfigStore()

  useEffect(() => {
    listPresets().then(setPresets)
    listTemplates().then(setTemplates)
  }, [])

  const apply = (p: PresetDTO) => {
    applySuggestion({ aspect_ratio: p.aspect_ratio, resolution: p.resolution,
      style: p.style, color_tone: p.color_tone, texture: p.texture, extra: p.extra })
    setTargetModel(p.target_model as never)
    message.success(`已应用预设：${p.name}`)
  }

  const saveCurrent = async () => {
    await saveTemplate({ name: `我的模板-${Date.now()}`, ...config, target_model: targetModel, remark: '' })
    setTemplates(await listTemplates())
  }

  return (
    <Card title="预设模板" size="small">
      <Space wrap>
        {presets.map((p) => (
          <Card key={p.name} size="small" style={{ width: 220 }}
            actions={[<Button key="apply" type="link" onClick={() => apply(p)}>一键套用</Button>]}>
            <b>{p.name}</b>
            <div><Tag>{p.target_model}</Tag><Tag>{p.aspect_ratio}</Tag></div>
            <div style={{ fontSize: 12 }}>{p.remark}</div>
          </Card>
        ))}
        {templates.map((p) => (
          <Card key={`t-${p.name}`} size="small" style={{ width: 220 }}
            actions={[
              <Button key="a" type="link" onClick={() => apply(p)}>套用</Button>,
              <Popconfirm key="d" title="确认删除？" onConfirm={async () => {
                await deleteTemplate((p as never as { id: number }).id ?? 0)
                setTemplates(await listTemplates())
              }}><Button type="link" danger>删除</Button></Popconfirm>,
            ]}>
            <b>{p.name}</b>
          </Card>
        ))}
        <Button onClick={saveCurrent}>💾 存当前参数为模板</Button>
      </Space>
    </Card>
  )
}
```

注意：用户模板删除需要 id——后端 `GET /api/templates` 返回含 `id` 字段，`PresetDTO` 补充可选 `id?: number`，删除用 `p.id!`。

- [ ] **Step 3: 验证与提交**

Run: `cd frontend && npm run build`（Expected: 成功）

```bash
git add frontend/src
git commit -m "feat: 预设卡片与用户模板管理"
```

---

### Task 15: 对话面板（SSE + 图片上传 + 参数建议卡）

**Files:**
- Create: `frontend/src/components/ChatPanel.tsx`, `frontend/src/components/SuggestionCard.tsx`, `frontend/src/hooks/useChatStream.ts`

**Interfaces:**
- Consumes: `POST /api/chat`（SSE）、`POST /api/uploads`、`useConfigStore`
- Produces:
  - `useChatStream()`：`{ messages, sendMessage(text, imageIds), streaming }`；解析 SSE 三类事件（stage/final/error），error 时 push 一条错误消息且可重试（重试=用相同输入再次 sendMessage）
  - `SuggestionCard`：props `suggestion: Partial<ImageConfig>`，对每个非空字段渲染 Checkbox（默认不勾选）+ 当前面板值对比，按钮「应用到面板」

- [ ] **Step 1: SSE 流 Hook**

`frontend/src/hooks/useChatStream.ts`:

```ts
import { useCallback, useState } from 'react'
import { useConfigStore } from '../stores/configStore'

export interface ChatMessage {
  role: 'user' | 'assistant' | 'error'
  text: string
  images?: string[] // /api/uploads/{id} URL
}

function buildBody(text: string, imageIds: string[]) {
  const { config, targetModel, llmName } = useConfigStore.getState()
  const image_description = imageIds.length ? `参考上传图片：${imageIds.join(',')}` : ''
  return { image_config: config, dialogue: text, image_description,
           target_model: targetModel, llm_name: llmName || undefined }
}

const API_BASE = '/api'

export function useChatStream(onFinal: (prompt: string) => void) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streaming, setStreaming] = useState(false)
  const [lastInput, setLastInput] = useState<{ text: string; imageIds: string[] } | null>(null)

  const sendMessage = useCallback(async (text: string, imageIds: string[] = []) => {
    setLastInput({ text, imageIds })
    setMessages((m) => [...m, { role: 'user', text, images: imageIds.map((id) => `${API_BASE}/uploads/${id}`) }])
    setStreaming(true)
    try {
      const resp = await fetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildBody(text, imageIds)),
      })
      if (!resp.body) throw new Error('无响应流')
      const reader = resp.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const blocks = buf.split('\n\n')
        buf = blocks.pop() ?? ''
        for (const block of blocks) handleBlock(block, setMessages, onFinal)
      }
    } catch (e) {
      setMessages((m) => [...m, { role: 'error', text: `网络错误：${e}` }])
    } finally {
      setStreaming(false)
    }
  }, [onFinal])

  const retry = useCallback(() => {
    if (lastInput) sendMessage(lastInput.text, lastInput.imageIds)
  }, [lastInput, sendMessage])

  return { messages, streaming, sendMessage, retry }
}

function handleBlock(block: string, setMessages: (f: (m: ChatMessage[]) => ChatMessage[]) => void, onFinal: (p: string) => void) {
  const lines = block.split('\n')
  const event = lines.find((l) => l.startsWith('event: '))?.slice(7)
  const dataLine = lines.find((l) => l.startsWith('data: '))?.slice(6)
  if (!event || !dataLine) return
  const data = JSON.parse(dataLine)
  if (event === 'final') {
    setMessages((m) => [...m, { role: 'assistant', text: data.prompt }])
    onFinal(data.prompt)
  } else if (event === 'error') {
    setMessages((m) => [...m, { role: 'error', text: `生成失败：${data.message}` }])
  }
}
```

- [ ] **Step 2: SuggestionCard（确认回填）**

`frontend/src/components/SuggestionCard.tsx`:

```tsx
import { Button, Card, Checkbox, Tag } from 'antd'
import { useState } from 'react'
import type { ImageConfig } from '../stores/configStore'
import { useConfigStore } from '../stores/configStore'

const LABELS: Record<keyof ImageConfig, string> = {
  aspect_ratio: '画幅', resolution: '分辨率', style: '风格',
  color_tone: '色调', texture: '质感', extra: '补充',
}

export default function SuggestionCard({ suggestion, onClose }: {
  suggestion: Partial<ImageConfig>; onClose: () => void
}) {
  const { config, applySuggestion } = useConfigStore()
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const fields = Object.entries(suggestion).filter(([, v]) => v) as [keyof ImageConfig, string][]

  const apply = () => {
    const patch: Partial<ImageConfig> = {}
    for (const [k] of fields) if (checked.has(k as string)) patch[k] = suggestion[k]
    applySuggestion(patch)
    onClose()
  }

  return (
    <Card size="small" title="📷 图片分析 — 参数建议（请确认）" extra={<Button type="link" onClick={onClose}>忽略</Button>}>
      {fields.map(([k, v]) => (
        <div key={k as string}>
          <Checkbox checked={checked.has(k as string)}
            onChange={(e) => setChecked((s) => new Set(e.target.checked ? [...s, k as string] : [...s].filter((x) => x !== k)))}>
            {LABELS[k]}：<Tag>{v}</Tag>
            {config[k] && config[k] !== v && <span style={{ color: '#999' }}>（当前：{config[k]}）</span>}
          </Checkbox>
        </div>
      ))}
      <Button type="primary" size="small" disabled={checked.size === 0} onClick={apply}>应用到面板</Button>
    </Card>
  )
}
```

- [ ] **Step 3: ChatPanel（上传/粘贴/拖拽）**

`frontend/src/components/ChatPanel.tsx`:

```tsx
import { Button, Image, Input, Upload, message } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { useChatStream } from '../hooks/useChatStream'
import SuggestionCard from './SuggestionCard'
import type { ImageConfig } from '../stores/configStore'

const API_BASE = '/api'

export default function ChatPanel() {
  const [text, setText] = useState('')
  const [imageIds, setImageIds] = useState<string[]>([])
  const [suggestion, setSuggestion] = useState<Partial<ImageConfig> | null>(null)
  const { messages, streaming, sendMessage, retry } = useChatStream(
    (prompt) => message.success('提示词已生成'))
  const fileRef = useRef<File | null>(null)

  const upload = async (file: File): Promise<string> => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('purpose', 'analyze')
    const resp = await fetch(`${API_BASE}/uploads`, { method: 'POST', body: fd })
    if (!resp.ok) { message.error((await resp.json()).detail ?? '上传失败'); throw new Error() }
    const body = await resp.json()
    if (body.analysis?.suggested_config) setSuggestion(body.analysis.suggested_config)
    return body.image_id
  }

  // 粘贴截图
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? [])[0]
      if (file?.type.startsWith('image/')) upload(file).then((id) => setImageIds((v) => [...v, id]))
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const send = async () => {
    if (!text.trim() && imageIds.length === 0) return
    await sendMessage(text, imageIds)
    setText(''); setImageIds([])
  }

  return (
    <div className="flex flex-col h-full">
      {suggestion && <SuggestionCard suggestion={suggestion} onClose={() => setSuggestion(null)} />}
      <div className="flex-1 overflow-y-auto p-2">
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'text-right' : 'text-left'}>
            {m.images?.map((url) => <Image key={url} src={url} width={120} />)}
            <div className={`inline-block m-1 p-2 rounded ${m.role === 'error' ? 'bg-red-100' : 'bg-gray-100'}`}>
              {m.text}
              {m.role === 'error' && <Button size="small" onClick={retry}>重试</Button>}
            </div>
          </div>
        ))}
        {streaming && <div>生成中…</div>}
      </div>
      <div className="flex gap-2 p-2">
        <Upload beforeUpload={(f) => { fileRef.current = f; upload(f).then((id) => setImageIds((v) => [...v, id])); return false }} showUploadList={false}>
          <Button>📎 图片</Button>
        </Upload>
        <Input.TextArea value={text} onChange={(e) => setText(e.target.value)}
          placeholder="描述你想要的壁纸，可粘贴截图（Ctrl+V）或拖拽图片"
          onDrop={async (e) => {
            const f = e.dataTransfer.files[0]
            if (f?.type.startsWith('image/')) { e.preventDefault(); const id = await upload(f); setImageIds((v) => [...v, id]) }
          }}
          onPressEnter={(e) => { if (!e.shiftKey) { e.preventDefault(); send() } }} />
        <Button type="primary" loading={streaming} onClick={send}>发送</Button>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: 验证**

Run: `cd frontend && npm run build`
Expected: 构建成功。手动验收：启动前后端，贴一张图 → 出现参数建议卡（默认全不勾选）→ 勾选部分 → 应用 → 面板值更新；发送对话 → final 提示词显示。

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat: 对话面板、图片上传与参数建议确认回填"
```

---

### Task 16: 历史页 + 启动脚本 + README

**Files:**
- Create: `frontend/src/components/HistoryList.tsx`, `start.bat`（仓库根），`README.md`
- Modify: `frontend/src/App.tsx`

**Interfaces:**
- Consumes: `listHistory/deleteHistory`（Task 14）

- [ ] **Step 1: HistoryList 组件**

`frontend/src/components/HistoryList.tsx`:

```tsx
import { Button, Card, List, Popconfirm } from 'antd'
import { useEffect, useState } from 'react'
import { deleteHistory, listHistory } from '../api/library'
import type { HistoryDTO } from '../types'

export default function HistoryList() {
  const [items, setItems] = useState<HistoryDTO[]>([])
  const reload = () => listHistory().then(setItems)
  useEffect(reload, [])

  return (
    <Card title="生成历史" size="small">
      <List size="small" dataSource={items} rowKey={(r) => r.id}
        renderItem={(r) => (
          <List.Item actions={[
            <Popconfirm key="d" title="删除该记录？" onConfirm={async () => { await deleteHistory(r.id); reload() }}>
              <Button type="link" danger size="small">删除</Button>
            </Popconfirm>]}>
            <List.Item.Meta title={r.prompt.slice(0, 60)}
              description={`${r.target_model} · ${r.llm_used} · ${r.created_at}`} />
          </List.Item>
        )} />
    </Card>
  )
}
```

`App.tsx` 挂载于右侧对话区下方。

- [ ] **Step 2: start.bat 与 README**

`start.bat`（仓库根）:

```bat
@echo off
start "backend" cmd /c "cd /d %~dp0backend && uv run uvicorn app.main:app --port 8000"
start "frontend" cmd /c "cd /d %~dp0frontend && npm run dev"
echo 后端 http://localhost:8000  前端 http://localhost:5173
```

`README.md`：项目简介、`.env` 需要的 key（`OPENAI_API_KEY` / `DEEPSEEK_API_KEY` / `DASHSCOPE_API_KEY`，至少配一个）、`uv sync`、`npm install`、`start.bat` 启动说明、架构图（引用 spec）。

- [ ] **Step 3: 全量验证**

Run: `cd backend && uv run pytest tests/ -v`（Expected: 全部 passed）；`cd frontend && npm run build`（Expected: 成功）；`./start.bat` 手动走通一次完整流程（选预设 → 发送 → 得提示词 → 历史出现记录）。

- [ ] **Step 4: Commit**

```bash
git add frontend/src README.md start.bat
git commit -m "feat: 历史页、启动脚本与 README"
```

---

## 验收清单（对照 spec）

- [ ] 表单面板设置分辨率/风格/色调/质感，一键套用预设
- [ ] 对话生成提示词，目标模型三选一输出不同格式
- [ ] 三来源优先级：对话 > 表单 > 预设
- [ ] 上传图片（点击/粘贴/拖拽）→ 分析 → 参数建议卡确认回填
- [ ] vision 模型自动路由，DeepSeek 等无 vision 模型处理文本
- [ ] uploads：7 天 TTL + 3GB 上限最旧优先
- [ ] SSE error 事件含 code/message/retryable
- [ ] 历史/模板 CRUD；内置预设与用户模板分离
- [ ] Repository 接口独立于 SQLite 实现（MCP 预留）
