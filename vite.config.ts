import { defineConfig } from 'vite'
import { existsSync } from 'node:fs'
import { voiceApi } from './server/voice'
import { api } from './server/index'
if (existsSync('.env')) process.loadEnvFile('.env')

export default defineConfig({
  plugins: [
    {
      name: 'mochi-chat',
      configureServer(server) {
        server.middlewares.use(voiceApi)
        server.middlewares.use(api)
      },
      configurePreviewServer(server) {
        server.middlewares.use(voiceApi)
        server.middlewares.use(api)
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    cors: false,
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key}',
        '**/.git/**',
        '**/server/**',
        '**/.models/**',
        '**/session.json',
        '**/credentials.json',
        '**/*.p12',
      ],
    },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, cors: false },
  build: { target: 'es2022', rollupOptions: { output: { manualChunks: { three: ['three'] } } } },
})
