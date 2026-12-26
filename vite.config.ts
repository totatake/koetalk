import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const geminiProxy = {
  '/api/gemini': {
    target: 'https://generativelanguage.googleapis.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/gemini/, ''),
  },
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: geminiProxy,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    proxy: geminiProxy,
  },
})
