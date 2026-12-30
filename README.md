# 壁纸提示词智能体

本地 Web 界面的图片（壁纸）提示词生成智能体：通过对话或表单参数，为国内模型（可灵 / 即梦等）、DALL·E / GPT-4o 等图片生成模型产出结构化提示词。只生成提示词，不直接调用生图 API。

## 架构概览

- **后端**：FastAPI（端口 8000），SSE 流式对话，SQLite 本地存储（Repository 接口独立于实现，为 MCP 扩展预留）
- **前端**：React 18 + Vite + Ant Design 5（端口 5173）
- **LLM**：可切换多模型（OpenAI / DeepSeek / DashScope / 火山引擎方舟 / 火山引擎 Coding Plan），vision 模型自动路由

详细设计文档见 [docs/superpowers/specs/2026-12-27-wallpaper-prompt-agent-design.md](docs/superpowers/specs/2026-12-27-wallpaper-prompt-agent-design.md)。

## 环境准备

配置 LLM key（**至少配置一个**），首选方式：

**首选**：启动后在界面右上角 ⚙ 设置中配置并保存（保存时自动真实调用 API 验证 key 有效性）。

`.env` 方式仍然兼容：可在 `backend/.env` 中写入以下任意一条，重启后端生效：

```ini
OPENAI_API_KEY=sk-...      # OpenAI（GPT 系列，支持 vision）
DEEPSEEK_API_KEY=sk-...    # DeepSeek（文本模型）
DASHSCOPE_API_KEY=sk-...   # 阿里云百炼（通义千问系列）
ARK_API_KEY=ark-...        # 火山引擎方舟（豆包系列，模型需在方舟控制台开通）
ARK_CODING_API_KEY=ark-... # 火山引擎 Coding Plan 订阅 key（kimi/豆包等 coding 模型）
```

两者同时存在时，界面保存的 key（data/secrets.json）优先。

一期无需 `config.yaml`，默认图片参数已内置（二期将支持通过配置文件覆盖）。

## 安装

```bash
# 后端（需要 uv）
cd backend
uv sync

# 前端（需要 Node.js）
cd frontend
npm install
```

## 启动

方式一：双击仓库根目录的 `start.bat`（分别拉起后端与前端两个窗口）。

方式二：手动两个终端分别执行：

```bash
cd backend && uv run uvicorn app.main:app --port 8000
cd frontend && npm run dev
```

打开 http://localhost:5173 即可使用（前端 `/api` 代理到后端 8000）。

## 主要功能

- **参数面板**：分辨率 / 风格 / 色调 / 质感等表单一键设置
- **预设模板**：内置预设一键套用，用户模板可保存 / 管理（与内置预设分离）
- **对话生成**：模型按目标（可灵 / 即梦 / GPT）流式生成提示词，优先级：对话 > 表单 > 预设。比例和分辨率直接写进可复制的正文；模型漏写时仅补上缺失的规格。
- **界面外观**：点击右上角的灯泡在浅色和黑色深色模式之间切换，浏览器会记住选择。
- **发送参数**：消息发出后，输入框的比例和分辨率恢复为 `16:9` / `1080p`，风格、色调、质感和补充项清空；目标模型和右上角的服务模型保持不变。重试使用失败消息发送时的参数，不清空当前草稿。
- **图片参考分析**：上传照片（点击 / 粘贴 / 拖拽）→ AI 理解分析 → 参数建议卡，用户确认后回填
- **多模型切换**：OpenAI / DeepSeek / DashScope / 火山引擎（豆包）/ 火山引擎 Coding Plan 可切换；未手动选择时优先使用目标模型默认项，未配置则自动选择已配置的模型；vision 请求自动路由到支持视觉的模型
- **失败重试**：失败轮会保留在原会话中，重试继续使用该会话；右侧会话区独立滚动，输入框悬浮在底部，不遮挡滚动到底的消息
- **生成历史**：历史记录列表，支持删除
- **图片临时存储**：uploads 7 天 TTL，磁盘总量 3GB 上限，超出时最旧优先清理

## 测试

```bash
cd backend && uv run pytest tests/ -v
cd frontend && npm test
cd frontend && npm run build
```
