import { defineStore } from 'pinia'

interface RequestState {
  controllers: Record<string, AbortController>
}

export const useRequestStore = defineStore('request', {
  state: (): RequestState => ({
    controllers: {}
  }),

  actions: {
    createController(sessionId: string) {
      this.abortSession(sessionId)
      this.controllers[sessionId] = new AbortController()
      return this.controllers[sessionId]
    },

    abortSession(sessionId: string) {
      const controller = this.controllers[sessionId]

      if (controller) {
        controller.abort()
        delete this.controllers[sessionId]
      }
    },

    removeController(sessionId: string) {
      delete this.controllers[sessionId]
    },

    isStreaming(sessionId: string) {
      return Boolean(this.controllers[sessionId])
    }
  }
})
