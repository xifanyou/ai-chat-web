<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore } from '../stores/session'
import { useRequestStore } from '../stores/request'
import { formatSessionTime } from '../utils/time'

const router = useRouter()
const sessionStore = useSessionStore()
const requestStore = useRequestStore()

const keyword = ref('')

const visibleSessions = computed(() => {
  const list = sessionStore.sortedSessions
  const key = keyword.value.trim().toLowerCase()

  if (!key) return list

  return list.filter(session => {
    const inTitle = session.title.toLowerCase().includes(key)
    const inMessage = session.messages.some(message =>
      message.content.toLowerCase().includes(key)
    )
    return inTitle || inMessage
  })
})

function createAndEnter() {
  const id = sessionStore.createSession()
  router.push(`/chat/${id}`)
}

function enterSession(id: string) {
  sessionStore.selectSession(id)
  router.push(`/chat/${id}`)
}

function deleteSession(id: string, event: MouseEvent) {
  event.stopPropagation()

  if (!window.confirm('确定删除这个会话吗？删除后无法恢复。')) return

  requestStore.abortSession(id)
  sessionStore.deleteSession(id)
}

/** 最近一条消息作为摘要预览 */
function preview(messages: { content: string }[]): string {
  const last = [...messages].reverse().find(item => item.content.trim())
  if (!last) return '还没有消息'
  return last.content.replace(/\s+/g, ' ').slice(0, 60)
}
</script>

<template>
  <div class="chat-list-page">
    <header class="chat-list-header">
      <div class="brand">
        <div class="logo">✦</div>
        <div>
          <h1>AI 对话</h1>
          <p>共 {{ sessionStore.sessions.length }} 个会话</p>
        </div>
      </div>

      <button class="new-session-btn" @click="createAndEnter">
        + 新建会话
      </button>
    </header>

    <main class="session-list">
      <div v-if="sessionStore.sessions.length > 0" class="search-box">
        <input
          v-model="keyword"
          type="search"
          placeholder="搜索会话标题或内容"
        />
      </div>

      <div v-if="sessionStore.sessions.length === 0" class="empty-state">
        <div class="empty-icon">💬</div>
        <p>还没有会话</p>
        <span>新建一个会话，开始和 AI 聊天</span>
        <button @click="createAndEnter">开始新对话</button>
      </div>

      <p v-else-if="visibleSessions.length === 0" class="no-result">
        没有匹配「{{ keyword }}」的会话
      </p>

      <ul v-else class="session-items">
        <li
          v-for="session in visibleSessions"
          :key="session.id"
          class="session-item"
          @click="enterSession(session.id)"
        >
          <div class="session-info">
            <div class="session-title">{{ session.title }}</div>
            <div class="session-preview">{{ preview(session.messages) }}</div>
            <div class="session-meta">
              <span>{{ formatSessionTime(session.createdAt) }} 创建</span>
              <span>·</span>
              <span>{{ formatSessionTime(session.updatedAt) }} 更新</span>
              <span>·</span>
              <span>{{ session.messages.length }} 条消息</span>
            </div>
          </div>

          <button
            class="delete-btn"
            title="删除会话"
            @click="deleteSession(session.id, $event)"
          >
            ×
          </button>
        </li>
      </ul>
    </main>
  </div>
</template>

<style scoped>
.chat-list-page {
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--color-bg);
}

.chat-list-header {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px max(16px, calc((100vw - 760px) / 2));
  border-bottom: 1px solid var(--color-border);
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(8px);
}

.brand {
  display: flex;
  gap: 12px;
  align-items: center;
  min-width: 0;
}

.logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: #eff6ff;
  color: var(--color-primary);
  font-size: 18px;
}

.chat-list-header h1 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}

.chat-list-header p {
  margin: 2px 0 0;
  color: var(--color-text-muted);
  font-size: 12px;
}

.new-session-btn {
  flex-shrink: 0;
  padding: 9px 14px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: #fff;
  font-size: 13px;
  cursor: pointer;
}

.new-session-btn:hover {
  background: var(--color-primary-hover);
}

.session-list {
  max-width: 760px;
  margin: 0 auto;
  padding: 16px;
}

.search-box {
  margin-bottom: 14px;
}

.search-box input {
  width: 100%;
  padding: 10px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 13px;
  outline: none;
}

.search-box input:focus {
  border-color: var(--color-primary);
}

.session-items {
  margin: 0;
  padding: 0;
  list-style: none;
}

.session-item {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 14px 16px;
  margin-bottom: 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s, transform 0.2s;
}

.session-item:hover {
  border-color: #bfdbfe;
  box-shadow: var(--shadow-md);
  transform: translateY(-1px);
}

.session-info {
  min-width: 0;
  flex: 1;
}

.session-title {
  overflow: hidden;
  color: var(--color-text);
  font-size: 15px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-preview {
  margin-top: 4px;
  overflow: hidden;
  color: var(--color-text-secondary);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-meta {
  display: flex;
  gap: 6px;
  margin-top: 6px;
  color: var(--color-text-muted);
  font-size: 11px;
}

.delete-btn {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.delete-btn:hover {
  background: var(--color-danger-bg);
  color: var(--color-danger);
}

.empty-state {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  padding: 100px 20px;
  color: var(--color-text-secondary);
  font-size: 13px;
  text-align: center;
}

.empty-icon {
  margin-bottom: 8px;
  font-size: 34px;
}

.empty-state p {
  margin: 0;
  color: var(--color-text);
  font-size: 16px;
  font-weight: 500;
}

.empty-state span {
  color: var(--color-text-muted);
}

.empty-state button {
  margin-top: 16px;
  padding: 10px 18px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: #fff;
  cursor: pointer;
}

.no-result {
  padding: 60px 0;
  color: var(--color-text-muted);
  font-size: 13px;
  text-align: center;
}

@media (max-width: 640px) {
  .chat-list-header {
    padding: 12px;
  }

  .session-list {
    padding: 12px;
  }

  .session-item {
    padding: 12px;
  }

  .session-meta {
    flex-wrap: wrap;
  }
}
</style>
