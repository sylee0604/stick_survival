import { defineConfig } from 'vite';

// 상대 경로 빌드: GitHub Pages(/stick_survival/)·아무 정적 호스팅에서 그대로 동작
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5188,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4188,
    strictPort: true,
  },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
