import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    root: 'frontend',
    cacheDir: '../node_modules/.vite',
    build: { outDir: '../dist/frontend', emptyOutDir: true },
    envDir: process.cwd(),
    plugins: [react(), tailwind()],
    server: {
      fs: {
        deny: [
          '.env',
          '.env.*',
          '**/.git/**',
          '**/*.{crt,pem,sqlite,sqlite-journal,sqlite-wal,sqlite-shm}',
          '**/.local/**',
        ],
      },
      host: '127.0.0.1',
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
      proxy: { '/api/': 'http://127.0.0.1:' + (env.API_PORT || 3001) },
    },
  }
})
