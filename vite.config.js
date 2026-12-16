import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'
import { releases, APP_VERSION, latestForcedVersion } from './src/releases.ts'

const pkgVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
if (pkgVersion !== APP_VERSION) {
  throw new Error(
    `package.json version (${pkgVersion}) doesn't match the latest entry in src/releases.ts (${APP_VERSION}). Update both before building.`,
  )
}

// Unique per build: open tabs compare it with /version.json to spot a new deploy.
const BUILD_ID = `${APP_VERSION}-${Date.now()}`

// Writes /version.json next to index.html. It is not precached by the service
// worker (json isn't in globPatterns), so tabs always get the live copy.
const versionFile = () => ({
  name: 'aptly-version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: JSON.stringify({
        buildId: BUILD_ID,
        version: APP_VERSION,
        forceSince: latestForcedVersion(releases),
      }),
    })
  },
})

// https://vite.dev/config/
export default defineConfig({
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [
    react(),
    versionFile(),
    VitePWA({
      // 'prompt': a new service worker waits until the app says it's safe to
      // reload (see src/components/AppUpdater.tsx) instead of taking over mid-work.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.png', 'favicon.svg', 'pwa-192x192.png', 'pwa-512x512.png'],
      manifest: {
        name: 'Aptly Clinic',
        short_name: 'Aptly',
        description: 'Aptly Clinic Management System',
        theme_color: '#863bff',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait-primary',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        // Cache all assets
        globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,woff,woff2,ttf}'],
        // Don't cache API calls
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        // Enable PWA in dev mode so you can test it locally
        enabled: true,
      },
    }),
  ],
})
