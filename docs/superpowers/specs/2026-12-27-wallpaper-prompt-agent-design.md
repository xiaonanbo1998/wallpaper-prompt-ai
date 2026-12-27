# 壁纸提示词智能体 — 设计文档

日期：2026-12-27
状态：已确认（用户逐节审阅通过）

## 1. 目标与范围

一个本地运行的图片提示词生成智能体：用户通过表单、预设模板和对话三种方式设置图片参数（分辨率、风格、色调、质感等），智能体产出适配目标生图模型的提示词文本。

**一期范围：**

- 本地 Web 界面（浏览器访问，本机运行）
- 只生成提示词，不调用生图 API
- 目标模型：GPT 系（DALL·E / GPT-4o 画图）+ 国内模型（可灵 / 即梦等）
- 驱动 LLM 可切换多模型（OpenAI / DeepSeek / 千问等）
- 支持上传参考照片供 AI 分析（风格推断 / 画面描述）
- 历史设置与预设模板存储在本地 SQLite
- MCP 为二期拓展，一期预留接口

**不做（一期）：** 调用生图 API、Midjourney/SD 参数语法（`--ar`、权重等）、多用户、云端部署。

## 2. 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 后端 | Python 3.11+ / FastAPI / uvicorn | 异步，SSE 流式输出 |
| 工作流 | LangGraph + langchain-core | 状态图编排，负责流程与状态而非堆调用次数 |
| LLM 接入 | langchain-openai / langchain-deepseek / langchain-community（DashScope） | 按名字注册切换 |
| 存储 | SQLite + SQLModel | 单文件，pydantic 模型复用 |
| 图片处理 | Pillow | 压缩转 webp，限长边 1568px |
| 前端 | React 18 + TypeScript + Vite + Ant Design 5 | Form/Slider/Select/Tag 开箱即用 |
| 前端状态 | Zustand | 聊天流与表单状态分开管理 |
| 前端请求 | 原生 fetch + EventSource（SSE） | 流式接收 |
| 样式 | Tailwind CSS | 布局微调 |
| 配置 | `.env`（API key）+ `config.yaml`（默认模型/参数） | 分离敏感信息 |

## 3. 目录结构

```
wallpaper-prompt-agent/
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI 入口 + SSE
│   │   ├── api/               # 路由: chat / templates / history / presets / uploads
│   │   ├── graph/             # LangGraph 工作流
│   │   │   ├── state.py       #   共享状态定义
│   │   │   ├── nodes.py       #   config_parse → draft → critique → refine
│   │   │   └── builder.py     #   图的组装
│   │   ├── llm/               # 多模型注册表（含 vision 能力标记）
│   │   ├── formatters/        # gpt.py / kling.py / jimeng.py（纯函数）
│   │   ├── storage/           # interfaces.py（接口）+ sqlite.py（实现）
│   │   ├── schemas/           # ImageConfig / PromptResult / Preset / History
│   │   └── presets/           # 内置预设 YAML，随版本分发
│   └── tests/
├── frontend/
│   └── src/
│       ├── components/        # ParamPanel / ChatPanel / PresetCards / SuggestionCard
│       ├── stores/            # Zustand
│       └── api/               # 后端调用封装
├── data/                      # 运行时生成: app.db / uploads/
└── docs/superpowers/specs/
```

## 4. LangGraph 工作流

```
输入: { ImageConfig(表单), 对话消息历史(含图片描述文本), 目标模型, 所选预设? }
```

1. **config_parse** — 合并三个来源为唯一 ImageConfig。优先级：对话中用户最新指令 > 表单值 > 预设值。图片分析产生的参数建议只在用户确认回填后进入表单，随表单参与合并。
2. **draft_generate** — 按目标模型的提示词风格生成初稿。
3. **critique** — 自检：尺寸比例是否提及、风格/色调/质感是否都体现、是否含目标模型不支持的表达。
4. **refine** — 有问题则修订，通过则输出。

②③④ 在一次 LLM 调用内完成（结构化输出 + 自检提示词）。LangGraph 负责流程与状态。

**输出：** `{ 最终提示词, 各维度解析结果, 使用的模型与预设, 时间戳 }`

### 目标模型格式化器

`formatters/` 内纯函数，同一 ImageConfig 映射为不同输出：GPT 系输出自然语言长段落；可灵/即梦输出「主体+场景+风格+质感」结构化短语。目标模型差异全部收敛在此，工作流本身不感知目标模型。

### 图片理解

- 驱动 LLM 注册表带 `vision: bool` 能力标记（gpt-4o ✓ / deepseek-chat ✗ / qwen-vl ✓）。对话含图片时自动路由到 vision 模型。
- **上传即分析**：`POST /api/uploads` 压缩存储 → 立即调用视觉模型生成结构化描述（风格/色调/质感推断 + 画面描述）→ 描述文本存入消息记录。后续轮次只引用描述文本，不再重复分析。
- 输入框支持点击上传、粘贴截图（Ctrl+V）、拖拽；消息气泡内缩略图，点击放大。
- 发送时选择图片用途：**分析风格提取参数**（推断参数建议）或**作为生成依据**（按画面内容描述提示词）。

### 参数建议回填（用户确认制）

图片分析完成后前端弹出「参数建议卡」：显示推断的 aspect_ratio / style / color_tone / texture，与当前面板值差异高亮，默认全不勾选。用户可**全部应用 / 部分勾选应用 / 忽略**，确认后才写入参数面板（Zustand store）并存历史。不自动覆盖用户已设置的值。

## 5. 数据模型

```python
ImageConfig        # 表单/预设共享结构
  aspect_ratio: "16:9" | "9:16" | "1:1" | "4:3" | "21:9"
  resolution:   "1080p" | "2K" | "4K" | ...
  style:        照实/赛博朋克/吉卜力/极简... （开放枚举，可自定义）
  color_tone:   冷色/暖色/黑白/高饱和...
  texture:      写实/油画/水彩/3D渲染/胶片颗粒...
  extra:        自由文本补充

Preset             # 用户预设模板（存库）
  name, image_config, target_model, remark

History            # 生成历史（存库）
  prompt, image_config, target_model, llm_used, created_at
```

内置预设（`presets/` YAML，随版本分发）与用户预设（存库）是两类数据，不混用。

## 6. API

- `POST /api/chat` — SSE 流式生成（核心）
- `GET/POST/DELETE /api/templates` — 用户预设管理
- `GET/POST/DELETE /api/history` — 历史管理
- `GET /api/presets` — 内置预设列表
- `POST /api/uploads` — 图片上传 + 即时分析

## 7. 错误处理

| 场景 | 处理 |
|---|---|
| LLM API 失败/超时 | 节点内重试 1 次（指数退避）；仍失败则 SSE 推送错误事件，前端可重试，对话状态不丢失 |
| 无 API key / 模型不可用 | 启动时健康检查，配置页标记不可用模型，发送前拦截提示 |
| 图片过大/格式不支持 | 上传接口校验类型与大小（限 10MB），422 返回明确原因 |
| 结构化输出解析失败 | 重试一次，降级为自由文本输出 + 正则抽取已知字段 |
| uploads 磁盘堆积 | 双条件：单文件 7 天 TTL；`data/uploads/` 总量上限 **3GB**，每次上传后检查，超限按最旧优先删除。启动时清扫过期文件 |

SSE 错误事件统一协议：`error` 事件携带 `{code, message, retryable}`。

## 8. 测试策略

- `formatters/` 纯函数 → 单元测试重点，同一 ImageConfig 对三个目标模型的输出快照测试
- `storage/` → Repository 接口先行，SQLite 实现 CRUD 测试；接口与测试将来被 MCP server 复用
- LangGraph 节点 → mock LLM 测流程编排，重点测 config_parse 优先级（对话指令 > 表单 > 预设）
- API 层 → FastAPI TestClient 冒烟测试（含 SSE 流格式）
- 前端 → 手动验收为主，不强制组件测试

## 9. MCP 预留（二期）

- 一期定义 `storage/interfaces.py`：`TemplateRepo` / `HistoryRepo` / `PresetRepo`，SQLite 只是实现之一
- 二期新增 `mcp_server/`：用 `fastmcp` 包装 tools（`list_templates` / `save_template` / `search_history` / `get_preset`），内部直调 Repository，后端其余代码零改动
- `llm/registry.py` 做成接口，预留模型配置注入挂载点
