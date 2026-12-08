/** 六张正式卡面的回归检查。复用游戏的 Vite 图片导入和取图逻辑。 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const client = new URL('../../client/', import.meta.url);
const require = createRequire(new URL('package.json', client));
const { createServer } = require('vite');
const cards = [
  ['火人', 'fire-person'], ['熔炼金水', 'molten-metal'], ['枝叶剑', 'leaf-sword'],
  ['水牢', 'water-prison'], ['星火', 'spark'], ['黄土', 'earth'],
];

/** WebP 的扩展头和无损头分别在不同位置标记透明通道。 */
function hasAlpha(bytes) {
  const header = bytes.toString('ascii', 12, 16);
  if (header === 'VP8X') return Boolean(bytes[20] & 0x10);
  return header === 'VP8L' && Boolean(bytes[24] & 0x10);
}

test('竖版保留原画透明度，棋盘横图沿用送审文件', async () => {
  for (const [, slug] of cards) {
    const prefix = `src/assets/cards/card-${slug}`;
    const portrait = await readFile(new URL(`${prefix}-portrait.webp`, client));
    assert.ok(hasAlpha(portrait), `${slug} 的竖图丢失透明通道`);
    const battle = await readFile(new URL(`${prefix}-battle.webp`, client));
    const approved = await readFile(new URL(`../art-src/card-windows/card-${slug}-battle.webp`, client));
    assert.ok(battle.equals(approved), `${slug} 的横图与送审稿不同`);
  }
});

test('正式卡面跨部署按名称匹配，后台替换按编号优先，其他卡回读元数据', async (t) => {
  const server = await createServer({
    root: fileURLToPath(client),
    configFile: false,
    envFile: false,
    define: { 'import.meta.env.VITE_ASSET_API_URL': JSON.stringify('/test-assets') },
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { disabled: true },
    logLevel: 'silent',
  });
  t.after(() => server.close());
  const { gameCardArtUrl } = await server.ssrLoadModule('/src/assets/cardArt.js');
  const { loadRemoteAssets } = await server.ssrLoadModule('/src/assets/assetStore.js');
  const { loadImageUrl } = await server.ssrLoadModule('/src/components/CardFace.jsx');

  for (const [index, [name, slug]] of cards.entries()) {
    const productionId = index + 1;
    const localId = index === 0 ? 1 : productionId + 4;
    for (const view of ['portrait', 'battle']) {
      const url = gameCardArtUrl(productionId, view, name);
      assert.ok(url.endsWith(`/card-${slug}-${view}.webp`));
      assert.equal(gameCardArtUrl(localId, view, name), url);
    }
  }
  assert.equal(gameCardArtUrl(2, 'battle', '水灵'), null);

  const override = '/files/custom-face.webp';
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/test-assets/api/manifest') return Response.json({ cardFaces: { 2: override } });
    assert.equal(url, '/test-assets/ipfs/custom-metadata');
    return Response.json({ image: 'ipfs://custom-image' });
  });
  await loadRemoteAssets();
  assert.equal(gameCardArtUrl(2, 'battle', '熔炼金水'), override);
  assert.equal(await loadImageUrl(null, 2, '熔炼金水'), override);
  assert.equal(await loadImageUrl('custom-metadata', 11, '新卡'), '/test-assets/ipfs/custom-image');
});
