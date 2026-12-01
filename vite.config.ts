import { defineConfig } from 'vitest/config'
import { loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

/**
 * En desarrollo sirve `/api/turn` con el mismo código que despliega Vercel (api/turn.ts), leyendo
 * las variables TURN_… y CLOUDFLARE_TURN_… de .env.local. Así se prueba el relay sin desplegar.
 */
function apiTurnDev(): Plugin {
  return {
    name: 'scrum-poker-api-turn-dev',
    configureServer(server) {
      server.middlewares.use('/api/turn', (_req, res, next) => {
        server
          .ssrLoadModule('/api/turn.ts')
          .then(async (mod) => {
            const response: Response = await (mod as { GET: () => Promise<Response> }).GET()
            res.statusCode = response.status
            response.headers.forEach((value, key) => res.setHeader(key, value))
            res.end(await response.text())
          })
          .catch(next)
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const key of Object.keys(env)) {
    if (/^(TURN_|CLOUDFLARE_TURN_)/.test(key) && process.env[key] === undefined) process.env[key] = env[key]
  }
  return {
  plugins: [react(), tailwindcss(), apiTurnDev()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { host: true, port: 5173 },
  build: {
    rollupOptions: {
      output: {
        // Separa las dependencias grandes del código de la app para mejorar la caché y evitar un único
        // chunk de >500 kB.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          motion: ['framer-motion'],
          peer: ['peerjs'],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'api/**/*.test.ts'],
  },
  }
})
