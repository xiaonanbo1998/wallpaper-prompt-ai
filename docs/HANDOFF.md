# 项目进度交接文档（供后续智能体参考）

更新时间：2026-12-28（已同步远端 17 个提交后的最新状态）
仓库：https://github.com/xiaonanbo1998/wallpaper-prompt-ai.git（本地 main = origin/main，工作树干净）
> 历史背景：本仓库由多个智能体接力开发。2026-12-27 完成 v1 + LLM 界面配置（见 git log 中 815bd36 之前）；2026-12-28 另一智能体叠加了多轮会话、图片用途切换、火山引擎接入与 UI 重做（bda6eed..ac64b29）。

## 1. 项目是什么

**壁纸提示词智能体**：本地运行的图片提示词生成工具。用户通过「表单参数面板 + 预设模板 + 多轮对话」设置图片参数（画幅/分辨率/风格/色调/质感），智能体产出适配目标生图模型的提示词；支持上传参考照片做 AI 分析（风格推断 + 参数建议确认回填），图片可标注用途（analyze=提取参数 / basis=作为生成依据）。**只生成提示词，不调生图 API**。

- 设计 spec：`docs/superpowers/specs/`（v1 + llm-key-config 两份；多轮会话的 spec/plan 也在 plans 里）
- 本文档上一版快照见 git history（6fe292d）

## 2. 技术栈与架构

| 层 | 技术 |
|---|---|
| 后端 | Python 3.11+ / FastAPI / uvicorn / LangGraph / langchain-core / SQLModel / Pillow / python-dotenv，包管理用 **uv** |
| 前端 | React 18 + TypeScript + Vite 5 + Ant Design 5 + Zustand + Tailwind 3（preflight 禁用），UI 按 taste-skill 设计系统重做（三栏布局） |
| 存储 | SQLite（`data/app.db`）：templates/history/conversations/messages 四类表 + `data/secrets.json`（API key，优先于环境变量） |

### 后端关键模块（`backend/app/`）

- `schemas/image_config.py` — `ImageConfig`（**"" 表示未设置**，用于对话源占位）、`TargetModel`（gpt/kling/jimeng）
- `graph/` — LangGraph 工作流：`parse_config`（三来源合并，优先级 **对话 > 表单 > 预设**）→ `draft` → `critique`（只查场景为空）→ `refine`（`refined` 门控只修一轮）
- `formatters/` — 纯函数，同一 ImageConfig → GPT 系自然语言 / 可灵、即梦结构化短语
- `llm/registry.py` — 模型注册表（vision 标记，含图自动路由）。provider 共 5 个：openai / deepseek / dashscope / **ark（火山方舟，豆包 doubao-seed 系列，ARK_API_KEY）** / **ark_coding（火山 Coding Plan，Anthropic 兼容端点，ARK_CODING_API_KEY，可用 ark-code-latest / kimi-k3.1-pro 等）**。`build_chat_model(provider, key, name)` 显式 key 工厂
- `services/secrets.py` — secrets.json 读写（原子写、损坏重建+warn），优先级 **secrets.json > os.environ**（`.env` 经 config.py load_dotenv 注入）
- `services/image_analysis.py` / `cleanup.py` — 上传即视觉分析（后端统一 analyze）；uploads 清理 = 7 天 TTL + 3GB 上限最旧优先（finally 检查）
- `storage/` — `interfaces.py` 定义 Protocol：`TemplateRepo` / `HistoryRepo` / **`ConversationRepo`（list_all(query)/get/list_messages/save/add_message/delete/touch）**。SQLite 是唯一实现；**MCP 二期的扩展点**
- `api/` 路由全景：
  - `chat` — SSE：stage(parsing|drafting) → **delta（token 流式）** → final → error（`{code,message,retryable}`）；多轮：`build_history_window` 取最近 **10 轮**进入 LLM；图片 `image_purposes` 与图片一一对应（缺省补 analyze）
  - `conversations` — 会话 CRUD（列表搜索/新建/详情/改名/置顶/删除，PATCH touch）
  - `library`（presets/templates/history）、`uploads`、`models`、`settings`（keys 管理 + 保存时真实验证：max_tokens=1、10s 超时、通过才落盘）

### 前端关键模块（`frontend/src/`）

- `stores/` — `configStore`（表单参数 + targetModel/llmName + 共享 models 列表）、**`conversationStore`（会话列表/当前会话/消息）**
- `components/` — `ChatPanel`（会话消息渲染 + 图片用途 + 结果卡片）、`ConversationSidebar`（三栏布局左栏）、`PurposeTag`、`ResultCard`、`SuggestionCard`（**建议默认全不勾选，用户确认才回填**）、`ParamPanel`、`PresetCards`、`HistoryList`（在 PresetCards 逻辑内）、`ConfigModal`（⚙ 入口 + 启动无可用 key 自动弹出；脱敏默认，👁 切换）
- `hooks/useChatStream.ts` — fetch 流式 SSE 解析（CRLF 容错、delta 渲染、双层容错、同输入重试、会话切换竞态守卫）

## 3. 当前状态（2026-12-28）

- 后端测试 **74 passed**（`cd backend && uv run pytest tests/ -v`）；前端构建通过（`cd frontend && npm run build`）
- `start.bat` 一键启动（用 `.venv\Scripts\uvicorn.exe`，因为 **uv 不在本机 PATH**）
- 远端由多个智能体接力推送；**接手前先 `git fetch && git log` 确认没有更新的提交**

## 4. 环境怪癖（本机 Windows，派子代理时必须写进上下文）

- uv 全路径：`C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe`（Git Bash 与 cmd 都不在 PATH）
- 默认 PyPI 不可靠：`UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple`
- 测试隔离靠 monkeypatch 环境变量 `DB_PATH`（`get_settings()` 每次新建实例）

## 5. 开发约定（沿袭已建立的流程）

- 工作流：superpowers 的 spec → writing-plans → subagent-driven-development（每任务 TDD + 独立提交 + 任务审查 + 最终全分支审查）
- 提交信息中文，带 `Co-Authored-By: Claude Code <noreply@anthropic.com>`
- 密钥/数据不入库（.gitignore 已含 `.env`、`data/`）；推送前确认无敏感文件被跟踪
- 已知坑：AntD 5 没有 `Select mode="combobox"`（用 AutoComplete）；Tailwind preflight 必须保持关闭

## 6. 待办 / 二期方向

1. **MCP 拓展**：用 fastmcp 包装 `storage/interfaces.py` 的 Repository（含新的 ConversationRepo），供任何 MCP 客户端加载模板与历史。后端其余代码零改动
2. **config.yaml 默认参数接线**：一期明确未启用（example 文件留了占位注释）
3. 其余按用户需求新增

## 7. 遗留 Minor

2026-12-27 快照的 Minor 清单在旧版 HANDOFF（git show 6fe292d:docs/HANDOFF.md）与 `.superpowers/sdd/progress.md`（本地未推送）。其中多项（多轮历史、图片用途 UI、SSE 容错、历史窗口切片、会话切换竞态）已被 2026-12-28 的远端开发解决；剩余小项以最新代码为准自行甄别，均不阻塞。

## 8. 验证命令

```bash
# 后端测试
cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v
# 前端构建
cd frontend && npm run build
# 启动（后端 :8000 / 前端 :5173）
./start.bat
# 端到端冒烟
curl http://localhost:8000/health
```
