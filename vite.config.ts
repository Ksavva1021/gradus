import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/gradus/',
  plugins: [react(), VitePWA({
    registerType: 'autoUpdate',
    includeAssets: ['icon.svg', 'apple-touch-icon.png'],
    workbox: { globPatterns: ['**/*.{js,css,html,svg,png,jpg,woff2}'], navigateFallback: '/gradus/index.html' },
    manifest: {
      name: 'Gradus', short_name: 'Gradus', description: 'Your workouts, meals and progress', lang: 'en',
      display: 'standalone', background_color: '#0E1013', theme_color: '#0E1013', start_url: '/gradus/', scope: '/gradus/',
      icons: [
        { src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
  })],
});
