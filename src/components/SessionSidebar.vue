<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '../stores/session'
import { useRequestStore } from '../stores/request'
import { formatSessionTime } from '../utils/time'
import type { ChatSession } from '../types/chat'

const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()
const router = useRouter()
const sessionStore = useSessionStore()
const requestStore = useRequestStore()

const activeId = () => String(route.params.sessionId ?? '')

/** 按「今天 / 昨天 / 更早」分组，会话多时更好找 */
const groups = computed(() => {
  const now = new Date()
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime()
  const startOfYesterday = startOfToday - 86400000

  const buckets: Array<{ label: string; items: ChatSession[] }> = [
    { label: '今天', items: [] },
    { label: '昨天', items: [] },
    { label: '更早', items: [] }
  ]

  for (const session of sessionStore.sortedSessions) {
    if (session.updatedAt >= startOfToday) buckets[0].items.push(session)
    else if (session.updatedAt >= startOfYesterday) buckets[1].items.push(session)
    else buckets[2].items.push(session)
  }

  return buckets.filter(bucket => bucket.items.length > 0)
})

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

  if (id === activeId()) {
    router.replace('/chat-list')
  }
}
</script>

<template>
  <aside class="session-sidebar">
    <div class="sidebar-brand">
      <div class="brand-mark">✦</div>
      <div class="brand-text">
        <strong>AI 对话</strong>
        <span>{{ sessionStore.sessions.length }} 个会话</span>
      </div>
      <button
        class="ghost-btn"
        title="会话列表页"
        @click="router.push('/chat-list')"
      >
        ☰
      </button>
    </div>

    <div class="sidebar-actions">
      <button class="new-btn" @click="createSession">
        <span class="plus">+</span> 新建会话
      </button>
    </div>

    <div class="session-scroll">
      <div v-for="group in groups" :key="group.label" class="group">
        <p class="group-label">{{ group.label }}</p>

        <div
          v-for="session in group.items"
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
      </div>

      <div v-if="sessionStore.sessions.length === 0" class="empty">
        <p>还没有会话</p>
        <span>点击上方「新建会话」开始</span>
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
  background: linear-gradient(180deg, #fbfbfe 0%, #f7f8fc 100%);
}

.sidebar-brand {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 18px 16px 10px;
}

.brand-mark {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: var(--gradient-orb);
  box-shadow: 0 6px 14px rgba(85, 104, 240, 0.28);
  color: #fff;
  font-size: 15px;
}

.brand-text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
}

.brand-text strong {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.brand-text span {
  color: var(--color-text-muted);
  font-size: 11.5px;
}

.ghost-btn {
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 14px;
  cursor: pointer;
}

.ghost-btn:hover {
  background: #eef0f7;
  color: var(--color-text);
}

.sidebar-actions {
  padding: 4px 12px 12px;
}

.new-btn {
  display: flex;
  gap: 6px;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding: 10px 12px;
  border: none;
  border-radius: 12px;
  background: var(--gradient-brand);
  box-shadow: 0 8px 18px rgba(85, 104, 240, 0.24);
  color: #fff;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.2s;
}

.new-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 10px 22px rgba(85, 104, 240, 0.3);
}

.plus {
  font-size: 15px;
  font-weight: 600;
}

.session-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 0 10px 16px;
}

.group + .group {
  margin-top: 6px;
}

.group-label {
  margin: 10px 0 6px;
  padding: 0 8px;
  color: #aeb5c4;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.02em;
}

.session-row {
  position: relative;
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 9px 10px;
  margin-bottom: 2px;
  border-radius: 11px;
  cursor: pointer;
  transition: background 0.16s;
}

.session-row:hover {
  background: #eff1f9;
}

.session-row.active {
  background: #fff;
  box-shadow: var(--shadow-sm), inset 0 0 0 1px #e7eafd;
}

.session-text {
  flex: 1;
  min-width: 0;
}

.title {
  overflow: hidden;
  color: #22262f;
  font-size: 13.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-row.active .title {
  color: var(--color-primary);
  font-weight: 500;
}

.time {
  margin-top: 2px;
  color: var(--color-text-muted);
  font-size: 11px;
}

.delete {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: #b6bccb;
  font-size: 16px;
  line-height: 1;
  opacity: 0;
  cursor: pointer;
  transition: opacity 0.16s, background 0.16s, color 0.16s;
}

.session-row:hover .delete,
.session-row.active .delete {
  opacity: 1;
}

.delete:hover {
  background: #fee4e2;
  color: var(--color-danger);
}

.empty {
  padding: 40px 16px;
  text-align: center;
}

.empty p {
  margin: 0 0 4px;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.empty span {
  color: var(--color-text-muted);
  font-size: 11.5px;
}

@media (hover: none) {
  .delete {
    opacity: 1;
  }
}
</style>
