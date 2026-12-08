/** 防止重新导出时丢失透明原画、脚部形变，或让场上两只同款小人共享动作状态。 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { AnimationMixer, Box3, Vector3 } from '../../client/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { companionSector, portraitYaw, relativeGroundYaw, viewScaleX } from '../../client/src/components/avatar/companionViews.js';
import { createCompanionActor } from '../../client/src/components/avatar/companions/companionActor.js';

const root = new URL('../../', import.meta.url);
const kinds = ['ember', 'bubble', 'pebble', 'starfox'];
const views = ['portrait', 'front', 'profile', 'back'];

// Node 没有浏览器位图解码器。从实际 WebP 扩展头读取像素尺寸及透明标记。
globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async (blob) => {
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8X');
  assert.ok(bytes[20] & 0x10);
  return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
};

// 穿过左右切面和正后方，微小晃动应保留上一画稿。镜头转动后仍按地面投影选图。
test('角色转向覆盖整圈并在视图边界防抖', () => {
  const radians = (degrees) => degrees * Math.PI / 180;
  const front = companionSector(0);
  assert.equal(companionSector(radians(25), front).view, 'front');
  const quarter = companionSector(radians(29), front);
  assert.equal(quarter.view, 'portrait');
  assert.equal(companionSector(radians(21), quarter), quarter);
  assert.equal(companionSector(radians(17), quarter).view, 'front');
  assert.equal(companionSector(radians(181)), companionSector(radians(-179)));
  const right = new Vector3(0, 0, -1);
  assert.equal(companionSector(relativeGroundYaw(new Vector3(1, 0, 0), right)).view, 'front');
  assert.equal(companionSector(relativeGroundYaw(new Vector3(-1, 0, 0), right)).view, 'back');
  assert.equal(viewScaleX('ember', companionSector(-Math.PI / 2)), 1);
  assert.equal(viewScaleX('ember', companionSector(Math.PI / 2)), -1);
});

for (const kind of kinds) {
  test(kind + ' 的四幅原画、连续步态、镜像和同款双人状态', async () => {
    const bytes = await readFile(new URL('client/src/assets/companions/' + kind + '.glb', root));
    const archive = await readFile(new URL('art-src/companions/' + kind + '.glb', root));
    assert.ok(bytes.equals(archive));
    const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    assert.deepEqual(model.scenes.map((scene) => scene.name), views);
    assert.deepEqual(model.animations.map((clip) => clip.name), ['idle', 'walk']);
    const actor = createCompanionActor(model, kind);
    const other = createCompanionActor(model, kind);
    for (const mesh of actor.root.children) {
      assert.ok(mesh.material.map.image.width > 500 && mesh.material.map.image.height > 730);
      assert.ok(mesh.material.transparent);
      const bounds = new Box3().setFromObject(mesh);
      assert.ok(Math.abs(bounds.min.y) < 0.12);
      assert.ok(bounds.getSize(new Vector3()).z > 0.1);
    }
    for (const clip of model.animations) {
      const mesh = actor.root.children[0];
      const mixer = new AnimationMixer(actor.root);
      mixer.clipAction(clip).play();
      mixer.update(0);
      const first = [...mesh.morphTargetInfluences];
      mixer.update(clip.duration / 4);
      const quarter = [...mesh.morphTargetInfluences];
      assert.ok(quarter.every(Number.isFinite));
      assert.ok(Math.abs(quarter[1] - first[1]) > 0.45);
      if (clip.name === 'idle') assert.ok(Math.abs(quarter[0] - first[0]) > 0.9);
      assert.equal(Math.abs(quarter[3]) > 0.6, clip.name === 'walk');
      mixer.update(clip.duration * 3 / 4);
      assert.ok(mesh.morphTargetInfluences.every((weight, i) => Math.abs(weight - first[i]) < 0.001));
      for (const view of actor.root.children) assert.deepEqual(view.morphTargetInfluences, mesh.morphTargetInfluences);
      mixer.stopAllAction();
      mixer.uncacheRoot(actor.root);
    }
    const motion = { action: 'walk', key: 3, t: 0.27, progress: 0 };
    for (const yaw of [0, portraitYaw(kind), Math.PI / 2, Math.PI, -Math.PI / 2, -portraitYaw(kind)]) {
      const sector = companionSector(yaw);
      actor.update({ ...motion, sector }, 0.016);
      other.update({ ...motion, sector: companionSector(0) }, 0.016);
      const visible = actor.root.children.filter((mesh) => mesh.visible);
      assert.equal(visible.length, 1);
      assert.equal(visible[0].name, sector.view === 'portrait' ? kind : kind + '_' + sector.view);
      assert.equal(visible[0].scale.x, viewScaleX(kind, sector));
      const second = other.root.children.find((mesh) => mesh.visible);
      assert.equal(second.name, kind + '_front');
      assert.notEqual(visible[0].morphTargetInfluences, second.morphTargetInfluences);
      assert.deepEqual(visible[0].morphTargetInfluences, second.morphTargetInfluences);
      assert.deepEqual(model.scene.children[0].morphTargetInfluences, [0, 0, 0, 0]);
    }
    actor.dispose();
    other.dispose();
  });
}
