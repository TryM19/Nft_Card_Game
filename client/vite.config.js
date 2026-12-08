import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  // 对战改造第 4 步：viem 里用了 BigInt 字面量（1n 这种写法），Vite 3 默认的目标环境里有 Safari 13（不支持），
  // 预打包依赖和打包时都会报 "Big integer literals are not available"。目标改成 es2020（Chrome 67+、Safari 14+ 都支持）
  build: { target: 'es2020' },
  optimizeDeps: {
    esbuildOptions: {
      target: 'es2020',
      // 预打包依赖时不生成 source map。
      // ethers v5 的 source map 会让浏览器开发者工具（F12）去请求它的 TypeScript 源码
      // （node_modules/@ethersproject/*/src.ts），Vite 3 编译不了这些文件，终端就会报
      // "Failed to resolve import ./include.js"。网页本身从不加载这些文件，关掉不影响运行。
      // （对战改造第 4 步已经从 ethers 换成 viem，这项留着也不影响）
      sourcemap: false,
    },
  },
});
