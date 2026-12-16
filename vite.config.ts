import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
// @ts-ignore -- @types/node 없이 빌드할 때만 쓰는 node 모듈
import { execSync } from 'node:child_process';

// 화면에 보이는 버전: 빌드 날짜(한국 시간) + 커밋
const sha = (() => {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'dev';
  }
})();
const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '.');
// @ts-ignore -- 테스트에서 버전을 바꿔 업데이트 흐름을 확인할 때 ANGEL_VERSION 으로 덮어씀
const version: string = process.env.ANGEL_VERSION || `${day}-${sha}`;

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 700 },
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    VitePWA({
      // 새 서비스 워커는 바로 자리를 잡고(skipWaiting), 다시 열기는 pwa.ts 가 (그리는 중이면 버튼으로)
      registerType: 'autoUpdate',
      injectRegister: false,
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
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png}', 'assets/manifold-*.wasm'], skipWaiting: true, clientsClaim: true },
    }),
  ],
});
