import { defineStore } from 'pinia'
import type { ChatMessage, ChatSession } from '../types/chat'
import { uid } from '../utils/id'

interface SessionState {
  sessions: ChatSession[]
  currentSessionId: string | null
}

/** 用首条用户消息生成会话标题 */
function buildTitle(content: string): string {
  const text = content.replace(/\s+/g, ' ').trim()
  if (!text) return '新会话'
  return text.length > 20 ? `${text.slice(0, 20)}…` : text
}

export const useSessionStore = defineStore('session', {
  state: (): SessionState => ({
    sessions: [],
    currentSessionId: null
  }),

  getters: {
    currentSession(state): ChatSession | undefined {
      return state.sessions.find(
        session => session.id === state.currentSessionId
      )
    },

    /** 按最近更新时间倒序，列表页与会话侧边栏共用 */
    sortedSessions(state): ChatSession[] {
      return [...state.sessions].sort((a, b) => b.updatedAt - a.updatedAt)
    }
  },

  actions: {
    getSession(sessionId: string): ChatSession | undefined {
      return this.sessions.find(session => session.id === sessionId)
    },

    createSession(title = '新会话'): string {
      const id = uid()
      const now = Date.now()

      const session: ChatSession = {
        id,
        title,
        createdAt: now,
        updatedAt: now,
        messages: []
      }

      this.sessions.unshift(session)
      this.currentSessionId = id

      return id
    },

    selectSession(sessionId: string) {
      this.currentSessionId = sessionId
    },

    deleteSession(sessionId: string) {
      this.sessions = this.sessions.filter(
        session => session.id !== sessionId
      )

      if (this.currentSessionId === sessionId) {
        this.currentSessionId = this.sortedSessions[0]?.id ?? null
      }
    },

    renameSession(sessionId: string, title: string) {
      const session = this.sessions.find(item => item.id === sessionId)
      if (!session) return

      session.title = title.trim() || session.title
      session.updatedAt = Date.now()
    },

    addMessage(sessionId: string, message: ChatMessage) {
      const session = this.sessions.find(item => item.id === sessionId)
      if (!session) return

      session.messages.push(message)
      session.updatedAt = Date.now()

      if (message.role === 'user' && session.title === '新会话') {
        session.title = buildTitle(message.content)
      }
    },

    updateMessage(
      sessionId: string,
      messageId: string,
      patch: Partial<ChatMessage>
    ) {
      const session = this.sessions.find(item => item.id === sessionId)
      if (!session) return

      const message = session.messages.find(item => item.id === messageId)
      if (!message) return

      Object.assign(message, patch)
      session.updatedAt = Date.now()
    },

    /**
     * 把会话里所有「生成中」的消息落定为指定状态。
     * 用于用户点停止、切换会话、离开页面时收尾，避免留下永久 loading 的气泡。
     */
    finalizeStreaming(sessionId: string, status: 'done' | 'stopped') {
      const session = this.sessions.find(item => item.id === sessionId)
      if (!session) return

      for (const message of session.messages) {
        if (message.status === 'streaming' || message.status === 'sending') {
          message.status = status
        }
      }
    }
  },

  persist: {
    key: 'ai-chat-sessions',
    storage: localStorage,

    /**
     * 刷新 / 重开页面时，上一次没跑完的消息会停在 streaming，
     * 但此时已经没有对应的请求了，恢复出来后要落定为「已停止」，
     * 否则会一直显示光标闪烁且无法再触发停止。
     */
    afterHydrate(context) {
      const store = context.store as unknown as {
        sessions: ChatSession[]
      }

      for (const session of store.sessions) {
        for (const message of session.messages) {
          if (message.status === 'streaming' || message.status === 'sending') {
            message.status = 'stopped'
          }
        }
      }
    }
  }
})
