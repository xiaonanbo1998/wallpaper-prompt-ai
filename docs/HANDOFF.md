# 项目进度交接文档（供后续智能体参考）

更新时间：2026-12-27
仓库：https://github.com/xiaonanbo1998/wallpaper-prompt-ai.git（本地 main = origin/main = 815bd36，工作树干净）

## 1. 项目是什么

**壁纸提示词智能体**：本地运行的图片提示词生成工具。用户通过「表单参数面板 + 预设模板 + 对话」三种方式设置图片参数（画幅/分辨率/风格/色调/质感），智能体产出适配目标生图模型的提示词；支持上传参考照片做 AI 分析（风格推断 + 参数建议确认回填）。**只生成提示词，不调生图 API**。

- 设计 spec：`docs/superpowers/specs/2026-12-27-wallpaper-prompt-agent-design.md`
- 前端配置功能 spec：`docs/superpowers/specs/2026-12-27-llm-key-config-design.md`
- 实施计划（含完整任务记录）：`docs/superpowers/plans/` 下两个文件
- 执行账本（每任务审查结论 + 遗留 Minor 清单）：`.superpowers/sdd/progress.md`（git 忽略）

## 2. 技术栈与架构

| 层 | 技术 |
|---|---|
| 后端 | Python 3.11+ / FastAPI / uvicorn / LangGraph / langchain-core / SQLModel / Pillow，包管理用 **uv** |
| 前端 | React 18 + TypeScript + Vite 5 + **Ant Design 5** + Zustand 5 + Tailwind 3（preflight 已禁用） |
| 存储 | SQLite（`data/app.db`）+ secrets.json（`data/secrets.json`，API key，UI 管理，优先于环境变量） |

**后端关键模块**（`backend/app/`）：

- `schemas/image_config.py` — `ImageConfig`（aspect_ratio/resolution/style/color_tone/texture/extra；**"" 表示未设置**，用于对话源占位）、`TargetModel`（gpt/kling/jimeng）
- `graph/` — LangGraph 工作流：`parse_config`（三来源合并，优先级 **对话 > 表单 > 预设**，`merge.py` 用 model_copy 防改写）→ `draft`（一次 LLM 调用内含自检）→ `critique`（只查场景为空；可选参数缺失不算缺陷，归前端）→ `refine`（`refined` 门控，只修一轮）
- `formatters/` — 纯函数，同一 ImageConfig 输出三种风格：GPT 系自然语言长段落 / 可灵、即梦结构化短语
- `llm/registry.py` — 模型注册表（vision 能力标记，含图自动路由）；`build_chat_model(provider, key, name)` 显式 key 工厂；`get_llm` 经 `secrets.get_key` 取 key
- `services/secrets.py` — secrets.json 读写（原子写），读取优先级 **secrets.json > os.environ**（`.env` 经 config.py 的 load_dotenv 注入进程环境）
- `services/image_analysis.py` / `cleanup.py` — 上传即视觉分析；uploads 清理 = 7 天 TTL + 3GB 上限最旧优先（上传后在 finally 检查）
- `storage/` — `interfaces.py` 定义 `TemplateRepo/HistoryRepo` Protocol（**二期 MCP 的扩展点**，SQLite 只是实现之一）
- `api/` — chat（SSE：stage=parsing|drafting → final → error，无 done 事件；错误统一 `{code:"llm_error",message,retryable}`）、library（presets/templates/history）、uploads、models、settings（keys 管理 + 保存时真实验证）

**前端关键模块**（`frontend/src/`）：

- `stores/configStore.ts` — 表单参数 + targetModel/llmName + 共享 models 列表（refreshModels）
- `components/` — ParamPanel（表单）、PresetCards（内置预设一键套用 + 用户模板 CRUD）、ChatPanel（SSE 流式 + 图片粘贴/拖拽/上传）、SuggestionCard（**参数建议默认全不勾选，用户确认才回填**）、HistoryList、ConfigModal（⚙ 入口 + 启动无可用 key 自动弹出；默认脱敏显示，👁 切换）
- `hooks/useChatStream.ts` — fetch 流式 SSE 解析（CRLF 容错、残留块处理、同输入重试）

## 3. 当前状态

- **v1 全部完成并合并**：16 任务 + 最终审查修复（含关键的「上传描述贯穿生成链路」修复）
- **LLM 界面配置功能完成并合并**：4 任务 + 最终审查修复（.env 兼容、存量 key 可查看）
- 后端测试 **58 passed**（`cd backend && uv run pytest tests/ -v`）；前端构建通过（`cd frontend && npm run build`）
- `start.bat` 一键启动（用 `.venv\Scripts\uvicorn.exe`，因为 **uv 不在本机 PATH**）

## 4. 环境怪癖（本机 Windows，派子代理时必须写进上下文）

- uv 全路径：`C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe`（Git Bash 与 cmd 都不在 PATH）
- 默认 PyPI 不可靠：`UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple`
- 测试隔离靠 monkeypatch 环境变量 `DB_PATH`（`get_settings()` 每次新建实例）

## 5. 开发约定（沿袭已建立的流程）

- 工作流：superpowers 的 spec → writing-plans → subagent-driven-development（每任务 TDD + 独立提交 + 任务审查 + 最终全分支审查）
- 提交信息中文，带 `Co-Authored-By: Claude Code <noreply@anthropic.com>`
- 密钥/数据不入库（.gitignore 已含 `.env`、`data/`）；推送前确认无敏感文件被跟踪
- 已知坑：AntD 5 没有 `Select mode="combobox"`（用 AutoComplete）；Tailwind preflight 必须保持关闭

## 6. 待办 / 二期方向（按用户已确认的优先级）

1. **MCP 拓展**：用 fastmcp 包装 `storage/interfaces.py` 的三个 Repository（list_templates/save_template/search_history/get_preset），供任何 MCP 客户端加载模板与历史。后端其余代码零改动
2. **对话历史进入 LLM**：当前是单轮（dialogue 字符串），spec 原始设想是多轮消息历史
3. **发送时图片用途切换 UI**：spec 提到「分析风格提取参数 / 作为生成依据」两种意图，后端 purpose 字段已有，前端未做切换
4. **config.yaml 默认参数接线**：一期明确未启用（example 文件留了占位注释）

## 7. 已接受的 Minor 遗留（完整清单见 .superpowers/sdd/progress.md，均不影响使用）

后端：secrets 固定 tmp 名并发写竞态/无 fsync；`_read` 空串真值语义隐式；`build_chat_model` 未知 provider 落 dashscope 分支（路由已挡）；`VISION_SUFFIX` 死代码；测试 fixture 重复（可上移 conftest）；`on_event("startup")` 弃用 API；两个测试触碰真实 data/app.db；DELETE 环境变量来源的 key 时 UI 显示"已删除"但行立刻翻回已配置。
前端：settings.ts 的 saveKey 用裸 fetch（未走 client.ts）；HistoryList 生成后不自动刷新；消息列表用 index key；非图片拖拽走浏览器默认行为；批量未处理的 promise rejection。
另：spec 偏差——多轮对话与图片用途切换 UI 被裁剪（见第 6 节 2/3 条）。

## 8. 验证命令

```bash
# 后端测试
cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v
# 前端构建
cd frontend && npm run build
# 启动（后端 :8000 / 前端 :5173）
./start.bat
# 端到端冒烟（需配置 key）
curl http://localhost:8000/health
```
