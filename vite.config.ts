import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 700 },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['angel-favicon-32.png', 'angel-apple-touch-icon.png'],
      manifest: {
        name: 'AngelCAD',
        short_name: 'AngelCAD',
        description: '가벼운 2D/3D CAD',
        theme_color: '#1e2229',
        background_color: '#1e2229',
        display: 'standalone',
        start_url: './',
        // Windows 작업 표시줄 등은 PNG 아이콘을 씀 (SVG 만 있으면 기본 아이콘으로 나옴)
        icons: [
          { src: 'angel-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'angel-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'angel-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        file_handlers: [{ action: './', accept: { 'application/json': ['.mycad'], 'application/dxf': ['.dxf'], 'application/acad': ['.dwg'] } }],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png}'] },
    }),
  ],
});
