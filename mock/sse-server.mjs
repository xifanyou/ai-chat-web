/**
 * 本地 Mock SSE 服务
 * 启动：bun run mock（或 node mock/sse-server.mjs）
 * 默认地址：http://localhost:3000
 *
 * 接口：
 *   GET  /api/health       健康检查
 *   POST /api/chat/stream  流式对话，返回 text/event-stream
 *     body: { messages: [{ role, content }], simulateError?: boolean }
 *     simulateError = true 时直接返回 500，用于验证前端「失败重试」
 */
import express from 'express'
import cors from 'cors'

const app = express()
const PORT = Number(process.env.MOCK_PORT || 3000)

app.use(cors())
app.use(express.json({ limit: '1mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, port: PORT })
})

function buildAnswer(messages) {
  const lastUser = [...messages].reverse().find(item => item.role === 'user')
  const question = lastUser?.content?.trim()

  if (!question) return '你好，我是一段用于演示流式输出的模拟回答。'

  return [
    `你说的是：「${question}」。`,
    '',
    '这是一段由本地 Mock 服务逐字返回的模拟内容，用来验证前端的 SSE 流式渲染、自动滚动和停止生成。',
    '',
    '几点说明：',
    '1. 服务端每 40ms 推送一小段文本，前端收到后立即追加到气泡里；',
    '2. 点击「停止生成」会 abort 请求，服务端收到连接关闭后会清理定时器；',
    '3. 勾选「模拟失败」后请求会返回 500，可以验证失败重试链路；',
    '4. 切换到真实接口只需把 VITE_USE_MOCK 改为 false 并配置方舟的 Key 与模型 ID。'
  ].join('\n')
}

app.post('/api/chat/stream', (req, res) => {
  const { messages = [], simulateError = false } = req.body ?? {}

  if (!Array.isArray(messages)) {
    res.status(400).json({ error: { message: 'messages 必须是数组' } })
    return
  }

  // 模拟服务端异常：返回标准 JSON 错误，前端会展示并允许重试
  if (simulateError) {
    res.status(500).json({ error: { message: '模拟的服务端错误（HTTP 500）' } })
    return
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  const answer = buildAnswer(messages)
  const chunks = answer.match(/[\s\S]{1,4}/g) ?? [answer]

  let index = 0
  let closed = false
  let intervalId = null
  let startTimer = null

  const cleanup = () => {
    closed = true
    if (startTimer) clearTimeout(startTimer)
    if (intervalId) clearInterval(intervalId)
    startTimer = null
    intervalId = null
  }

  const sendChunk = () => {
    if (closed) return

    if (index >= chunks.length) {
      res.write('data: [DONE]\n\n')
      cleanup()
      res.end()
      return
    }

    const payload = {
      id: `mock-${Date.now()}`,
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: { content: chunks[index] }, finish_reason: null }]
    }

    res.write(`data: ${JSON.stringify(payload)}\n\n`)
    index += 1
  }

  // 首包稍作延迟，模拟真实模型的首 token 耗时
  startTimer = setTimeout(() => {
    intervalId = setInterval(sendChunk, 40)
  }, 300)

  // 注意：要监听 res 的 close（连接断开 / 响应结束），
  // req 的 close 在请求体读完时就会触发，会把流提前关掉。
  res.on('close', () => {
    cleanup()
    if (!res.writableEnded) res.end()
  })
})

app.listen(PORT, () => {
  console.log(`[mock] SSE server running at http://localhost:${PORT}`)
  console.log(`[mock] POST http://localhost:${PORT}/api/chat/stream`)
})
