import react from '@vitejs/plugin-react'
import { loadEnv, type ProxyOptions } from 'vite'
import { defineConfig } from 'vitest/config'

// The browser calls /api/* on this server; this server adds the key and the role and passes the call to the AI service.
// So the address, the key and the role live in .env.local only, never in the code or in the page.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const proxy: Record<string, ProxyOptions> = {
    '/api': {
      target: env.AI_API_URL || 'http://127.0.0.1:8001',
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/api/, ''),
      configure: (p) => {
        p.on('proxyReq', (req) => {
          req.setHeader('X-AI-Key', env.AI_KEY || '')
          req.setHeader('X-User-Role', env.AI_USER_ROLE || 'Reception')
        })
      },
    },
  }
  return {
    plugins: [react()],
    server: { host: '127.0.0.1', port: 5173, proxy },
    preview: { host: '127.0.0.1', port: 4173, proxy },
    test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], setupFiles: ['src/test/setup.ts'] },
  }
})
