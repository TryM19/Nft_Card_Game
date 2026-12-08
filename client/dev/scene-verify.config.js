/**
 * 仙山真实训练验证专用的 Vite 配置：继承正式前端配置，在本机 5174 提供最新源码。
 * 浏览器通过同源前缀访问既有训练 / 资源服务；只重写路径和目标 Host，不修改 Origin、后端 CORS 或生产环境变量。
 * 启动时显式指定此配置；常规开发与生产构建不会读取本文件。
 */
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig, normalizePath } from 'vite';

import baseConfig from '../vite.config.js';

/** 去掉浏览器侧的训练代理前缀，让既有训练服务继续读取原来的路由。 */
const rewriteTrainingPath = (path) => path.replace(/^\/__training/, '');

/** 去掉浏览器侧的资源代理前缀，让既有资源服务继续读取原来的路由。 */
const rewriteAssetPath = (path) => path.replace(/^\/__assets/, '');

export default defineConfig(mergeConfig(baseConfig, {
  plugins: [{
    name: 'watch-card-review-originals',
    configureServer(server) {
      // 两套卡牌素材都在 client 以外，新增文件时让审核页和候选棋盘刷新各自的 glob。
      const artDir = normalizePath(fileURLToPath(new URL('../../art-src/', import.meta.url)));
      server.watcher.add([artDir + 'card-*-v1.png', artDir + 'card-windows/card-*-battle.webp']);
    },
  }],
  define: {
    'import.meta.env.VITE_TRAINING_API_URL': JSON.stringify('/__training'),
    'import.meta.env.VITE_ASSET_API_URL': JSON.stringify('/__assets'),
  },
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: {
      '/__training': {
        target: 'http://localhost:4100',
        changeOrigin: true,
        rewrite: rewriteTrainingPath,
      },
      '/__assets': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        rewrite: rewriteAssetPath,
      },
    },
  },
}));
