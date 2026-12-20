<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '../stores/session'
import { useRequestStore } from '../stores/request'
import { formatSessionTime } from '../utils/time'

const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()
const router = useRouter()
const sessionStore = useSessionStore()
const requestStore = useRequestStore()

const activeId = () => String(route.params.sessionId ?? '')

function createSession() {
  const id = sessionStore.createSession()
  router.push(`/chat/${id}`)
  emit('navigate')
}

function enterSession(id: string) {
  if (id === activeId()) {
    emit('navigate')
    return
  }

  sessionStore.selectSession(id)
  router.push(`/chat/${id}`)
  emit('navigate')
}

function deleteSession(id: string, event: MouseEvent) {
  event.stopPropagation()

  if (!window.confirm('确定删除这个会话吗？删除后无法恢复。')) return

  requestStore.abortSession(id)
  sessionStore.deleteSession(id)

  // 删掉的正是当前打开的会话时跳回列表
  if (id === activeId()) {
    router.replace('/chat-list')
  }
}
</script>

<template>
  <aside class="session-sidebar">
    <div class="sidebar-head">
      <button class="new-btn" @click="createSession">
        <span class="plus">+</span> 新建会话
      </button>
      <button
        class="list-btn"
        title="会话列表页"
        @click="router.push('/chat-list')"
      >
        ☰
      </button>
    </div>

    <div class="session-scroll">
      <div
        v-for="session in sessionStore.sortedSessions"
        :key="session.id"
        :class="['session-row', { active: session.id === activeId() }]"
        @click="enterSession(session.id)"
      >
        <div class="session-text">
          <div class="title">{{ session.title }}</div>
          <div class="time">
            {{ formatSessionTime(session.updatedAt) }}
            <span v-if="session.messages.length">
              · {{ session.messages.length }} 条
            </span>
          </div>
        </div>

        <button
          class="delete"
          title="删除会话"
          @click="deleteSession(session.id, $event)"
        >
          ×
        </button>
      </div>

      <div v-if="sessionStore.sessions.length === 0" class="empty">
        还没有会话，点上方新建一个
      </div>
    </div>
  </aside>
</template>

<style scoped>
.session-sidebar {
  display: flex;
  width: var(--sidebar-width);
  height: 100%;
  flex-direction: column;
  border-right: 1px solid var(--color-border);
  background: var(--color-surface);
}

.sidebar-head {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 12px;
}

.new-btn {
  flex: 1;
  padding: 10px 12px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: #fff;
  font-size: 14px;
  cursor: pointer;
}

.new-btn:hover {
  background: var(--color-primary-hover);
}

.plus {
  margin-right: 2px;
  font-weight: 600;
}

.list-btn {
  width: 36px;
  height: 38px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  cursor: pointer;
}

.list-btn:hover {
  background: var(--color-bg);
}

.session-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 0 8px 12px;
}

.session-row {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 10px;
  margin-bottom: 4px;
  border-radius: var(--radius-md);
  cursor: pointer;
}

.session-row:hover {
  background: #f3f4f6;
}

.session-row.active {
  background: #eff6ff;
}

.session-text {
  flex: 1;
  min-width: 0;
}

.title {
  overflow: hidden;
  color: var(--color-text);
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-row.active .title {
  color: var(--color-primary);
  font-weight: 500;
}

.time {
  margin-top: 3px;
  color: var(--color-text-muted);
  font-size: 12px;
}

.delete {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 18px;
  line-height: 1;
  opacity: 0;
  cursor: pointer;
}

.session-row:hover .delete,
.session-row.active .delete {
  opacity: 1;
}

.delete:hover {
  background: var(--color-danger-bg);
  color: var(--color-danger);
}

.empty {
  padding: 32px 12px;
  color: var(--color-text-muted);
  font-size: 13px;
  text-align: center;
}

@media (hover: none) {
  /* 触屏没有 hover，删除按钮常显 */
  .delete {
    opacity: 1;
  }
}
</style>
