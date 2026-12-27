# 前端引导式 LLM 配置实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户在 Web 界面选择 provider、填 API key、保存时真实验证、存 `data/secrets.json`，替代手动编辑 `.env`。

**Architecture:** 后端新增 secrets 服务层（读取优先级 secrets.json > 环境变量）与 `/api/settings/keys` 路由（GET 返回完整 key / POST 真实验证后落盘 / DELETE）；registry 改为显式 key 构造模型；前端 ConfigModal（脱敏切换显示）+ Header ⚙ 入口 + 启动自动引导，models 列表提升到 zustand 共享。

**Tech Stack:** 复用现有 FastAPI / langchain ChatModel / React 18 + AntD 5 + Zustand。

**Spec:** `docs/superpowers/specs/2026-12-27-llm-key-config-design.md`

## Global Constraints

- secrets.json 路径 = `data/secrets.json`（`Settings.db_path.parent`，data/ 已 gitignore）
- 读取优先级：secrets.json > `os.environ`（PROVIDER_ENV：openai→OPENAI_API_KEY、deepseek→DEEPSEEK_API_KEY、dashscope→DASHSCOPE_API_KEY）
- 保存验证：候选 key 显式构造模型，`bind(max_tokens=1).ainvoke("hi")`，10 秒超时；**通过才落盘**
- VERIFY_MODEL：openai→gpt-4o-mini、deepseek→deepseek-chat、dashscope→qwen-plus
- 验证失败映射：401→"key 无效"、超时→"网络超时，请检查网络"、其他→截断的原因
- 测试中验证调用一律 mock，不得真实调 API；密钥相关测试用 tmp_path 隔离（monkeypatch `DB_PATH` 环境变量，`get_settings()` 每次新建实例会读取）
- ConfigModal 默认脱敏显示（尾 4 位），visibilityToggle 用户可控
- 前端验证 = `npm run build` 通过；不启动 dev server

---

### Task 1: secrets 服务层

**Files:**
- Create: `backend/app/services/secrets.py`
- Test: `backend/tests/test_secrets.py`

**Interfaces:**
- Produces: `PROVIDER_ENV: dict[str,str]`、`KNOWN_PROVIDERS = {"openai","deepseek","dashscope"}`、`get_key(provider: str) -> str | None`、`set_key(provider: str, key: str) -> None`、`delete_key(provider: str) -> None`、`all_keys() -> dict[str, str]`（仅 KNOWN_PROVIDERS，合并视图）

- [ ] **Step 1: 写失败测试**

`backend/tests/test_secrets.py`:

```python
import os

import pytest

from app.services import secrets


@pytest.fixture(autouse=True)
def tmp_secrets(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "app.db"))
    yield tmp_path


def test_set_and_get(tmp_path):
    secrets.set_key("openai", "sk-test123")
    assert secrets.get_key("openai") == "sk-test123"
    assert (tmp_path / "secrets.json").exists()


def test_get_key_falls_back_to_env(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-env456")
    assert secrets.get_key("openai") == "sk-env456"


def test_secrets_override_env(monkeypatch):
    monkeypatch.setenv("DASHSCOPE_API_KEY", "sk-env")
    secrets.set_key("dashscope", "sk-file")
    assert secrets.get_key("dashscope") == "sk-file"


def test_delete_key(tmp_path):
    secrets.set_key("deepseek", "sk-1")
    secrets.delete_key("deepseek")
    assert secrets.get_key("deepseek") is None


def test_corrupt_file_treated_as_empty(tmp_path):
    (tmp_path / "secrets.json").write_text("{not json", encoding="utf-8")
    assert secrets.get_key("openai") is None
    secrets.set_key("openai", "sk-2")  # 重建
    assert secrets.get_key("openai") == "sk-2"


def test_all_keys_merges_known_providers(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    secrets.set_key("deepseek", "sk-d")
    assert secrets.all_keys() == {"deepseek": "sk-d"}
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_secrets.py -v`
Expected: FAIL，`No module named 'app.services.secrets'`。

- [ ] **Step 3: 实现**

`backend/app/services/secrets.py`:

```python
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
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_secrets.py -v`
Expected: 6 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/secrets.py backend/tests/test_secrets.py
git commit -m "feat: secrets.json 密钥服务层

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: registry 显式 key 改造

**Files:**
- Modify: `backend/app/llm/registry.py`（全文重写如下）、`backend/app/api/chat.py`（错误文案一处）
- Test: `backend/tests/test_llm_registry.py`（追加）、`backend/tests/test_secrets.py`（追加 1 个）

**Interfaces:**
- Consumes: `secrets.get_key`（Task 1）
- Produces: `build_chat_model(provider: str, key: str, name: str, temperature: float = 0.7)`（provider→ChatModel 工厂，Task 3 验证复用）；`get_llm(name)` 经 `secrets.get_key` 取 key 显式构造；`model_available(info)` 改用 `secrets.get_key`；`NoSuitableModel` 在 get_llm 缺 key 时抛出，消息含"缺少 API key"

- [ ] **Step 1: 写失败测试**

追加到 `backend/tests/test_secrets.py`:

```python
def test_registry_uses_secrets_key(monkeypatch):
    from app.llm import registry

    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    secrets.set_key("openai", "sk-from-file")
    llm = registry.get_llm("gpt-4o")
    assert llm is not None
```

追加到 `backend/tests/test_llm_registry.py`:

```python
def test_get_llm_raises_without_key(monkeypatch):
    from app.llm import registry

    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setenv("DB_PATH", "/nonexistent-tmp-secrets-dir/app.db")
    with pytest.raises(registry.NoSuitableModel, match="缺少 API key"):
        registry.get_llm("gpt-4o")
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_llm_registry.py::test_get_llm_raises_without_key tests/test_secrets.py::test_registry_uses_secrets_key -v`
Expected: FAIL（get_llm 目前读环境变量，test_llm_raises 抛 KeyError 或不抛；uses_secrets_key 构造失败）。

- [ ] **Step 3: 实现**

`backend/app/llm/registry.py` 全文替换为：

```python
from pydantic import BaseModel

from app.schemas.image_config import TargetModel
from app.services import secrets

VISION_SUFFIX = "-vision"  # 预留


class ModelInfo(BaseModel):
    name: str
    provider: str
    vision: bool


MODEL_REGISTRY: dict[str, ModelInfo] = {
    "gpt-4o": ModelInfo(name="gpt-4o", provider="openai", vision=True),
    "gpt-4o-mini": ModelInfo(name="gpt-4o-mini", provider="openai", vision=True),
    "deepseek-chat": ModelInfo(name="deepseek-chat", provider="deepseek", vision=False),
    "qwen-plus": ModelInfo(name="qwen-plus", provider="dashscope", vision=False),
    "qwen-vl-plus": ModelInfo(name="qwen-vl-plus", provider="dashscope", vision=True),
}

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


def pick_vision_model() -> str:
    for name, info in MODEL_REGISTRY.items():
        if info.vision and model_available(info):
            return name
    raise NoSuitableModel("没有可用的视觉模型（需配置 OPENAI_API_KEY 或 DASHSCOPE_API_KEY）")


def model_available(info: ModelInfo) -> bool:
    return bool(secrets.get_key(info.provider))


def build_chat_model(provider: str, key: str, name: str, temperature: float = 0.7):
    """provider → ChatModel，key 显式传入。验证与常规调用共用。"""
    if provider == "openai":
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model=name, api_key=key, temperature=temperature)
    if provider == "deepseek":
        from langchain_deepseek import ChatDeepSeek
        return ChatDeepSeek(model=name, api_key=key, temperature=temperature)
    from langchain_community.chat_models.tongyi import ChatTongyi
    return ChatTongyi(model=name, dashscope_api_key=key, temperature=temperature)


def get_llm(name: str):
    info = MODEL_REGISTRY.get(name)
    if info is None:
        raise KeyError(f"未注册的模型: {name}")
    key = secrets.get_key(info.provider)
    if not key:
        raise NoSuitableModel(f"模型 {name} 缺少 API key，请在界面设置中配置")
    return build_chat_model(info.provider, key, name)
```

`backend/app/api/chat.py` 中错误文案更新（原为"请先在 .env 配置"）：

```python
            if not model_available(MODEL_REGISTRY[llm_name]):
                raise RuntimeError(f"模型 {llm_name} 缺少 API key，请点击右上角 ⚙ 设置配置")
```

注意：原 registry 中的 `PROVIDER_ENV` 已移至 `app/services/secrets.py`；若 `test_llm_registry.py` 原测试引用 `registry.PROVIDER_ENV` 则改为从 `app.services.secrets` 导入。`Literal` 导入若不再使用则移除。

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v`
Expected: 全部 passed（原 44 + 新 2）。

- [ ] **Step 5: Commit**

```bash
git add backend/app/llm/registry.py backend/app/api/chat.py backend/tests/test_llm_registry.py backend/tests/test_secrets.py
git commit -m "feat: registry 显式 key 构造，密钥读取走 secrets 服务

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: /api/settings/keys 路由

**Files:**
- Create: `backend/app/api/settings.py`
- Modify: `backend/app/main.py`（挂路由）
- Test: `backend/tests/test_api_settings.py`

**Interfaces:**
- Consumes: `secrets.{all_keys,set_key,delete_key,KNOWN_PROVIDERS}`（Task 1）、`registry.build_chat_model`（Task 2）
- Produces: `GET /api/settings/keys` → `[{provider, configured, key}]`（key 为完整值或 null）；`POST /api/settings/keys` body `{provider, key}` → 验证通过落盘，失败 400 `{detail}`；`DELETE /api/settings/keys/{provider}` → 未知 provider 404

- [ ] **Step 1: 写失败测试**

`backend/tests/test_api_settings.py`:

```python
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(autouse=True)
def tmp_secrets(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "app.db"))
    yield tmp_path


class FakeModel:
    """可编程的假 ChatModel：bind().ainvoke() 按 outcomes 依次抛出/返回。"""
    def __init__(self, outcomes):
        self.outcomes = list(outcomes)

    def bind(self, **kwargs):
        return self

    async def ainvoke(self, *args, **kwargs):
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def test_get_keys_empty(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.delenv("DASHSCOPE_API_KEY", raising=False)
    client = TestClient(app)
    resp = client.get("/api/settings/keys")
    assert resp.status_code == 200
    rows = resp.json()
    assert {r["provider"] for r in rows} == {"openai", "deepseek", "dashscope"}
    assert all(r["configured"] is False and r["key"] is None for r in rows)


def test_post_key_success_saves(tmp_path, monkeypatch):
    from app.api import settings as settings_mod

    monkeypatch.setattr(settings_mod, "build_chat_model",
                        lambda p, k, n: FakeModel([{"ok": True}]))
    client = TestClient(app)
    resp = client.post("/api/settings/keys", json={"provider": "openai", "key": "sk-good"})
    assert resp.status_code == 200
    assert (tmp_path / "secrets.json").exists()
    keys = client.get("/api/settings/keys").json()
    assert {"provider": "openai", "configured": True, "key": "sk-good"} in keys


def test_post_key_invalid_401(tmp_path, monkeypatch):
    from app.api import settings as settings_mod

    monkeypatch.setattr(settings_mod, "build_chat_model",
                        lambda p, k, n: FakeModel([Exception("Error code: 401 - invalid key")]))
    client = TestClient(app)
    resp = client.post("/api/settings/keys", json={"provider": "openai", "key": "sk-bad"})
    assert resp.status_code == 400
    assert "key 无效" in resp.json()["detail"]
    assert not (tmp_path / "secrets.json").exists()  # 不落盘


def test_post_key_timeout(tmp_path, monkeypatch):
    import asyncio

    from app.api import settings as settings_mod

    async def hang(*a, **k):
        await asyncio.sleep(99)

    class HangModel:
        def bind(self, **k):
            return self
        ainvoke = hang

    monkeypatch.setattr(settings_mod, "build_chat_model", lambda p, k, n: HangModel())
    monkeypatch.setattr(settings_mod, "VERIFY_TIMEOUT", 0.1)
    client = TestClient(app)
    resp = client.post("/api/settings/keys", json={"provider": "deepseek", "key": "sk-x"})
    assert resp.status_code == 400
    assert "网络超时" in resp.json()["detail"]


def test_delete_key(tmp_path):
    from app.services import secrets as secrets_mod

    secrets_mod.set_key("dashscope", "sk-del")
    client = TestClient(app)
    assert client.delete("/api/settings/keys/dashscope").status_code == 200
    assert secrets_mod.get_key("dashscope") is None
    assert client.delete("/api/settings/keys/unknown").status_code == 404
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_api_settings.py -v`
Expected: FAIL，404（路由不存在）。

- [ ] **Step 3: 实现**

`backend/app/api/settings.py`:

```python
import asyncio

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.llm.registry import build_chat_model
from app.services.secrets import KNOWN_PROVIDERS, all_keys, delete_key, set_key

router = APIRouter(prefix="/api/settings")

VERIFY_MODEL = {"openai": "gpt-4o-mini", "deepseek": "deepseek-chat",
                "dashscope": "qwen-plus"}
VERIFY_TIMEOUT = 10  # 秒，测试可覆盖


class KeyIn(BaseModel):
    provider: str
    key: str


def _friendly_error(e: Exception) -> str:
    text = str(e)
    if "401" in text or "invalid" in text.lower():
        return "key 无效，请检查后重试"
    if isinstance(e, asyncio.TimeoutError):
        return "网络超时，请检查网络后重试"
    return f"验证失败：{text[:200]}"


@router.get("/keys")
def get_keys():
    keys = all_keys()
    return [{"provider": p, "configured": p in keys, "key": keys.get(p)}
            for p in KNOWN_PROVIDERS]


@router.post("/keys")
async def save_key(body: KeyIn):
    if body.provider not in KNOWN_PROVIDERS:
        raise HTTPException(404, f"未知 provider: {body.provider}")
    if not body.key.strip():
        raise HTTPException(400, "key 不能为空")
    model = build_chat_model(body.provider, body.key.strip(), VERIFY_MODEL[body.provider])
    try:
        await asyncio.wait_for(model.bind(max_tokens=1).ainvoke("hi"),
                               timeout=VERIFY_TIMEOUT)
    except Exception as e:  # noqa: BLE001 统一友好错误
        raise HTTPException(400, _friendly_error(e))
    set_key(body.provider, body.key.strip())
    return {"ok": True}


@router.delete("/keys/{provider}")
def remove_key(provider: str):
    if provider not in KNOWN_PROVIDERS:
        raise HTTPException(404, f"未知 provider: {provider}")
    delete_key(provider)
    return {"ok": True}
```

`backend/app/main.py` 追加：

```python
from app.api.settings import router as settings_router
app.include_router(settings_router)
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v`
Expected: 全部 passed。

- [ ] **Step 5: Commit**

```bash
git add backend/app/api/settings.py backend/app/main.py backend/tests/test_api_settings.py
git commit -m "feat: /api/settings/keys 密钥管理与真实验证

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: 前端 ConfigModal + 自动引导

**Files:**
- Create: `frontend/src/components/ConfigModal.tsx`, `frontend/src/api/settings.ts`
- Modify: `frontend/src/stores/configStore.ts`（models 共享状态）、`frontend/src/components/ParamPanel.tsx`（LLMSelect 改用 store）、`frontend/src/App.tsx`（⚙ 按钮 + 自动弹出）

**Interfaces:**
- Consumes: Task 3 的三个 API
- Produces: `api/settings.ts`：`KeyInfo {provider: string; configured: boolean; key: string | null}`、`getKeys(): Promise<KeyInfo[]>`、`saveKey(provider, key): Promise<void>`（非 200 抛 Error(detail)）、`deleteKey(provider): Promise<void>`；configStore 新增 `models: ModelInfoDTO[]`、`refreshModels(): Promise<void>`（`ModelInfoDTO {name; provider; vision; available}`）

- [ ] **Step 1: API 封装**

`frontend/src/api/settings.ts`:

```ts
import { getJSON, sendJSON } from './client'

export interface KeyInfo {
  provider: string
  configured: boolean
  key: string | null
}

export const getKeys = () => getJSON<KeyInfo[]>('/settings/keys')

export async function saveKey(provider: string, key: string): Promise<void> {
  const resp = await fetch('/api/settings/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, key }),
  })
  if (!resp.ok) {
    const body = await resp.json().catch(() => ({ detail: '请求失败' }))
    throw new Error(body.detail ?? `保存失败 (${resp.status})`)
  }
}

export const deleteKey = (provider: string) => sendJSON(`/settings/keys/${provider}`, 'DELETE', null)
```

- [ ] **Step 2: configStore 加共享 models**

`frontend/src/stores/configStore.ts` 追加（interface ConfigState 与 create 内同步加字段）：

```ts
export interface ModelInfoDTO {
  name: string
  provider: string
  vision: boolean
  available: boolean
}

// ConfigState 追加：
//   models: ModelInfoDTO[]
//   refreshModels: () => Promise<void>

import { getJSON } from '../api/client'   // 文件顶部

// create 内追加：
models: [],
refreshModels: async () => {
  try {
    const models = await getJSON<ModelInfoDTO[]>('/models')
    set({ models })
  } catch {
    /* 后端不可达时保留现状 */
  }
},
```

- [ ] **Step 3: ConfigModal 组件**

`frontend/src/components/ConfigModal.tsx`:

```tsx
import { DeleteOutlined } from '@ant-design/icons'
import { Button, Input, Modal, Space, Tag, message } from 'antd'
import { useEffect, useState } from 'react'
import { deleteKey, getKeys, saveKey } from '../api/settings'
import type { KeyInfo } from '../api/settings'
import { useConfigStore } from '../stores/configStore'

const PROVIDER_LABELS: Record<string, string> = {
  openai: 'OpenAI（GPT 系）',
  deepseek: 'DeepSeek',
  dashscope: '阿里云百炼（千问）',
}

const PROVIDER_HINTS: Record<string, string> = {
  openai: 'OPENAI_API_KEY，sk- 开头',
  deepseek: 'DEEPSEEK_API_KEY，sk- 开头',
  dashscope: 'DASHSCOPE_API_KEY，sk- 开头',
}

export default function ConfigModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const refreshModels = useConfigStore((s) => s.refreshModels)
  const [rows, setRows] = useState<KeyInfo[]>([])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [savingProvider, setSavingProvider] = useState<string | null>(null)

  const reload = async () => {
    setRows(await getKeys())
    setDrafts({})
  }

  useEffect(() => {
    if (open) reload()
  }, [open])

  const maskKey = (k: string | null) =>
    k && k.length > 8 ? `${k.slice(0, 3)}******${k.slice(-4)}` : (k ?? '')

  const save = async (provider: string) => {
    const key = (drafts[provider] ?? '').trim()
    if (!key) return
    setSavingProvider(provider)
    try {
      await saveKey(provider, key)
      message.success(`${PROVIDER_LABELS[provider]} key 已验证并保存`)
      await reload()
      await refreshModels()
    } catch (e) {
      message.error(`保存失败：${(e as Error).message}`)
    } finally {
      setSavingProvider(null)
    }
  }

  const remove = async (provider: string) => {
    await deleteKey(provider)
    message.success('已删除')
    await reload()
    await refreshModels()
  }

  return (
    <Modal title="⚙ LLM 设置" open={open} onCancel={onClose} footer={null} width={560}>
      <p style={{ color: '#999', fontSize: 12 }}>
        填入 API key 后点击保存，系统会真实调用一次 API 验证有效性。key 保存在本地 data/secrets.json，不会上传。
      </p>
      {rows.map((r) => (
        <div key={r.provider} style={{ marginBottom: 16 }}>
          <Space>
            <b>{PROVIDER_LABELS[r.provider] ?? r.provider}</b>
            {r.configured ? <Tag color="green">已配置</Tag> : <Tag>未配置</Tag>}
            {r.configured && (
              <Button size="small" danger icon={<DeleteOutlined />} onClick={() => remove(r.provider)}>
                删除
              </Button>
            )}
          </Space>
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <Input.Password
              visibilityToggle
              placeholder={r.configured ? maskKey(r.key) : PROVIDER_HINTS[r.provider]}
              value={drafts[r.provider] ?? ''}
              onChange={(e) => setDrafts((d) => ({ ...d, [r.provider]: e.target.value }))}
            />
            <Button type="primary" loading={savingProvider === r.provider}
              disabled={!(drafts[r.provider] ?? '').trim()} onClick={() => save(r.provider)}>
              保存
            </Button>
          </div>
          <div style={{ color: '#bbb', fontSize: 11, marginTop: 2 }}>
            {r.configured && !(drafts[r.provider] ?? '') ? `当前：${maskKey(r.key)}（点击输入框修改）` : PROVIDER_HINTS[r.provider]}
          </div>
        </div>
      ))}
    </Modal>
  )
}
```

- [ ] **Step 4: App.tsx 挂载 + 自动引导；ParamPanel LLMSelect 改用 store**

`frontend/src/App.tsx` 改动：

```tsx
import { Button, Layout } from 'antd'
import { SettingOutlined } from '@ant-design/icons'
import { useEffect, useState } from 'react'
import ConfigModal from './components/ConfigModal'
import { useConfigStore } from './stores/configStore'
// ...原有 ParamPanel / PresetCards / ChatPanel / HistoryList 导入保留

export default function App() {
  const refreshModels = useConfigStore((s) => s.refreshModels)
  const models = useConfigStore((s) => s.models)
  const [configOpen, setConfigOpen] = useState(false)

  useEffect(() => {
    refreshModels().then(() => {
      const ms = useConfigStore.getState().models
      if (ms.length > 0 && !ms.some((m) => m.available)) setConfigOpen(true)
    })
  }, [refreshModels])

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Header style={{ color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>壁纸提示词智能体</span>
        <Button type="text" icon={<SettingOutlined />} onClick={() => setConfigOpen(true)}
          style={{ color: '#fff' }}>设置</Button>
      </Layout.Header>
      <Layout.Content style={{ display: 'flex', gap: 16, padding: 16 }}>
        {/* 左右两栏原结构保留 */}
        <ConfigModal open={configOpen} onClose={() => setConfigOpen(false)} />
      </Layout.Content>
    </Layout>
  )
}
```

（保留现有左栏 PresetCards+ParamPanel、右栏 ChatPanel+HistoryList 结构，仅插入 ⚙ 按钮与 ConfigModal。）

`frontend/src/components/ParamPanel.tsx` 的 `LLMSelect`：删除组件内部的 models fetch state，改从 store 读取：

```tsx
const models = useConfigStore((s) => s.models)
const refreshModels = useConfigStore((s) => s.refreshModels)
useEffect(() => { refreshModels() }, [refreshModels])
// options = models.map(m => ({ value: m.name, label: `${m.name} (${m.available ? '可用' : '缺 key'})`, disabled: !m.available }))
```

- [ ] **Step 5: 验证**

Run: `cd frontend && npm run build`
Expected: 构建成功。后端 `uv run pytest tests/ -v` 全部通过。

- [ ] **Step 6: Commit**

```bash
git add frontend/src
git commit -m "feat: ConfigModal 引导配置 LLM key（真实验证、脱敏切换、自动引导）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## 验收清单（对照 spec）

- [ ] GET /settings/keys 返回完整 key（未配置 null）；POST 真实验证，401→"key 无效"、超时→"网络超时"，失败不落盘
- [ ] secrets.json > 环境变量优先级；get_llm 显式 key；chat.py 文案指向 ⚙ 设置
- [ ] ConfigModal：默认脱敏、👁 切换、保存 loading、删除、成功刷新 models
- [ ] ⚙ 入口 + 启动全 unavailable 自动弹出
- [ ] 后端测试全绿、前端构建通过
