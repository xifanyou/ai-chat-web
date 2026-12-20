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
    <div class="page-blob" aria-hidden="true" />

    <header class="chat-list-header">
      <div class="brand">
        <div class="logo">✦</div>
        <div class="brand-text">
          <h1>AI 对话</h1>
          <p>{{ sessionStore.sessions.length }} 个会话</p>
        </div>
      </div>

      <button class="new-session-btn" @click="createAndEnter">
        <span>+</span> 新建会话
      </button>
    </header>

    <main class="session-list">
      <div v-if="sessionStore.sessions.length > 0" class="search-box">
        <span class="search-ico">⌕</span>
        <input
          v-model="keyword"
          type="search"
          placeholder="搜索会话标题或内容"
        />
        <button
          v-if="keyword"
          class="search-clear"
          @click="keyword = ''"
        >
          ×
        </button>
      </div>

      <div v-if="sessionStore.sessions.length === 0" class="empty-state">
        <div class="empty-orb">✦</div>
        <h2>还没有会话</h2>
        <p>新建一个会话，开始和 AI 聊天</p>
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
          <div class="item-mark">✦</div>

          <div class="session-info">
            <div class="session-title">{{ session.title }}</div>
            <div class="session-preview">{{ preview(session.messages) }}</div>
            <div class="session-meta">
              <span>{{ formatSessionTime(session.updatedAt) }}</span>
              <i class="dot" />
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
          <span class="go-arrow">→</span>
        </li>
      </ul>
    </main>
  </div>
</template>

<style scoped>
.chat-list-page {
  position: relative;
  min-height: 100vh;
  min-height: 100dvh;
  overflow: hidden;
  background: var(--color-bg);
}

/* 顶部一层极淡的品牌光晕，避免整页死板 */
.page-blob {
  position: fixed;
  top: -280px;
  left: 50%;
  width: 900px;
  height: 520px;
  border-radius: 50%;
  background: radial-gradient(
    closest-side,
    rgba(124, 92, 245, 0.16) 0%,
    rgba(85, 104, 240, 0.06) 52%,
    transparent 78%
  );
  pointer-events: none;
  transform: translateX(-50%);
}

.chat-list-header {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  max-width: 840px;
  margin: 0 auto;
  padding: 26px 20px 18px;
}

.brand {
  display: flex;
  gap: 12px;
  align-items: center;
  min-width: 0;
}

.logo {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  background: var(--gradient-orb);
  box-shadow: 0 10px 22px rgba(85, 104, 240, 0.28);
  color: #fff;
  font-size: 18px;
}

.chat-list-header h1 {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.chat-list-header p {
  margin: 2px 0 0;
  color: var(--color-text-muted);
  font-size: 12px;
}

.new-session-btn {
  display: inline-flex;
  flex-shrink: 0;
  gap: 4px;
  align-items: center;
  padding: 10px 16px;
  border: none;
  border-radius: 12px;
  background: var(--gradient-brand);
  box-shadow: 0 8px 20px rgba(85, 104, 240, 0.26);
  color: #fff;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.2s;
}

.new-session-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 10px 24px rgba(85, 104, 240, 0.32);
}

.session-list {
  position: relative;
  z-index: 1;
  max-width: 840px;
  margin: 0 auto;
  padding: 4px 20px 48px;
}

.search-box {
  position: relative;
  display: flex;
  align-items: center;
  margin-bottom: 16px;
  padding: 0 14px;
  border: 1px solid var(--color-border);
  border-radius: 14px;
  background: var(--color-surface);
  box-shadow: var(--shadow-xs);
  transition: border-color 0.2s, box-shadow 0.2s;
}

.search-box:focus-within {
  border-color: #c3cbfb;
  box-shadow: 0 0 0 4px rgba(85, 104, 240, 0.09);
}

.search-ico {
  color: var(--color-text-muted);
  font-size: 15px;
}

.search-box input {
  flex: 1;
  padding: 11px 10px;
  border: none;
  background: transparent;
  color: var(--color-text);
  font-size: 13.5px;
  outline: none;
}

.search-box input::placeholder {
  color: #a9b0bf;
}

.search-clear {
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 50%;
  background: #f2f4f8;
  color: var(--color-text-muted);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.session-items {
  margin: 0;
  padding: 0;
  list-style: none;
}

.session-item {
  position: relative;
  display: flex;
  gap: 14px;
  align-items: center;
  padding: 15px 16px;
  margin-bottom: 10px;
  border: 1px solid var(--color-border);
  border-radius: 16px;
  background: var(--color-surface);
  box-shadow: var(--shadow-xs);
  cursor: pointer;
  transition: transform 0.18s, box-shadow 0.2s, border-color 0.2s;
}

.session-item:hover {
  border-color: #d6dcfb;
  box-shadow: var(--shadow-md);
  transform: translateY(-2px);
}

.item-mark {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: linear-gradient(135deg, #eef1ff 0%, #f3edff 100%);
  color: var(--color-primary);
  font-size: 15px;
}

.session-info {
  min-width: 0;
  flex: 1;
}

.session-title {
  overflow: hidden;
  color: var(--color-text);
  font-size: 14.5px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-preview {
  margin-top: 3px;
  overflow: hidden;
  color: var(--color-text-secondary);
  font-size: 12.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-meta {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 7px;
  color: var(--color-text-muted);
  font-size: 11px;
}

.dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #d3d8e2;
}

.delete-btn {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: #c2c8d4;
  font-size: 17px;
  line-height: 1;
  opacity: 0;
  cursor: pointer;
  transition: opacity 0.16s, background 0.16s, color 0.16s;
}

.session-item:hover .delete-btn {
  opacity: 1;
}

.delete-btn:hover {
  background: #fee4e2;
  color: var(--color-danger);
}

.go-arrow {
  color: var(--color-primary);
  font-size: 15px;
  opacity: 0;
  transform: translateX(-4px);
  transition: opacity 0.2s, transform 0.2s;
}

.session-item:hover .go-arrow {
  opacity: 1;
  transform: translateX(0);
}

.empty-state {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  padding: 14vh 20px 0;
  text-align: center;
}

.empty-orb {
  display: grid;
  place-items: center;
  width: 62px;
  height: 62px;
  border-radius: 21px;
  background: var(--gradient-orb);
  box-shadow: 0 16px 32px rgba(85, 104, 240, 0.28);
  color: #fff;
  font-size: 24px;
}

.empty-state h2 {
  margin: 20px 0 0;
  font-size: 19px;
  font-weight: 600;
}

.empty-state p {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13.5px;
}

.empty-state button {
  margin-top: 20px;
  padding: 11px 22px;
  border: none;
  border-radius: 999px;
  background: var(--gradient-brand);
  box-shadow: 0 10px 22px rgba(85, 104, 240, 0.28);
  color: #fff;
  font-size: 13.5px;
  cursor: pointer;
  transition: transform 0.15s;
}

.empty-state button:hover {
  transform: translateY(-1px);
}

.no-result {
  padding: 60px 0;
  color: var(--color-text-muted);
  font-size: 13px;
  text-align: center;
}

@media (max-width: 640px) {
  .chat-list-header {
    padding: 18px 14px 12px;
  }

  .session-list {
    padding: 4px 14px 32px;
  }

  .session-item {
    padding: 13px 14px;
    border-radius: 14px;
  }

  .new-session-btn {
    padding: 9px 13px;
    font-size: 13px;
  }

  .go-arrow {
    display: none;
  }

  .delete-btn {
    opacity: 1;
  }
}
</style>
