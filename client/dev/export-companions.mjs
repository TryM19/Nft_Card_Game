/** 从游戏运行文件导出四份完整 GLB，保留即梦贴图和待机、走路动画。 */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const runtime = new URL('../src/assets/companions/', import.meta.url);
const output = new URL('../../art-src/companions/', import.meta.url);

/** 验证 GLB 的文件长度和动作目录，再交付给编辑器。 */
const readCompanion = async (kind) => {
  const bytes = await readFile(new URL(kind + '.glb', runtime));
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const jsonEnd = 20 + bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.toString('utf8', 20, jsonEnd));
  assert.equal(gltf.nodes[0].name, kind);
  assert.deepEqual(gltf.animations.map((clip) => clip.name), ['idle', 'walk']);
  assert.deepEqual(gltf.scenes.map((scene) => scene.name), ['portrait', 'front', 'profile', 'back']);
  assert.equal(gltf.images.length, 4);
  assert.ok(gltf.images.every((image) => image.mimeType === 'image/webp'));
  return { kind, bytes };
};

const files = await Promise.all(['ember', 'bubble', 'pebble', 'starfox'].map(readCompanion));
await mkdir(output, { recursive: true });
for (const { kind, bytes } of files) {
  await writeFile(new URL(kind + '.glb', output), bytes);
  console.log(kind, bytes.length + ' 字节');
}
