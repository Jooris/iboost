/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Dates and times in the tests are computed in Belgian time. Setting TZ here
// rather than in the npm script (`TZ=… vitest run`) also works on Windows, where
// npm runs scripts through cmd. Vitest reads this config before it starts its
// workers, so they inherit the variable.
process.env.TZ = 'Europe/Brussels';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'ImmoBoost',
        short_name: 'ImmoBoost',
        description: 'Advertising at real-estate sites: projects, jobs, planning',
        theme_color: '#4a4a4c',
        background_color: '#f6f6f4',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The app shell works offline; API calls always go to the network.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
        // Shows push notifications and opens the app when one is tapped (public/push-sw.js).
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  server: {
    port: 5173,
    // Same origin as the app in development, so the session cookie just works.
    proxy: { '/api': 'http://localhost:3000' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
  },
});
