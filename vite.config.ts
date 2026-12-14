import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Stamps the service worker with a per-build version so each deploy refreshes the offline cache.
function versionServiceWorker(): Plugin {
  let outDir = 'dist'
  return {
    name: 'version-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const file = resolve(outDir, 'sw.js')
      const src = readFileSync(file, 'utf8')
      writeFileSync(file, src.replace(/const VERSION = '[^']*';/, `const VERSION = '${Date.now().toString(36)}';`))
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  build: { assetsDir: '' },
  plugins: [react(), versionServiceWorker()],
})
