# AI 开发过程记录

> 记录本次「AI 聊天页面」的开发过程：每轮使用的 Prompt、AI 给出的关键结论、人工判断与修改、以及验证结果。
> 技术栈：Bun + Vite + Vue 3 + TypeScript + Pinia + Vue Router。

## 0. 需求拆解

### 人工处理

拿到题目后先自己列硬性要求，作为后续校验 AI 输出的清单：

- Bun 作包管理 + Vite 打包，Vue 3 技术栈
- 会话列表：主题、时间、新建、进入
- 会话页：历史内容、SSE 流式、自动滚动、停止生成、失败重试
- 多环境配置；PC + H5 适配
- Mock SSE 与真实接口可切换；API Key 不进仓库
- README + AI 开发记录

### 验收清单之外自己补的点

- 中文输入法下回车不能误发送
- 切换会话时不能把上一个会话的流写到当前会话
- 手机用局域网 IP 访问时 `crypto.randomUUID` 不可用
- 删除会话后如果正停留在该会话，要回到列表

## 1. 技术方案确认

### Prompt

```text
我要用 Bun + Vite + Vue 3 + Pinia + Vue Router 做一个 AI 流式聊天页面，要求 SSE 流式输出、
停止生成、失败重试、会话列表与历史消息。请判断用 EventSource 还是 fetch + ReadableStream，
并说明 AbortController、会话切换、持久化分别要注意什么。
```

### AI 输出摘要

- 推荐 `fetch + ReadableStream`：EventSource 只支持 GET、不能自定义请求头、无法中断；
- 用 `AbortController` 实现真正的停止；
- 每个会话维护独立控制器，切换会话时终止旧请求；
- 会话与消息放 Pinia，用 `localStorage` 持久化。

### 人工结论

采纳。补充一点：AbortError 不能当业务错误处理，否则用户点停止会看到红色报错。

## 2. 工程初始化

### 人工处理

- 手写 `package.json`、`vite.config.ts`、`tsconfig.json`、`index.html`；
- `vite.config.ts` 用 `loadEnv` 读 mode，`base` 支持 `VITE_BASE_PATH`，并配好 `@` 别名与 `/api` 代理；
- `.env.development` 只放无密钥的默认值（Mock 开启），`.env.local`、`.env.*.local` 加入 `.gitignore`；
- 补 `src/env.d.ts` 声明 `import.meta.env` 的自定义字段，让类型检查覆盖环境变量。

## 3. 状态管理与路由

### Prompt

```text
请给出 Vue Router 路由、Pinia 会话 store、消息类型定义和 localStorage 持久化配置，
需要支持新建会话、切换会话、删除会话、追加消息、更新消息。
```

### 人工修改

- 消息状态细分为 `streaming / done / stopped / error`，比 AI 给的 `idle/done` 更能表达「已停止」；
- 首条用户消息自动生成会话标题（截断 20 字）；
- 增加 `finalizeStreaming`：停止、切走、离开页面时统一把「生成中」落定，避免永久 loading；
- 列表按 `updatedAt` 排序（getter `sortedSessions`），而不是按创建顺序。

## 4. Mock SSE 服务

### Prompt

```text
写一个本地 Express SSE Mock 服务，模拟分片返回文本、模拟 500 错误，并在客户端断开时清理定时器。
```

### 人工修改（含一个真实 bug 的排查）

- 统一按方舟/OpenAI 兼容格式返回 `data: {"choices":[{"delta":{"content":"..."}}]}`，前端不需要为 Mock 单独写解析分支；
- `simulateError` 直接返回 500 JSON，前端能走统一的错误分支，而不是靠 `event: error` 曲线实现；
- **踩坑**：最初监听 `req.on('close')` 清理定时器，在 Node 22 下请求体读完就会触发，导致流刚开始就被 `res.end()`，前端一个 chunk 都收不到。改成监听 `res.on('close')` 后正常。
  验证方式：用脚本直接 POST 接口，修复前 `chunks = 0`，修复后 `chunks = 61, done = true`。

## 5. 流式请求封装

### Prompt

```text
请封装 fetch + ReadableStream 的 SSE 请求，支持 AbortSignal、增量回调、完成回调和错误回调，
并处理分片截断、[DONE]、非 200 响应、网络错误。
```

### 人工修改

- 按空行切事件块，保留 buffer 里最后一段不完整数据；流结束再补处理一次残余 buffer；
- 多行 `data:` 用换行拼接，`data:` 后的单个空格要剥掉；
- 支持 `event: error` 事件；
- 非 200 时读取响应体里的 `error.message`，而不是只显示状态码；
- `TypeError`（网络层失败）统一转成中文提示「网络异常：无法连接服务…」，否则用户看到的是 `Failed to fetch`；
- 新增 `toApiMessages()`：过滤空内容和失败消息，保证占位气泡不会被当成上下文发给模型。

## 6. 对话页交互

### Prompt

```text
请实现对话页：消息气泡、流式光标、停止生成、失败重试、自动滚动（用户上滑时不打扰）、
移动端抽屉式会话列表、输入框回车发送。
```

### 人工修改（逐个排掉的问题）

- AI 一开始把 `selectSession` 写在 `computed` getter 里（渲染期产生副作用），改为 `watch(route.params.sessionId, { immediate: true })`；
- 发送时把「刚 push 进去的空占位消息」也算进上下文，会因为空 assistant 消息报错，改为用 `toApiMessages` 过滤；
- 重试时把用户消息重复拼了一次（`slice(0, index)` 本来就包含它），改为只取失败回答之前的上下文；
- 回车发送加 `event.isComposing` 判断，中文输入法选词时不会误发；`Shift + Enter` 换行；
- 自动滚动改为监听「最后一条消息的内容长度 + 状态」，而不是只监听消息数量，流式增长时才能跟随；
- 停止后消息标记为 `stopped`，展示「已停止生成 · 重新生成」，比直接置为 `done` 更清晰；
- 错误态隐藏空气泡（只有错误提示条），避免出现一个空白白色气泡。

## 7. 响应式与 H5 细节

### 人工修改

- ≥768px：左侧 280px 会话栏；<768px：抽屉 + 遮罩，头部出现汉堡按钮；
- 高度用 `100dvh`，输入区加 `env(safe-area-inset-bottom)`；
- `crypto.randomUUID` 在非安全上下文（手机通过 `http://192.168.x.x` 访问）不存在，`src/utils/id.ts` 用 `getRandomValues` 降级，再兜底时间戳 + 随机数；
- 触屏设备没有 hover，删除按钮常显（`@media (hover: none)`）。

## 8. 自测记录

环境：Windows 11 / Bun 1.5.0 / Node 22 / Vite 6，Mock 模式。

| 用例 | 结果 | 说明 |
| --- | --- | --- |
| `bun install` | ✅ | 依赖安装成功 |
| `bun run type-check` | ✅ | vue-tsc 无报错 |
| `bun run build` | ✅ | 构建成功，主包 gzip ≈ 44 KB |
| `bun run mock` + `bun run dev` | ✅ | 3000 / 5173 正常，`GET /api/health` 返回 `{ok:true}` |
| 新建会话并进入 | ✅ | 路由到 `/chat/:id`，标题为「新会话」 |
| 发送消息，SSE 流式输出 | ✅ | 逐段追加，光标闪烁，首包约 300ms |
| 会话标题自动生成 | ✅ | 首条消息截断为标题，列表与头部同步 |
| 停止生成 | ✅ | 内容保留，标记「已停止生成」，按钮即时切回「发送」 |
| 重新生成（停止后） | ✅ | 从同一处重新请求，内容覆盖为完整回答 |
| Mock 端口停掉后发送 | ✅ | 展示「网络异常…」与「重试」按钮 |
| 重启服务后点击重试 | ✅ | 错误条消失，正常输出完整回答 |
| 刷新页面后历史消息 | ✅ | localStorage 恢复会话、消息与当前会话 |
| 会话列表检索 | ✅ | 命中标题/内容；无结果时给出提示 |
| 移动端布局（宽 588px） | ✅ | 侧边栏收起为抽屉，输入区、安全区正常 |
| 桌面宽屏布局（1440×900） | ✅ | 左侧 280px 会话栏，消息区与输入区居中，不贴边 |
| 删除会话 | ✅ | 二次确认；删除当前会话时回到列表 |
| 切换会话终止旧请求 | ✅ | 通过 `AbortController` 断开，旧会话消息落定为「已停止生成」 |

未覆盖 / 未验证：

- 真实方舟接口（需要可用的 API Key 与接入点，未在本地联调）；
- Safari / iOS 真机上的滚动与安全区表现（按 CSS 规则处理，未上真机）。

## 9. 交付前检查

- [x] 仓库无任何密钥，只有 `.env.development`（Mock 默认值）与 `.env.example`
- [x] README 覆盖运行方式、环境要求、目录结构、Mock/真实接口切换
- [x] 提交历史按功能点拆分，便于查看开发过程
- [ ] 推送公开仓库（由提交人执行）
