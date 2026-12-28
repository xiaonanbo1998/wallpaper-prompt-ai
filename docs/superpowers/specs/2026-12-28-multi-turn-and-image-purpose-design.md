# 多轮会话 + 图片用途切换（含界面重设计）— 设计文档

日期：2026-12-28
状态：已确认（用户逐项审阅通过）
前置：v1 + LLM 界面配置功能已合并（见 2026-12-27 两份 spec）

## 1. 目标与范围

两件功能 + 一次界面重设计：

1. **多轮会话**：对话历史持久化到 SQLite，独立会话侧边栏管理（新建/搜索/改名/置顶/删除），每次生成携带该会话最近 10 轮消息进入 LLM
2. **图片用途切换**：每张上传图片可单独选择用途——「分析风格提取参数」（上传即分析 + 弹参数建议卡）或「作为生成依据」（画面描述进入 prompt 依据，不弹建议卡）
3. **界面重设计**：三栏布局（会话侧栏 / 对话工作区 / 参数区），配色 A · Teal on paper

**不做：** 会话内消息编辑/分支、多会话并行生成、图片在多轮间的重新引用（历史轮次图片以描述文本进入 LLM，不重传图片）、暗色模式切换、移动端专属优化（仅保证三栏在窄屏折叠可用）。

## 2. 决策记录（用户已确认）

| 问题 | 决策 |
|---|---|
| 历史来源 | B：持久化到 SQLite，可恢复历史会话 |
| 会话 UI | B：独立侧边栏，支持改名/置顶/搜索（不做独立路由） |
| 进 LLM 的历史窗口 | A：最近 10 轮（含图片描述文本），超出部分仅存库展示 |
| 图片用途交互 | A：每张缩略图右上角小标签下拉，默认「分析风格」，发送前可改 |
| 用途的后端落地 | A：上传时统一跑视觉分析，purpose 只影响「是否弹参数建议卡」；basis 用途的画面描述文本进入生成链路 extra |
| 界面配色 | A · Teal on paper（白底 `#ffffff` + 深青 `#04535e`） |
| 模型选择位置 | 目标模型 + LLM 移到顶栏右部（全局选择），参数区只留图片参数 |

## 3. 数据模型（后端）

新增两张 SQLModel 表（`storage/models.py`）：

```python
class ConversationRecord(SQLModel, table=True):
    __tablename__ = "conversations"
    id: int | None = Field(default=None, primary_key=True)
    title: str                      # 默认 = 首轮用户消息截断 20 字
    pinned: bool = False
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)

class MessageRecord(SQLModel, table=True):
    __tablename__ = "messages"
    id: int | None = Field(default=None, primary_key=True)
    conversation_id: int = Field(index=True, foreign_key="conversations.id")
    role: str                       # "user" | "assistant"
    text: str
    image_ids_json: str = "[]"          # 该轮携带图片 id 的 JSON 数组
    image_purposes_json: str = "[]"     # 与图片一一对应："analyze"|"basis"
    created_at: datetime = Field(default_factory=utcnow)
```

`storage/interfaces.py` 新增 Protocol（MCP 二期扩展点，与现有两个 Repo 同风格）：

```python
class ConversationRepo(Protocol):
    def list_all(self, query: str = "") -> list[ConversationRecord]
    # 置顶优先，其次 updated_at 降序；query 非 None 时 LIKE 匹配 title
    def get(self, conv_id: int) -> ConversationRecord | None
    def list_messages(self, conv_id: int) -> list[MessageRecord]        # created_at 升序
    def save(self, rec: ConversationRecord) -> ConversationRecord       # 新建或更新（title/pinned/updated_at）
    def add_message(self, rec: MessageRecord) -> MessageRecord
    def delete(self, conv_id: int) -> bool                              # 级联删除消息
    def touch(self, conv_id: int) -> None                               # 更新 updated_at
```

SQLite 实现 `SqliteConversationRepo`（`storage/sqlite.py`），级联删除用手动删 messages 再删 conversation。接口测试与现有 Repository 测试同构（tmp_path + monkeypatch DB_PATH）。

## 4. 后端 API

### 4.1 会话管理（`app/api/conversations.py`）

| 方法/路径 | 行为 |
|---|---|
| `GET /api/conversations?query=` | 列表（置顶优先 + updated_at 降序；query 过滤标题） |
| `POST /api/conversations` | 新建空会话 `{title?}`，缺省标题「新会话」 |
| `GET /api/conversations/{id}` | 会话 + 全部消息（含 image_ids / purposes） |
| `PATCH /api/conversations/{id}` | 改名 / 置顶 `{title?, pinned?}` |
| `DELETE /api/conversations/{id}` | 级联删除；不存在 404 |
| `GET /api/conversations/{id}/messages/window` | 返回该会话最近 10 轮的 LLM 窗口文本（调试用，前端可不接） |

### 4.2 chat 请求改造（`app/api/chat.py`）

`ChatRequest` 新增 `conversation_id: int | None = None`，`image_purposes: list[str] = []`（与前端每轮上传的图片一一对应，缺省全部 analyze）。

生成成功后的持久化流程（同一请求内，失败不影响 SSE 已发结果，记 warn 日志）：

1. `conversation_id` 为空 → 创建会话（title = 本轮用户文本截断 20 字）
2. 写入本轮 user `MessageRecord`（text + image_ids + purposes）
3. 写入本轮 assistant `MessageRecord`（最终 prompt）
4. `touch` 会话

### 4.3 LLM 历史窗口（`graph/state.py` + `nodes.py`）

`ChatState` 新增 `history: list[dict]`（每项 `{role, text}`）。`parse_config` 透传；`draft_node` 的 user prompt 中，在「用户对话」之前拼入历史窗口：

```
近期对话（旧→新，最多10轮）：
[用户] ……
[助手] ……
```

历史拼装由 chat API 在请求侧完成（`SqliteConversationRepo.list_messages` 取最近 10 轮，仅取 text），**LangGraph 节点不查库**——状态进、状态出，保持节点纯函数。历史中不包含图片描述（图片描述只随当轮 `image_description` 生效），这样保持「上传即分析、描述文本走 extra」的既有链路。

### 4.4 图片用途（`api/uploads.py` + 前端）

后端 uploads 已有 purpose 字段，语义收紧：

- `analyze`（默认）：跑视觉分析，返回 `analysis.suggested_config` + `description`（现状不变）
- `basis`：**同样跑视觉分析**，返回 `description`；不返回 suggested_config（前端不弹建议卡）

即后端行为不变，变化在前端语义层：purpose 只决定「弹不弹建议卡 + 消息里用途标签文案」。`analyze_image` 只调一次。

## 5. 前端重设计

### 5.1 布局（三栏）

```
┌────────────────────────────────────────────────────────────────┐
│  壁纸提示词                        [目标模型 ▾] [LLM ▾] [⚙]    │  Header 56px
├──────────┬─────────────────────────────────┬───────────────────┤
│ 会话侧栏 │  对话区                          │ 参数区            │
│ 240px    │  user 气泡 + 缩略图(用途标签)     │ 预设模板 chips    │
│ 新建/搜索│  assistant 结果卡片              │ 图片参数表单       │
│ 置顶分组 │  (复制按钮+参数Tag)              │ 生成历史(点击复制) │
│ hover操作│  输入区(待发图行+文本框+发送)     │                   │
└──────────┴─────────────────────────────────┴───────────────────┘
```

参考 mockup：`.taste-skill/mockup/ui-themes.html`（方案 A）。

### 5.2 组件划分

| 组件 | 职责 |
|---|---|
| `App.tsx` | 三栏布局骨架 + 顶栏（品牌、目标模型 Select、LLM Select、⚙） |
| `ConversationSidebar.tsx` | 新增：新建按钮、搜索框、置顶/最近分组、会话项（hover 出 改名/置顶/删除，改名行内编辑 Enter/Esc） |
| `ChatPanel.tsx` | 重构：消息列表（user 气泡 / assistant 结果卡片）+ 输入区（待发图片行带用途标签与删除、📎、TextArea、发送） |
| `ResultCard.tsx` | 新增：assistant 消息渲染（复制按钮、参数 Tag 行） |
| `ParamPanel.tsx` | 精简：移除目标模型/LLM 两个字段（移顶栏），保留画幅/分辨率/风格/色调/质感/补充 |
| `PresetCards.tsx` | 改为紧凑 chip 流式布局（含用户模板，虚线边框区分） |
| `HistoryList.tsx` | 紧凑列表，hover 出复制图标，点击行复制提示词 |
| `SuggestionCard.tsx` | 保留现状逻辑（默认全不勾选，确认回填） |
| `stores/conversationStore.ts` | 新增：会话列表、当前会话 id、消息窗口（最近10轮）、CRUD action |
| `hooks/useChatStream.ts` | 改造：请求携带 conversation_id + image_purposes；final 后从响应或重新拉取刷新会话列表 |

### 5.3 状态与数据流

- 启动：`conversationStore.loadConversations()`；若无任何会话不自动创建（首条消息发送时后端自动建会话）
- 切换会话：`selectConversation(id)` → `GET /api/conversations/{id}` 回填消息窗口与图片 URL
- 发送：`POST /api/chat` 带 `conversation_id`；SSE final 事件新增 `conversation_id` 字段 → 前端更新当前会话 id → 刷新会话列表（new item 或 touch 后重新排序）
- 重试：沿用 lastInput，同一 conversation_id（final 已写入的轮次会重复入库——接受为已知边界，重试是低频操作且历史窗口只多一条相近文本）

### 5.4 视觉规格（Teal on paper）

| Token | 值 |
|---|---|
| bg / 面板 | `#ffffff`（页面与面板同底，用 1px `#d9dcdb` 分隔线分栏） |
| ink / muted | `#2b3a3c` / `#4c4c4c` |
| accent | `#04535e`（主按钮、选中态、链接、focus） |
| accent-soft | `#e2ecec`（会话选中底、Tag 高亮底） |
| AntD token | `colorPrimary: #04535e`，圆角 8px |
| Tailwind preflight | 保持关闭 |

### 5.5 图片用途标签交互

- 待发送缩略图行：每张右上角 purpose 标签（下拉：「分析风格」/「生成依据」）+ 左上角 ✕ 删除
- 发出后消息气泡内缩略图仅展示用途文案（只读）
- purpose=basis 的标签高亮 accent 描边，与默认态区分

## 6. 错误处理

| 场景 | 处理 |
|---|---|
| 会话 CRUD 失败（后端不可达） | message.error，会话列表保持原状 |
| 持久化失败（生成成功但写库失败） | SSE final 已发出，前端正常展示；后端 warn 日志；下次发送时若 conversation_id 仍为空则新会话 |
| 删除当前会话 | 焦点移到相邻会话（列表排序的下一个），无相邻则清空到「无会话」空状态 |
| purposes 与图片数不匹配 | 后端按图片顺序截断/补齐 analyze |
| conversation_id 不存在（已删） | 按无会话处理，自动新建 |

## 7. 测试

- `SqliteConversationRepo`：CRUD、置顶排序、query 过滤、级联删除、touch
- `chat.py`：final 前后建会话/写消息/touch（mock LLM）；purposes 缺省补齐；历史窗口拼装（>10 轮切片）
- `graph/nodes.py`：history 进入 draft prompt 的拼装（mock structured output 捕获 prompt 文本）
- API 冒烟：conversations 路由 404/创建/改名/置顶
- 前端：构建通过 + 手动验收（新建/切换/改名/置顶/删除/搜索、用途切换发送、建议卡只在 analyze 时弹出、历史窗口生效可从 LLM 回答感知）

## 8. 验证命令

```bash
cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v
cd frontend && npm run build
./start.bat
```
