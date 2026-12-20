import type { ChatMessage } from '../types/chat'

/** 是否使用本地 Mock 服务，由环境变量控制，见 README「切换真实接口」 */
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true'

export interface StreamChatOptions {
  /** 会话历史，内部会过滤掉空消息与失败消息 */
  messages: ChatMessage[]
  /** Mock 模式下模拟一次服务端错误，用于演示失败重试 */
  simulateError?: boolean
  signal: AbortSignal
  onDelta: (delta: string) => void
  onDone: () => void
  onError: (error: Error) => void
}

interface StreamPayload {
  choices?: Array<{
    delta?: {
      content?: string
    }
  }>
}

/**
 * 只把「有真实内容」的消息交给模型：
 * 过滤掉空内容、生成失败以及仍在流式输出中的占位消息。
 */
export function toApiMessages(messages: ChatMessage[]) {
  return messages
    .filter(
      message =>
        message.content.trim().length > 0 && message.status !== 'error'
    )
    .map(message => ({
      role: message.role,
      content: message.content
    }))
}

/** 解析单个 SSE 事件块，返回事件名与数据体 */
function parseSSEBlock(block: string): { event: string; data: string } {
  let event = 'message'
  const dataLines: string[] = []

  for (const rawLine of block.split('\n')) {
    const line = rawLine.replace(/\r$/, '')

    if (line.startsWith('event:')) {
      event = line.slice(6).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).replace(/^ /, ''))
    }
  }

  return { event, data: dataLines.join('\n') }
}

/** 从一条 SSE 数据里取出增量文本，[DONE] 表示结束 */
function extractDelta(data: string): { delta: string; done: boolean } {
  if (data === '[DONE]') return { delta: '', done: true }
  if (!data) return { delta: '', done: false }

  try {
    const payload = JSON.parse(data) as StreamPayload
    return {
      delta: payload.choices?.[0]?.delta?.content ?? '',
      done: false
    }
  } catch {
    // 非法 JSON 片段直接忽略，避免整条流中断
    return { delta: '', done: false }
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const text = await response.text()
    if (!text) return `请求失败：HTTP ${response.status}`

    try {
      const json = JSON.parse(text) as {
        error?: { message?: string }
        message?: string
      }
      const message = json.error?.message || json.message
      if (message) return message
    } catch {
      // 非 JSON，直接截断展示
    }

    return text.slice(0, 200)
  } catch {
    return `请求失败：HTTP ${response.status}`
  }
}

/**
 * 发起流式对话请求。
 * 使用 fetch + ReadableStream 而不是 EventSource：
 * 1. EventSource 不支持 POST 和自定义请求头（火山方舟需要 Authorization）；
 * 2. AbortController 无法终止 EventSource，而「停止生成」必须真正断开连接。
 */
export async function streamChat(options: StreamChatOptions): Promise<void> {
  const { messages, simulateError = false, signal, onDelta, onDone, onError } =
    options

  const url = USE_MOCK
    ? `${import.meta.env.VITE_API_BASE_URL || ''}/api/chat/stream`
    : import.meta.env.VITE_ARK_API_URL

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream'
  }

  if (!USE_MOCK) {
    const apiKey = import.meta.env.VITE_ARK_API_KEY

    // 密钥只从环境变量读取，任何情况下都不写进源码
    if (!apiKey) {
      onError(new Error('未配置 VITE_ARK_API_KEY，请检查本地 .env.local'))
      return
    }

    headers.Authorization = `Bearer ${apiKey}`
  }

  const body = {
    model: import.meta.env.VITE_ARK_MODEL || 'your-model-id',
    stream: true,
    messages: toApiMessages(messages),
    ...(USE_MOCK ? { simulateError } : {})
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify(body)
    })

    if (!response.ok) {
      throw new Error(await readErrorMessage(response))
    }

    if (!response.body) {
      throw new Error('当前浏览器不支持流式读取响应')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let finished = false

    while (!finished) {
      const { done, value } = await reader.read()

      if (done) break

      buffer += decoder.decode(value, { stream: true })

      // SSE 以空行分隔事件，保留最后一段不完整的数据
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() ?? ''

      for (const block of blocks) {
        const { event, data } = parseSSEBlock(block)

        if (!data) continue

        if (event === 'error') {
          let message = '服务端返回错误'
          try {
            message =
              (JSON.parse(data) as { message?: string }).message ?? message
          } catch {
            // 保持默认文案
          }
          throw new Error(message)
        }

        const result = extractDelta(data)
        if (result.done) {
          finished = true
          break
        }
        if (result.delta) onDelta(result.delta)
      }
    }

    // 处理服务端直接断开、最后一段没有以空行结尾的情况
    if (!finished && buffer.trim()) {
      const { data } = parseSSEBlock(buffer)
      const result = extractDelta(data)
      if (result.delta) onDelta(result.delta)
    }

    reader.cancel().catch(() => undefined)
    onDone()
  } catch (error) {
    // 用户主动停止属于正常流程，不进入错误态
    if ((error as Error)?.name === 'AbortError') return

    if (!(error instanceof Error)) {
      onError(new Error('请求失败，请稍后重试'))
      return
    }

    // fetch 在网络层失败时抛 TypeError，文案对用户没有意义，统一成中文提示
    if (error.name === 'TypeError') {
      onError(new Error('网络异常：无法连接服务，请检查接口地址或 Mock 服务是否启动'))
      return
    }

    onError(error)
  }
}
