import * as THREE from 'three';
import { companionSector, viewScaleX } from '../companionViews.js';

const FRONT = companionSector(0);
const WHITE = new THREE.Color(0xffffff);
const HIT = new THREE.Color(0xff9d99);

/** 一只棋盘伙伴共享源网格和贴图，独立持有颜色、可见朝向与一个连续的动画时钟。 */
export function createCompanionActor(gltf, kind) {
  const root = new THREE.Group();
  root.name = 'companion-art';
  const views = {};
  for (const scene of gltf.scenes) {
    const mesh = scene.children[0].clone();
    mesh.material = mesh.material.clone();
    mesh.material.toneMapped = false;
    mesh.material.depthWrite = false;
    mesh.visible = scene.name === 'front';
    views[scene.name] = mesh;
    root.add(mesh);
  }
  const mixer = new THREE.AnimationMixer(root);
  const clips = Object.fromEntries(gltf.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
  let visible = views.front;
  let playing = null;
  let lastKey;

  /** 仅绘制当前这一面。其余视图同步采样步态，露出背部时不重播第一步。 */
  function update(motion, delta) {
    const sector = motion.sector ?? FRONT;
    const nextMesh = views[sector.view];
    if (visible !== nextMesh) {
      visible.visible = false;
      nextMesh.visible = true;
      visible = nextMesh;
    }
    visible.scale.x = viewScaleX(kind, sector);
    const name = motion.action === 'walk' ? 'walk' : 'idle';
    const next = clips[name];
    if (playing !== next) {
      next.reset();
      next.time = motion.t % next.getClip().duration;
      next.play();
      if (playing) next.crossFadeFrom(playing, 0.16, false);
      playing = next;
    } else if (lastKey !== motion.key && motion.action === name) {
      next.reset().play();
    }
    lastKey = motion.key;
    mixer.update(Math.min(delta, 0.1));
    const flash = motion.action === 'hit' ? (1 - motion.progress) ** 2 : 0;
    visible.material.color.lerpColors(WHITE, HIT, flash);
  }

  /** 只释放这只伙伴持有的运行资源，其他同款角色还能继续使用原纹理和几何。 */
  function dispose() {
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    for (const mesh of root.children) mesh.material.dispose();
  }

  return { root, update, dispose };
}
