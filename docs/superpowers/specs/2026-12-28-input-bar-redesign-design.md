# 输入栏即梦式重设计 — 设计文档

日期：2026-12-28
状态：已确认（含浏览器 mockup 迭代 v1→v3，用户逐轮确认）
前置：v1 + LLM key 配置 + 多轮会话/火山引擎接入（均已合并）

## 1. 目标与范围

将聊天区输入框重做为即梦式「紧凑输入栏」：图片与文字左右分区、配置全部收进底部工具条 chips（点击弹悬浮配置框）、图片改为前端暂存 + 发送时统一上传分析。删除图片用途选择与参数建议卡。

**参考图**：`demo_textarea.jpg`（默认态）、`demo_textarea_popup.jpg`（悬浮配置框）；mockup 迭代记录在 `.superpowers/brainstorm/`（本地）。

**不做**：W/H 尺寸编辑（用户明确不要）、「智能」比例项、批量上传超 3 张、图片持久暂存（关页面即丢）。

## 2. 交互决策记录

1. **布局**：三栏 → 两栏（会话侧栏 + 聊天区）；右栏（PresetCards + ParamPanel）删除
2. **输入框左右分区**：左侧图片区（上传格/堆叠缩略图，占满输入框高度），右侧上文字下工具条
3. **图片规则**：最多 3 张、扇形重叠堆叠（最新在最上层）、≥3 张隐藏 ＋；每张缩略图右上 ✕ 删除；点击打开预览
4. **预览模式**：AntD Image.PreviewGroup + 自定义工具条：‹› 左右切换、＋/－ 缩放、🗑 删除本张
5. **配置悬浮框**：「比例·分辨率」chip → 比例图标网格（8 项：1:1/3:4/16:9/4:3/9:16/2:3/3:2/21:9，CSS 形状图标）+ 分辨率分段（1080p/2K/4K）；风格/色调/质感各自 Popover（AutoComplete + 常用项点选）；预设 chip → 卡片流 Popover；「目标模型」选择移入工具条（LLM 选择与 ⚙ 留顶栏）
6. **图片时序（关键）**：选图时仅前端暂存（File + objectURL），**不请求后端、不解析**；点击发送才逐张 POST /api/uploads（压缩存盘+分析，接口不变）→ id+描述 → POST /api/chat
7. **删除**：PurposeTag 用途选择全部移除（历史已存 purposes 字段保留不渲染）；SuggestionCard 参数建议卡移除；上传分析仍自动进行（描述进 prompt）

## 3. 后端改动（极小）

- `schemas/image_config.py`：`ALLOWED_RATIOS` 增加 `3:4` / `2:3` / `3:2`（含对应测试）
- 其余零改动：`_normalize_purposes` 已对缺省 purposes 补 `analyze`；`/api/uploads`、`/api/chat` 接口签名不变

## 4. 前端改动

| 模块 | 改动 |
|---|---|
| `App.tsx` | 三栏 → 两栏；删右栏；targetModel 从顶栏 Select 移除（入工具条） |
| `ChatPanel.tsx` | 重构为左图右文输入栏；暂存改 File+objectURL；`send()`：逐张上传→id+描述→chat |
| 新增 `ImageStack.tsx` | 堆叠缩略图（3 张封顶、重叠扇形、✕ 删除、＋ 追加、计数徽标） |
| 预览 | `Image.PreviewGroup` + `toolbarRender`（切换/缩放/删除） |
| 新增 `ConfigToolbar.tsx` | chips（比例·分辨率/风格/色调/质感/预设/目标模型）+ 各 Popover；读写 configStore |
| `PresetCards` | 内容改为预设 chip 的 Popover 卡片流（套用逻辑不变） |
| 删除 | `PurposeTag.tsx` 及全部用途选择逻辑；`SuggestionCard.tsx` |

配置状态仍存 `configStore`（store 基本不动，`queueDraftText` 等保留）。

## 5. 发送时序与错误处理

```
点击发送（有文字或有图）
  ① 逐张 POST /api/uploads（purpose=analyze）
     - 422/网络失败 → 该张标红，可移除或单独重试；其余正常发送
     - 503 分析失败 → 重试 1 次；仍失败 → 该张改发 purpose=reference 重传
       （后端已支持：跳过分析直接存盘返回 image_id），降级为"仅图片无描述"继续发送
  ② 收集 {id, description}[]
  ③ POST /api/chat（dialogue + image_description 组合 + 配置）→ SSE 流式渲染
无文字且无图 → 发送按钮禁用
```

## 6. 测试

- 后端：ALLOWED_RATIOS 扩展的 schema 测试（新比例通过、旧非法值仍拒绝）
- 前端：`npm run build` 通过 + 手动验收清单：
  - 堆叠展示/✕ 删除/＋ 追加/3 张封顶
  - 预览切换/缩放/预览内删除
  - 选图不触发网络请求（DevTools 验证），发送时才见 uploads 请求
  - 上传失败标红/移除/重试；分析失败降级
  - 悬浮框选比例/分辨率/风格/色调/质感/预设套用；目标模型切换
  - 历史会话回放正常（无用途标签）
