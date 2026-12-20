<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '../stores/session'
import { useRequestStore } from '../stores/request'
import { streamChat, toApiMessages, USE_MOCK } from '../api/chat'
import SessionSidebar from '../components/SessionSidebar.vue'
import type { ChatMessage } from '../types/chat'
import { uid } from '../utils/id'
import { formatMessageTime } from '../utils/time'

const route = useRoute()
const router = useRouter()
const sessionStore = useSessionStore()
const requestStore = useRequestStore()

const input = ref('')
const simulateError = ref(false)
const sidebarOpen = ref(false)
const shouldAutoScroll = ref(true)

const messageContainer = ref<HTMLElement | null>(null)
const textareaRef = ref<HTMLTextAreaElement | null>(null)

const sessionId = computed(() => String(route.params.sessionId ?? ''))
const session = computed(() => sessionStore.getSession(sessionId.value))
const messages = computed(() => session.value?.messages ?? [])
const isStreaming = computed(() => requestStore.isStreaming(sessionId.value))
const canSend = computed(
  () => input.value.trim().length > 0 && !isStreaming.value
)

const emptyPrompts = [
  '用一句话解释什么是 SSE',
  '帮我把这段需求拆成开发任务',
  '写一个 Vue 3 的组合式函数示例'
]

const promptIcons = ['◍', '✳', '⌘']

/* ---------------- 会话切换 ---------------- */

watch(
  () => sessionId.value,
  (currentId, previousId) => {
    // 切换会话时终止上一条会话的请求，避免消息串到别的会话
    if (previousId && previousId !== currentId) {
      requestStore.abortSession(previousId)
      sessionStore.finalizeStreaming(previousId, 'stopped')
    }

    sessionStore.selectSession(currentId)
    sidebarOpen.value = false
    shouldAutoScroll.value = true

    nextTick(() => {
      scrollToBottom()
      textareaRef.value?.focus()
    })
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  requestStore.abortSession(sessionId.value)
  sessionStore.finalizeStreaming(sessionId.value, 'stopped')
})

/* ---------------- 自动滚动 ---------------- */

watch(
  () => {
    const last = messages.value[messages.value.length - 1]
    return last ? `${last.id}|${last.content.length}|${last.status}` : ''
  },
  async () => {
    if (!shouldAutoScroll.value) return
    await nextTick()
    scrollToBottom()
  }
)

function scrollToBottom() {
  const el = messageContainer.value
  if (!el) return
  el.scrollTop = el.scrollHeight
}

/** 距离底部 80px 以内才认为用户在「看最新消息」，否则不打扰 */
function handleScroll() {
  const el = messageContainer.value
  if (!el) return

  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
  shouldAutoScroll.value = distanceFromBottom < 80
}

function scrollToLatest() {
  shouldAutoScroll.value = true
  scrollToBottom()
}

/* ---------------- 输入框 ---------------- */

function handleEnter(event: KeyboardEvent) {
  // 中文输入法选词时回车不能发送
  if (event.isComposing || event.shiftKey) return

  event.preventDefault()
  sendMessage()
}

function autoResize() {
  const el = textareaRef.value
  if (!el) return

  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`
}

watch(input, () => nextTick(autoResize))

/* ---------------- 发送 / 生成 / 停止 / 重试 ---------------- */

async function sendMessage() {
  if (!canSend.value) return

  const currentId = sessionId.value
  const content = input.value.trim()

  input.value = ''
  await nextTick(autoResize)

  const userMessage: ChatMessage = {
    id: uid(),
    role: 'user',
    content,
    status: 'done',
    createdAt: Date.now()
  }

  const assistantMessage: ChatMessage = {
    id: uid(),
    role: 'assistant',
    content: '',
    status: 'streaming',
    createdAt: Date.now()
  }

  sessionStore.addMessage(currentId, userMessage)
  sessionStore.addMessage(currentId, assistantMessage)

  shouldAutoScroll.value = true

  // 上下文在添加占位消息之后取，toApiMessages 会过滤掉空内容的占位气泡
  const context = toApiMessages(
    sessionStore.getSession(currentId)?.messages ?? []
  )

  await runStream(currentId, assistantMessage.id, context)
}

interface ApiMessage {
  role: 'user' | 'assistant'
  content: string
}

async function runStream(
  currentId: string,
  assistantMessageId: string,
  context: ApiMessage[]
) {
  const controller = requestStore.createController(currentId)

  sessionStore.updateMessage(currentId, assistantMessageId, {
    content: '',
    status: 'streaming',
    error: undefined
  })

  await streamChat({
    messages: context.map(item => ({
      id: '',
      role: item.role,
      content: item.content,
      status: 'done' as const,
      createdAt: 0
    })),
    simulateError: USE_MOCK && simulateError.value,
    signal: controller.signal,

    onDelta(delta) {
      const target = sessionStore
        .getSession(currentId)
        ?.messages.find(message => message.id === assistantMessageId)

      if (!target) return

      sessionStore.updateMessage(currentId, assistantMessageId, {
        content: target.content + delta
      })
    },

    onDone() {
      const target = sessionStore
        .getSession(currentId)
        ?.messages.find(message => message.id === assistantMessageId)

      // 已经因停止 / 切走被落定的消息不再改回 done
      if (target && target.status === 'streaming') {
        sessionStore.updateMessage(currentId, assistantMessageId, {
          status: 'done'
        })
      }
      requestStore.removeController(currentId)
    },

    onError(error) {
      sessionStore.updateMessage(currentId, assistantMessageId, {
        status: 'error',
        error: error.message || '请求失败'
      })
      requestStore.removeController(currentId)
    }
  })

  // 停止生成后把按钮状态复位
  if (requestStore.controllers[currentId] === controller) {
    requestStore.removeController(currentId)
  }
}

function stopGeneration() {
  const currentId = sessionId.value
  requestStore.abortSession(currentId)
  sessionStore.finalizeStreaming(currentId, 'stopped')
}

async function retryMessage(messageId: string) {
  if (isStreaming.value) return

  const currentId = sessionId.value
  const currentSession = sessionStore.getSession(currentId)
  if (!currentSession) return

  const index = currentSession.messages.findIndex(
    message => message.id === messageId
  )
  if (index <= 0) return

  // 重试时只带这条失败回答之前的上下文，避免重复追加用户消息
  const context = toApiMessages(currentSession.messages.slice(0, index))
  if (!context.length) return

  shouldAutoScroll.value = true
  await runStream(currentId, messageId, context)
}

function usePrompt(text: string) {
  input.value = text
  nextTick(() => {
    textareaRef.value?.focus()
    autoResize()
  })
}

function backToList() {
  sidebarOpen.value = false
  router.push('/chat-list')
}
</script>

<template>
  <div class="chat-layout">
    <SessionSidebar class="desktop-sidebar" />

    <transition name="fade">
      <div
        v-if="sidebarOpen"
        class="mask"
        @click="sidebarOpen = false"
      />
    </transition>

    <aside :class="['mobile-drawer', { open: sidebarOpen }]">
      <SessionSidebar @navigate="sidebarOpen = false" />
    </aside>

    <main class="chat-main">
      <header class="chat-header">
        <button
          class="icon-btn menu-btn"
          aria-label="打开会话列表"
          @click="sidebarOpen = true"
        >
          ☰
        </button>

        <button
          class="icon-btn back-btn"
          aria-label="返回会话列表"
          @click="backToList"
        >
          ‹
        </button>

        <div class="header-text">
          <h2>{{ session?.title ?? '会话不存在' }}</h2>
          <p v-if="session" class="header-sub">
            {{ messages.length }} 条消息
          </p>
        </div>

        <span v-if="isStreaming" class="header-pill">
          <i /> 正在生成
        </span>
      </header>

      <div v-if="!session" class="not-found">
        <p>这个会话不存在，可能已被删除。</p>
        <button class="primary-btn" @click="backToList">
          返回会话列表
        </button>
      </div>

      <template v-else>
        <div
          ref="messageContainer"
          class="messages"
          @scroll="handleScroll"
        >
          <div class="messages-inner">
            <section v-if="messages.length === 0" class="welcome">
              <div class="orb"><span>✦</span></div>
              <h3>今天想聊点什么？</h3>
              <p>选一个示例问题，或者直接输入你的想法</p>

              <div class="prompt-grid">
                <button
                  v-for="(prompt, index) in emptyPrompts"
                  :key="prompt"
                  class="prompt-card"
                  @click="usePrompt(prompt)"
                >
                  <span class="prompt-ico">{{ promptIcons[index] }}</span>
                  <span class="prompt-text">{{ prompt }}</span>
                  <span class="prompt-arrow">→</span>
                </button>
              </div>
            </section>

            <div
              v-for="message in messages"
              :key="message.id"
              :class="['row', message.role]"
            >
              <div v-if="message.role === 'assistant'" class="avatar">
                ✦
              </div>

              <div class="content">
                <template v-if="message.role === 'assistant'">
                  <div
                    v-if="message.content || message.status === 'streaming'"
                    class="answer"
                  >
                    <span
                      v-if="!message.content && message.status === 'streaming'"
                      class="typing"
                    >
                      <i />
                      <i />
                      <i />
                    </span>
                    <span>{{ message.content }}</span>
                    <span
                      v-if="message.status === 'streaming' && message.content"
                      class="caret"
                    />
                  </div>
                </template>

                <div v-else class="bubble">{{ message.content }}</div>

                <div class="meta">
                  <span>{{ formatMessageTime(message.createdAt) }}</span>
                  <span v-if="message.status === 'stopped'" class="tag">
                    已停止生成
                  </span>
                  <button
                    v-if="
                      message.status === 'stopped' &&
                      message.role === 'assistant'
                    "
                    class="link-btn"
                    @click="retryMessage(message.id)"
                  >
                    重新生成
                  </button>
                </div>

                <div v-if="message.status === 'error'" class="error-box">
                  <span class="error-text">{{ message.error }}</span>
                  <button class="retry-btn" @click="retryMessage(message.id)">
                    重试
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <transition name="pop">
          <button
            v-if="!shouldAutoScroll && isStreaming"
            class="scroll-bottom"
            @click="scrollToLatest"
          >
            ↓ 回到底部
          </button>
        </transition>

        <footer class="composer">
          <div class="composer-inner">
            <div class="field">
              <textarea
                ref="textareaRef"
                v-model="input"
                rows="1"
                placeholder="给 AI 发消息…"
                @keydown.enter="handleEnter"
              />

              <button
                v-if="isStreaming"
                class="submit stop"
                @click="stopGeneration"
              >
                <i class="stop-dot" /> 停止生成
              </button>
              <button
                v-else
                class="submit"
                :disabled="!canSend"
                aria-label="发送"
                title="发送"
                @click="sendMessage"
              >
                ↑
              </button>
            </div>

            <p class="hint">
              <span>Enter 发送 · Shift + Enter 换行</span>
              <span class="hint-dot">·</span>
              <span>内容由 AI 生成</span>
              <template v-if="USE_MOCK">
                <span class="hint-dot">·</span>
                <label class="mock-switch" title="仅 Mock 模式下可用，用于演示失败重试">
                  <input v-model="simulateError" type="checkbox" />
                  <span>模拟失败</span>
                </label>
              </template>
            </p>
          </div>
        </footer>
      </template>
    </main>
  </div>
</template>

<style scoped>
.chat-layout {
  display: flex;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: var(--color-bg);
}

.desktop-sidebar {
  flex-shrink: 0;
}

.chat-main {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

/* ---------- 顶部 ---------- */
.chat-header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 10px;
  height: var(--header-height);
  padding: 0 18px;
  border-bottom: 1px solid var(--color-border);
  background: rgba(255, 255, 255, 0.82);
  backdrop-filter: blur(14px);
}

.header-text {
  min-width: 0;
  flex: 1;
}

.chat-header h2 {
  margin: 0;
  overflow: hidden;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-sub {
  margin: 1px 0 0;
  color: var(--color-text-muted);
  font-size: 11.5px;
}

.header-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 11.5px;
  font-weight: 500;
}

.header-pill i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-primary);
  animation: pulse 1.4s ease-in-out infinite;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.3;
  }
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.18s, color 0.18s;
}

.icon-btn:hover {
  background: #f2f4f7;
  color: var(--color-text);
}

.menu-btn {
  display: none;
}

/* ---------- 消息区 ---------- */
.messages {
  flex: 1;
  overflow-y: auto;
  padding: 8px 0 4px;
}

.messages-inner {
  max-width: 780px;
  margin: 0 auto;
  padding: 24px 24px 8px;
}

.row {
  display: flex;
  gap: 12px;
  margin-bottom: 26px;
}

.row.user {
  justify-content: flex-end;
}

.avatar {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--gradient-orb);
  box-shadow: 0 4px 12px rgba(85, 104, 240, 0.32);
  color: #fff;
  font-size: 14px;
}

.content {
  min-width: 0;
}

.row.assistant .content {
  flex: 1;
  padding-top: 3px;
}

.row.user .content {
  display: flex;
  max-width: 78%;
  flex-direction: column;
  align-items: flex-end;
}

.answer {
  color: #1b202b;
  font-size: 15px;
  line-height: 1.85;
  white-space: pre-wrap;
  word-break: break-word;
}

.bubble {
  padding: 11px 16px;
  border-radius: 18px 18px 6px 18px;
  background: var(--gradient-brand);
  box-shadow: 0 6px 18px rgba(85, 104, 240, 0.22);
  color: #fff;
  font-size: 15px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

.caret {
  display: inline-block;
  width: 2px;
  height: 15px;
  margin-left: 2px;
  border-radius: 2px;
  background: var(--color-primary);
  vertical-align: -2px;
  animation: blink 1s steps(2, start) infinite;
}

@keyframes blink {
  to {
    visibility: hidden;
  }
}

.typing {
  display: inline-flex;
  gap: 5px;
  padding: 6px 2px;
}

.typing i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #c3c9e0;
  animation: fade 1.2s infinite ease-in-out;
}

.typing i:nth-child(2) {
  animation-delay: 0.15s;
}

.typing i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes fade {
  0%,
  100% {
    opacity: 1;
  }
  40% {
    opacity: 0.25;
  }
}

.meta {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 8px;
  color: var(--color-text-muted);
  font-size: 11.5px;
}

.row.user .meta {
  justify-content: flex-end;
}

.tag {
  padding: 1px 8px;
  border-radius: 999px;
  background: #f2f4f7;
  color: var(--color-text-secondary);
  font-size: 11px;
}

.link-btn {
  padding: 0;
  border: none;
  background: none;
  color: var(--color-primary);
  font-size: 11.5px;
  cursor: pointer;
}

.link-btn:hover {
  text-decoration: underline;
}

.error-box {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid var(--color-danger-border);
  border-radius: 12px;
  background: var(--color-danger-bg);
  color: var(--color-danger);
  font-size: 12.5px;
}

.error-text {
  flex: 1;
}

.retry-btn {
  flex-shrink: 0;
  padding: 4px 12px;
  border: 1px solid #fda29b;
  border-radius: 999px;
  background: #fff;
  color: var(--color-danger);
  font-size: 12px;
  cursor: pointer;
}

.retry-btn:hover {
  background: #fee4e2;
}

/* ---------- 空状态 ---------- */
.welcome {
  padding: 7vh 0 0;
  text-align: center;
}

.orb {
  position: relative;
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  margin: 0 auto;
  border-radius: 22px;
  background: var(--gradient-orb);
  box-shadow: 0 18px 34px rgba(85, 104, 240, 0.3);
  color: #fff;
  font-size: 26px;
}

.welcome h3 {
  margin: 24px 0 8px;
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.welcome p {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13.5px;
}

.prompt-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 28px;
}

.prompt-card {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 14px 16px;
  border: 1px solid var(--color-border);
  border-radius: 16px;
  background: var(--color-surface);
  box-shadow: var(--shadow-xs);
  color: var(--color-text);
  cursor: pointer;
  text-align: left;
  transition: transform 0.2s, box-shadow 0.2s, border-color 0.2s;
}

.prompt-card:hover {
  border-color: #cfd7ff;
  box-shadow: var(--shadow-md);
  transform: translateY(-2px);
}

.prompt-ico {
  color: var(--color-primary);
  font-size: 15px;
}

.prompt-text {
  flex: 1;
  font-size: 13.5px;
  line-height: 1.5;
}

.prompt-arrow {
  color: var(--color-primary);
  opacity: 0;
  transform: translateX(-4px);
  transition: opacity 0.2s, transform 0.2s;
}

.prompt-card:hover .prompt-arrow {
  opacity: 1;
  transform: translateX(0);
}

.scroll-bottom {
  position: absolute;
  bottom: 148px;
  left: 50%;
  padding: 7px 14px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  box-shadow: var(--shadow-md);
  color: var(--color-text-secondary);
  font-size: 12px;
  transform: translateX(-50%);
  cursor: pointer;
}

.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}

/* ---------- 输入区 ---------- */
.composer {
  flex-shrink: 0;
  padding: 10px 24px calc(16px + env(safe-area-inset-bottom));
  background: linear-gradient(
    to top,
    var(--color-bg) 62%,
    rgba(246, 247, 251, 0)
  );
}

.composer-inner {
  max-width: 780px;
  margin: 0 auto;
}

.field {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  padding: 8px 8px 8px 16px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-xl);
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);
  transition: border-color 0.2s, box-shadow 0.2s;
}

.field:focus-within {
  border-color: #b7c1fb;
  box-shadow: 0 0 0 4px rgba(85, 104, 240, 0.1), var(--shadow-md);
}

.field textarea {
  display: block;
  flex: 1;
  min-width: 0;
  max-height: 168px;
  padding: 8px 0;
  border: none;
  background: transparent;
  color: var(--color-text);
  font-size: 15px;
  line-height: 1.6;
  outline: none;
  resize: none;
}

.field textarea::placeholder {
  color: #a9b0bf;
}

.mock-switch {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  color: var(--color-text-muted);
  font-size: 11.5px;
  cursor: pointer;
  user-select: none;
}

.mock-switch input {
  width: 12px;
  height: 12px;
  accent-color: var(--color-primary);
  cursor: pointer;
}

.hint-dot {
  margin: 0 6px;
  color: #d3d8e2;
}

.submit {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: var(--gradient-brand);
  box-shadow: 0 6px 16px rgba(85, 104, 240, 0.28);
  color: #fff;
  font-size: 17px;
  cursor: pointer;
  transition: transform 0.15s, opacity 0.2s, box-shadow 0.2s;
}

.submit:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 8px 20px rgba(85, 104, 240, 0.36);
}

.submit:disabled {
  background: #e9ebf7;
  box-shadow: none;
  color: #b4bbd2;
  cursor: not-allowed;
}

.submit.stop {
  width: auto;
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--color-danger-border);
  border-radius: 999px;
  background: #fff;
  box-shadow: none;
  color: var(--color-danger);
  font-size: 12.5px;
}

.submit.stop:hover {
  background: var(--color-danger-bg);
  box-shadow: none;
  transform: none;
}

.stop-dot {
  width: 7px;
  height: 7px;
  margin-right: 6px;
  border-radius: 2px;
  background: currentColor;
}

.hint {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 8px 0 0;
  color: var(--color-text-muted);
  font-size: 11px;
}

.not-found {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 16px;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.primary-btn {
  padding: 10px 20px;
  border: none;
  border-radius: 999px;
  background: var(--gradient-brand);
  box-shadow: 0 8px 18px rgba(85, 104, 240, 0.26);
  color: #fff;
  cursor: pointer;
}

/* ---------- 移动端 ---------- */
.mask {
  display: none;
  position: fixed;
  inset: 0;
  z-index: 20;
  background: rgba(16, 24, 40, 0.42);
  backdrop-filter: blur(2px);
}

.mobile-drawer {
  display: none;
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 30;
  width: min(84vw, 300px);
  background: var(--color-surface);
  box-shadow: var(--shadow-lg);
  transform: translateX(-100%);
  transition: transform 0.28s cubic-bezier(0.32, 0.72, 0, 1);
}

.mobile-drawer.open {
  transform: translateX(0);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (max-width: 768px) {
  .desktop-sidebar {
    display: none;
  }

  .menu-btn {
    display: inline-flex;
  }

  .back-btn {
    display: none;
  }

  .mask {
    display: block;
  }

  .mobile-drawer {
    display: block;
  }

  .chat-header {
    padding: 0 12px;
  }

  .messages-inner {
    padding: 16px 16px 4px;
  }

  .row {
    margin-bottom: 22px;
  }

  .row.user .content {
    max-width: 84%;
  }

  .welcome {
    padding-top: 4vh;
  }

  .welcome h3 {
    font-size: 19px;
  }

  .prompt-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }

  .prompt-arrow {
    opacity: 1;
    transform: none;
  }

  .composer {
    padding: 8px 12px calc(10px + env(safe-area-inset-bottom));
  }

  .scroll-bottom {
    bottom: 136px;
  }

  .mock-switch {
    display: none;
  }
}
</style>
