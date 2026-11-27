import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Em desenvolvimento, /api é repassado para o backend (sem problema de CORS).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const alvo = env.VITE_API_PROXY || 'http://127.0.0.1:8000'
  return {
    plugins: [react()],
    server: { port: 5173, proxy: { '/api': { target: alvo, changeOrigin: true } } },
    preview: { port: 4173, proxy: { '/api': { target: alvo, changeOrigin: true } } },
  }
})
