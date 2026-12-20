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
            <span v-if="isStreaming">· 正在生成…</span>
          </p>
        </div>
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
          <div v-if="messages.length === 0" class="welcome">
            <div class="welcome-icon">✦</div>
            <h3>有什么可以帮你？</h3>
            <p>下面是示例问题，点击即可填入输入框。</p>
            <div class="prompt-list">
              <button
                v-for="prompt in emptyPrompts"
                :key="prompt"
                class="prompt-chip"
                @click="usePrompt(prompt)"
              >
                {{ prompt }}
              </button>
            </div>
          </div>

          <div
            v-for="message in messages"
            :key="message.id"
            :class="['message', message.role]"
          >
            <div class="bubble-wrap">
              <div
                v-if="message.content || message.status === 'streaming'"
                class="bubble"
              >
                <span
                  v-if="
                    message.role === 'assistant' &&
                    !message.content &&
                    message.status === 'streaming'
                  "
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

              <div class="meta">
                <span>{{ formatMessageTime(message.createdAt) }}</span>
                <span
                  v-if="message.status === 'stopped'"
                  class="tag"
                >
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

              <div
                v-if="message.status === 'error'"
                class="error-box"
              >
                <span>{{ message.error }}</span>
                <button
                  class="retry-btn"
                  @click="retryMessage(message.id)"
                >
                  重试
                </button>
              </div>
            </div>
          </div>
        </div>

        <button
          v-if="!shouldAutoScroll && isStreaming"
          class="scroll-bottom"
          @click="scrollToLatest"
        >
          回到底部
        </button>

        <footer class="input-area">
          <div class="input-box">
            <textarea
              ref="textareaRef"
              v-model="input"
              rows="1"
              placeholder="发送消息，Enter 发送 / Shift + Enter 换行"
              @keydown.enter="handleEnter"
            />
          </div>

          <button
            v-if="isStreaming"
            class="action-btn stop"
            @click="stopGeneration"
          >
            停止生成
          </button>
          <button
            v-else
            class="action-btn send"
            :disabled="!canSend"
            @click="sendMessage"
          >
            发送
          </button>

          <label
            v-if="USE_MOCK"
            class="mock-switch"
            title="仅 Mock 模式下可用，用于演示失败重试"
          >
            <input v-model="simulateError" type="checkbox" />
            模拟失败
          </label>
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
  background: var(--color-surface);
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
  background: var(--color-bg);
}

/* 头部 */
.chat-header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  height: var(--header-height);
  padding: 0 12px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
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
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-sub {
  margin: 2px 0 0;
  color: var(--color-text-muted);
  font-size: 12px;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.icon-btn:hover {
  background: var(--color-bg);
  color: var(--color-text);
}

.menu-btn {
  display: none;
}

/* 消息区 */
.messages {
  flex: 1;
  overflow-y: auto;
  padding: 24px 20px 8px;
  scroll-behavior: smooth;
}

.message {
  display: flex;
  width: 100%;
  max-width: 860px;
  margin: 0 auto 20px;
}

.message.user {
  justify-content: flex-end;
}

.message.assistant {
  justify-content: flex-start;
}

.bubble-wrap {
  display: flex;
  flex-direction: column;
  max-width: min(80%, 720px);
  min-width: 0;
}

.message.user .bubble-wrap {
  align-items: flex-end;
}

.bubble {
  padding: 10px 14px;
  border-radius: var(--radius-lg);
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

.message.assistant .bubble {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg) var(--radius-lg) var(--radius-lg) 4px;
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);
}

.message.user .bubble {
  border-radius: var(--radius-lg) var(--radius-lg) 4px var(--radius-lg);
  background: var(--color-primary);
  color: #fff;
}

.caret {
  display: inline-block;
  width: 2px;
  height: 15px;
  margin-left: 2px;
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
  gap: 4px;
  padding: 2px 0;
}

.typing i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-text-muted);
  animation: bounce 1.2s infinite ease-in-out;
}

.typing i:nth-child(2) {
  animation-delay: 0.15s;
}

.typing i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes bounce {
  0%,
  80%,
  100% {
    transform: translateY(0);
    opacity: 0.4;
  }
  40% {
    transform: translateY(-4px);
    opacity: 1;
  }
}

.meta {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 6px;
  color: var(--color-text-muted);
  font-size: 11px;
}

.tag {
  padding: 1px 6px;
  border-radius: 999px;
  background: #f3f4f6;
  color: var(--color-text-secondary);
}

.link-btn {
  padding: 0;
  border: none;
  background: none;
  color: var(--color-primary);
  font-size: 11px;
  cursor: pointer;
}

.link-btn:hover {
  text-decoration: underline;
}

.error-box {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-top: 8px;
  padding: 8px 10px;
  border: 1px solid #fecaca;
  border-radius: var(--radius-sm);
  background: var(--color-danger-bg);
  color: var(--color-danger);
  font-size: 12px;
}

.retry-btn {
  padding: 3px 10px;
  border: 1px solid #fca5a5;
  border-radius: 6px;
  background: #fff;
  color: var(--color-danger);
  font-size: 12px;
  cursor: pointer;
}

.retry-btn:hover {
  background: #fee2e2;
}

/* 空状态 */
.welcome {
  max-width: 560px;
  margin: 8vh auto 0;
  text-align: center;
}

.welcome-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: #eff6ff;
  color: var(--color-primary);
  font-size: 22px;
}

.welcome h3 {
  margin: 16px 0 6px;
  font-size: 18px;
}

.welcome p {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.prompt-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 20px;
}

.prompt-chip {
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.prompt-chip:hover {
  border-color: #bfdbfe;
  box-shadow: var(--shadow-sm);
}

.scroll-bottom {
  position: absolute;
  bottom: 96px;
  left: 50%;
  padding: 6px 14px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text-secondary);
  box-shadow: var(--shadow-md);
  font-size: 12px;
  transform: translateX(-50%);
  cursor: pointer;
}

/* 输入区 */
.input-area {
  display: flex;
  flex-shrink: 0;
  align-items: flex-end;
  gap: 10px;
  padding: 12px max(20px, calc((100% - 860px) / 2));
  border-top: 1px solid var(--color-border);
  background: var(--color-surface);
}

.input-box {
  flex: 1;
  min-width: 0;
  padding: 4px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);
  transition: border-color 0.2s, background 0.2s;
}

.input-box:focus-within {
  border-color: var(--color-primary);
  background: var(--color-surface);
}

.input-box textarea {
  display: block;
  width: 100%;
  max-height: 160px;
  padding: 8px 0;
  border: none;
  background: transparent;
  color: var(--color-text);
  font-size: 14px;
  line-height: 1.6;
  outline: none;
  resize: none;
}

.action-btn {
  flex-shrink: 0;
  height: 40px;
  padding: 0 18px;
  border: none;
  border-radius: var(--radius-md);
  color: #fff;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.2s;
}

.action-btn.send {
  background: var(--color-primary);
}

.action-btn.send:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.action-btn.send:disabled {
  background: #c7d2fe;
  cursor: not-allowed;
}

.action-btn.stop {
  background: var(--color-danger);
}

.mock-switch {
  display: flex;
  align-items: center;
  gap: 4px;
  align-self: center;
  color: var(--color-text-muted);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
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
  padding: 10px 18px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: #fff;
  cursor: pointer;
}

/* 移动端 */
.mask {
  display: none;
  position: fixed;
  inset: 0;
  z-index: 20;
  background: rgba(17, 24, 39, 0.45);
}

.mobile-drawer {
  display: none;
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 30;
  width: min(82vw, 300px);
  background: var(--color-surface);
  box-shadow: var(--shadow-md);
  transform: translateX(-100%);
  transition: transform 0.25s ease;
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

  .messages {
    padding: 16px 12px 8px;
  }

  .bubble-wrap {
    max-width: 88%;
  }

  .input-area {
    gap: 8px;
    padding: 8px 12px calc(8px + env(safe-area-inset-bottom));
  }

  .scroll-bottom {
    bottom: 88px;
  }

  .mock-switch {
    display: none;
  }
}
</style>
