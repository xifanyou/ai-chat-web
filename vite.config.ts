import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

// 多环境：vite 会按 mode 读取 .env、.env.development、.env.production、.env.[mode].local
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const proxyTarget = env.VITE_API_BASE_URL || 'http://localhost:3000'

  return {
    base: env.VITE_BASE_PATH || '/',

    plugins: [vue()],

    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url))
      }
    },

    server: {
      port: 5173,
      host: true,
      // 只在把 VITE_API_BASE_URL 配成空字符串（同源请求）时才走代理
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true
        }
      }
    },

    build: {
      target: 'es2018',
      sourcemap: false,
      chunkSizeWarningLimit: 800
    }
  }
})
