# 前端引导式 LLM 配置 — 设计文档

日期：2026-12-27
状态：已确认（用户审阅通过）
前置：v1 已合并（见 2026-12-27-wallpaper-prompt-agent-design.md）

## 1. 目标与范围

用户在 Web 界面内完成 LLM API key 的配置：选择 provider、粘贴 key、**保存时真实调用 API 验证有效性**、保存到本地 `data/secrets.json`。替代手动编辑 `.env`（`.env` 手工用户保持兼容）。

**不做：** 多用户/权限、key 加密存储（本地单用户，文件系统权限即边界）、代理/自定义 base_url、key 轮换提醒。

## 2. 决策记录

- 存储：`data/secrets.json`（UI 专用），读取优先级 **secrets.json > os.environ**；`.env` 兼容（方案对比后否决了改写 .env 与存 SQLite）
- 验证：保存时真实调用该 provider 的文本模型（`max_tokens=1` 的 "hi"），10 秒超时；不通过不落盘
- 触发：Header ⚙ 设置按钮 + 启动检测（`GET /api/models` 全部 `available:false` 时自动弹出）
- 脱敏：前端**默认脱敏显示**（尾 4 位），用户可 👁 切换显示/隐藏。明确边界：key 会完整出现在本地 HTTP 响应中，脱敏只是显示层保护，不是安全边界（本地单用户可接受）

## 3. 后端

### 3.1 `app/services/secrets.py`

```python
SECRETS_PATH = Settings.uploads_dir.parent / "secrets.json"  # data/secrets.json

def get_key(provider: str) -> str | None   # secrets.json → os.environ（PROVIDER_ENV 顺序）
def set_key(provider: str, key: str) -> None      # 原子写（tmp + replace）
def delete_key(provider: str) -> None
def all_keys() -> dict[str, str]           # provider → key（合并视图）
```

`PROVIDER_ENV` 从 `llm/registry.py` 移到此处（或 re-export），registry 引用之。

### 3.2 registry 改造

- `model_available(info)` → 改用 `secrets.get_key(info.provider)`
- `get_llm(name)` → `get_key()` 取 key 并**显式传参**给 ChatModel 构造器（`ChatOpenAI(api_key=...)` 等），不再依赖进程环境变量

### 3.3 API（`app/api/settings.py`）

| 方法/路径 | 行为 |
|---|---|
| `GET /api/settings/keys` | `[{provider, configured, key}]`（key 为完整值；未配置时 `key: null`） |
| `POST /api/settings/keys` | body `{provider, key}`；用**候选 key 显式构造**对应 provider 的 ChatModel（复用 get_llm 的 provider 分支抽出的工厂函数），`ainvoke("hi", max_tokens=1)` 真实验证，10s 超时；**通过才落盘**。失败 400 `{detail}`：401→"key 无效"、超时→"网络超时，请检查网络"、其他→简短原因 |
| `DELETE /api/settings/keys/{provider}` | 删除 secrets.json 中的该 provider；不影响环境变量 |

`VERIFY_MODEL = {"openai": "gpt-4o-mini", "deepseek": "deepseek-chat", "dashscope": "qwen-plus"}`

错误处理：provider 不存在 → 404；secrets.json 损坏 → 视为空并重建（warn 日志）；磁盘写失败 → 500。

## 4. 前端

### 4.1 `components/ConfigModal.tsx`

- AntD Modal，列三个 provider 行：名称、状态（✓ 已配置 / 未配置）
- 每行一个 `Input.Password`（**visibilityToggle**，默认脱敏 `sk-******abcd`）：
  - 已配置：显示现有 key（可切换可见性），可直接修改
  - 未配置：空框待输入
- 操作：保存（逐行仅提交变更行；loading 态 = 验证中）；已配置行带"删除"按钮
- 成功：message.success + 刷新 models/keys 数据；失败：message.error 显示后端 detail

### 4.2 触发与数据流

- `App.tsx` Header 加 ⚙ 设置按钮（Popover 或直接 Button）→ 打开 Modal
- 启动时已有 models 拉取逻辑；`available` 全 false → `ConfigModal` 自动打开（首次使用引导）
- 保存成功后刷新 `ParamPanel` 的 LLM 列表（available 状态）——通过一个共享的 models 数据源或事件回调

## 5. 测试

- `secrets.py`：读写、原子性、get_key 优先级（secrets 覆盖 env）、损坏文件重建（tmp_path 单测）
- `settings.py` API：GET 返回结构、POST 验证成功/401/超时/mock 路径、DELETE；验证调用一律 mock（不真实调 API）
- registry：`get_llm` 显式 key 构造（monkeypatch secrets）
- 前端：构建通过 + 手动验收（保存错 key 报 401、正确 key 成功、脱敏切换、⚙ 入口、首次自动弹出）

## 6. 安全说明

key 以明文存于 `data/secrets.json`（本地单用户模型；`data/` 已 gitignore）。HTTP 响应含完整 key 仅在本机回环接口传输。若未来需要多用户/远程部署，本模块需重做（加密存储 + 不回传 key）。
