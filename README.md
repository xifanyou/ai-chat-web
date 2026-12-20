# AI Chat Web

基于 **Bun + Vite + Vue 3 + TypeScript + Pinia + Vue Router** 实现的 AI 流式对话页面，适配 PC 与移动端 H5。

- 会话列表：标题、创建/更新时间、消息条数、最近一条消息预览、关键词搜索、新建、删除
- 会话详情：历史消息展示、SSE 流式输出、自动滚动、停止生成、失败重试
- 多环境：`.env.development` / `.env.production` / `.env.local` 分别控制 Mock 与真实接口
- 密钥安全：API Key 只从本地环境变量读取，`.env.local` 已被 git 忽略，仓库中不含任何密钥

## 环境要求

| 依赖 | 版本 | 说明 |
| --- | --- | --- |
| Bun | ≥ 1.0 | 包管理与运行脚本 |
| Node.js | ≥ 18 | 运行本地 Mock SSE 服务（`bun run mock` 内部用 node 执行） |

## 快速开始

```bash
# 1. 安装依赖
bun install

# 2. 启动本地 Mock SSE 服务（终端 A，端口 3000）
bun run mock

# 3. 启动前端（终端 B，端口 5173）
bun run dev
```

打开 http://localhost:5173 即可使用，默认走 Mock 服务，无需任何 Key。

其他命令：

```bash
bun run type-check   # vue-tsc 类型检查
bun run build        # 生产构建，产物在 dist/
bun run preview      # 本地预览构建产物（端口 4173）
```

> 手机调试：`bun run dev` 已开启 `host: true`，同一局域网下用手机访问终端里打印的 `Network` 地址即可。注意 Mock 服务同样需要手机能访问（把 `.env.local` 里的 `VITE_API_BASE_URL` 改为电脑局域网 IP）。

## 目录结构

```text
.
├── mock/
│   └── sse-server.mjs          # 本地 Mock SSE 服务（Express）
├── src/
│   ├── api/
│   │   └── chat.ts             # fetch + ReadableStream 流式请求封装、SSE 解析
│   ├── components/
│   │   └── SessionSidebar.vue  # PC 侧边栏 / H5 抽屉复用的会话列表
│   ├── router/
│   │   └── index.ts            # 路由：/chat-list、/chat/:sessionId
│   ├── stores/
│   │   ├── index.ts            # Pinia 实例 + 持久化插件
│   │   ├── request.ts          # 按会话管理 AbortController
│   │   └── session.ts          # 会话与消息状态（含 localStorage 持久化）
│   ├── styles/
│   │   └── global.css          # CSS 变量与全局样式
│   ├── types/
│   │   └── chat.ts             # ChatSession / ChatMessage 类型
│   ├── utils/
│   │   ├── id.ts               # 安全的随机 ID（兼容非安全上下文）
│   │   └── time.ts             # 时间格式化
│   ├── views/
│   │   ├── ChatList.vue        # 会话列表页
│   │   └── ChatDetail.vue      # AI 对话页
│   ├── App.vue
│   ├── env.d.ts
│   └── main.ts
├── .env.development            # 开发环境默认配置（Mock 开启，不含密钥）
├── .env.example                # 环境变量模板
├── AI_DEV_LOG.md               # AI 辅助开发过程记录
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## 环境变量

复制 `.env.example` 为 `.env.local`（该文件不会提交到仓库），按需修改：

| 变量 | 说明 |
| --- | --- |
| `VITE_USE_MOCK` | `true` 走本地 Mock SSE 服务；`false` 走火山方舟真实接口 |
| `VITE_API_BASE_URL` | Mock 服务地址，默认 `http://localhost:3000`；同源部署可留空走 Vite 代理 |
| `VITE_ARK_API_URL` | 方舟 Chat 接口，默认 `https://ark.cn-beijing.volces.com/api/v3/chat/completions` |
| `VITE_ARK_MODEL` | 方舟推理接入点 ID 或模型 ID（如 `ep-2024xxxxxx-xxxxx`） |
| `VITE_ARK_API_KEY` | 方舟 API Key，仅本地调试填写 |
| `VITE_BASE_PATH` | 部署到子路径时使用，默认 `/` |

## 切换到真实接口

1. 在火山方舟控制台创建推理接入点，拿到 **接入点 ID** 和 **API Key**；
2. 新建 `.env.local`：

   ```env
   VITE_USE_MOCK=false
   VITE_ARK_API_URL=https://ark.cn-beijing.volces.com/api/v3/chat/completions
   VITE_ARK_MODEL=ep-20240101xxxxxx-xxxxx
   VITE_ARK_API_KEY=你的 Key
   ```

3. 重新执行 `bun run dev`（Vite 只在启动时读取环境变量）。

请求体已经按 OpenAI 兼容格式组织（`model` / `messages` / `stream: true`），返回的 `data: {...}` 分片按 `choices[0].delta.content` 解析，和方舟 Chat API 的流式响应一致。如果形式有变化，只需要改 `src/api/chat.ts` 里的 `extractDelta`。

**关于密钥**：`VITE_` 前缀的变量会被打进前端产物，因此 Key 只适合本地联调。生产环境应当把请求转发到自己的后端（后端持有 Key），前端只请求自己的服务；把 `VITE_USE_MOCK` 设为 `false`、`VITE_ARK_API_URL` 指向该后端即可，其余代码不用改。

## 实现要点

### 为什么用 fetch + ReadableStream，而不是 EventSource

- `EventSource` 只支持 GET，无法携带请求体，也不能自定义 `Authorization` 头，方舟接口需要鉴权；
- `EventSource` 无法被主动中断，而「停止生成」必须真正断开连接；
- `fetch` + `response.body.getReader()` 可以逐块读取 SSE，并用 `AbortController` 精确取消。

### SSE 解析

按空行切分事件块，处理 `data:` 多行拼接、`event: error` 错误事件和 `[DONE]` 结束标记，同时保留最后一段未完成的数据，避免分片被截断导致 JSON 解析失败。

### 停止生成 / 切换会话

每个会话持有独立的 `AbortController`（`src/stores/request.ts`）。点击停止、切换会话、离开页面都会 `abort()`，并把仍在生成中的消息状态落定为「已停止生成」，不会留下永久 loading 的气泡，也不会把 A 会话的流写入 B 会话。

### 失败重试

请求失败时消息进入 `error` 状态并展示原因，点击「重试」会用**这条失败回答之前的上下文**重新请求，不会重复追加用户消息。

### 自动滚动

只有当用户距离底部小于 80px 时才自动跟随流式输出；用户主动上滑查看历史时不会被强制拉回底部，此时出现「回到底部」按钮。

### 移动端适配

- 桌面端左侧固定 280px 会话栏，`max-width: 768px` 以下改为抽屉 + 遮罩；
- 输入区使用 `env(safe-area-inset-bottom)` 适配 iPhone 底部安全区，高度使用 `100dvh` 适配移动端浏览器地址栏；
- 输入框回车发送做了 IME 判断（中文输入法选词时回车不会误发），`Shift + Enter` 换行；
- `crypto.randomUUID` 在非 HTTPS 上下文（手机局域网 http 访问）不可用，`src/utils/id.ts` 做了降级。

### 数据存储

当前没有后端，会话与消息通过 `pinia-plugin-persistedstate` 存在浏览器 `localStorage`（key：`ai-chat-sessions`），刷新后仍然保留。

## Mock 服务说明

`mock/sse-server.mjs` 提供两个接口：

| 接口 | 说明 |
| --- | --- |
| `GET /api/health` | 健康检查 |
| `POST /api/chat/stream` | 返回 `text/event-stream`，每 40ms 推送一小段文本，最后发送 `data: [DONE]` |

`POST /api/chat/stream` 支持 `simulateError: true`，直接返回 500 JSON 错误。前端在 Mock 模式下会在输入框右侧显示「模拟失败」开关，勾选后发一条消息即可看到失败与重试的完整链路。

## 已知限制

- 消息以纯文本渲染，未接入 Markdown / 代码高亮；
- 单浏览器本地存储，多端之间不同步，也没有账号体系；
- 没有做消息长度与历史裁剪，超长会话会整体作为上下文发送；
- Mock 服务仅用于本地开发，不应部署到生产环境。
