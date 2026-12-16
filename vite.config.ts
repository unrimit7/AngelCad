import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 700 },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'AngelCAD',
        short_name: 'AngelCAD',
        description: '가벼운 2D/3D CAD',
        theme_color: '#1e2229',
        background_color: '#1e2229',
        display: 'standalone',
        start_url: './',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
        file_handlers: [{ action: './', accept: { 'application/json': ['.mycad'], 'application/dxf': ['.dxf'], 'application/acad': ['.dwg'] } }],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg}'] },
    }),
  ],
});
