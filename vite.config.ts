import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` 产出 dist/index.html：一个把 JS 和 CSS 全部内联的单文件，
// 可以直接双击打开、发给手机、或者发布成静态网页。
// `npm run build:web` 产出普通的多文件版本，适合部署到 GitHub Pages 等。
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'web' ? [] : [viteSingleFile()],
  server: { host: true },
  test: {
    environment: 'node',
  },
}));
