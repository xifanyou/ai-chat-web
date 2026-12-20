/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'true' 时请求本地 Mock SSE 服务 */
  readonly VITE_USE_MOCK: string
  /** Mock 服务地址，同源部署时留空走代理 */
  readonly VITE_API_BASE_URL: string
  /** 火山方舟 Chat API 地址 */
  readonly VITE_ARK_API_URL: string
  /** 方舟推理接入点 ID / 模型 ID */
  readonly VITE_ARK_MODEL: string
  /** 方舟 API Key，仅本地调试使用 */
  readonly VITE_ARK_API_KEY?: string
  /** 部署子路径 */
  readonly VITE_BASE_PATH?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue'

  const component: DefineComponent<object, object, unknown>
  export default component
}
