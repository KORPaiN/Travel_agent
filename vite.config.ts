import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  base: '/TravelAgent/',
  // OneDrive가 dist 파일을 동기화 중일 때 디렉터리 일괄 정리가 Node를 fast-fail 시킬 수 있습니다.
  build: {
    emptyOutDir: false,
    rollupOptions: { output: { entryFileNames: 'assets/app.js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' } },
  },
  plugins: [react(), VitePWA({
    strategies: 'injectManifest',
    srcDir: 'src',
    filename: 'sw.ts',
    registerType: 'autoUpdate',
    includeAssets: ['icon.svg'],
    manifest: {
      name: '여행 에이전트', short_name: '여행',
      description: '여행 일정과 문서를 안전하게 오프라인에서 관리하세요.',
      id: '/TravelAgent/', start_url: '/TravelAgent/',
      theme_color: '#F7F3EA', background_color: '#F7F3EA',
      display: 'standalone', orientation: 'portrait',
      icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
    },
    injectManifest: { globPatterns: ['**/*.{js,css,html,svg,webmanifest}'] },
  })],
})
