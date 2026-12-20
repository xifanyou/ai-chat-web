export type MessageRole = 'user' | 'assistant'

/**
 * sending  用户消息刚提交
 * streaming 助手消息正在流式输出
 * done     正常结束
 * stopped  用户主动停止生成
 * error    请求失败，可重试
 */
export type MessageStatus =
  | 'sending'
  | 'streaming'
  | 'done'
  | 'stopped'
  | 'error'

export interface ChatMessage {
  id: string
  role: MessageRole
  content: string
  status: MessageStatus
  error?: string
  createdAt: number
}

export interface ChatSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: ChatMessage[]
}
