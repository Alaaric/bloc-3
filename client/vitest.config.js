import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Configuration des tests front (séparée de vite.config.js : le build et le proxy ne changent pas)
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,                      // describe / test / expect disponibles sans import
    setupFiles: './src/setupTests.js',
    css: false,                         // les imports .css sont ignorés
    include: ['src/**/*.test.{js,jsx}'],
    env: { VITE_BASE_URL: '/' }         // même valeur que le .env de développement
  }
})
