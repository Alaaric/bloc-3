import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default ({ mode }) => {
  process.env = {...process.env, ...loadEnv(mode, process.cwd())};
  return defineConfig({
    //base: `${process.env.VITE_BASE_URL === '/' ?'' :process.env.VITE_BASE_URL}`,
    plugins: [react()],
    server: {
      // En dev : /api est transmis au back Express (même origine => pas de CORS, cookie envoyé)
      proxy: {
        '/api': 'http://localhost:3000'
      }
    },
    build: {
      outDir: './../webpub'
    }
  })
}

