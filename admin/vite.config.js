import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 管理后台固定用 5180 端口，和游戏前端（5173）错开；资源服务的 CORS_ORIGINS 里也写的是它
export default defineConfig({
  plugins: [react()],
  server: { port: 5180, strictPort: true },
  preview: { port: 5180, strictPort: true },
});
