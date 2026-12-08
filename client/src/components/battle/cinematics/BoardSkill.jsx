/** 仙山技能实体。起手贴在实际牌面，行迹和受术效果随当前对象的位置、朝向与身形更新。 */
import React, { useLayoutEffect, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import atlasUrl from '../../../assets/skill-cg/board/motifs.webp';
import { CARD_HEIGHT, CARD_WIDTH } from '../layout';
import { flightPoint, phase, starfirePulse } from './skillMotion';

const SEGMENTS = 16;

/** 让受术效果平滑展开，在开始和结束时逐渐减速。 */
const ramp = (x) => x * x * (3 - 2 * x);

/** 取即梦透明图集中本技能的一格，飞行与命中可以各自变形或旋转。 */
function motif(atlas, column, row) {
  const map = atlas.clone();
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(1 / 6, .5);
  map.offset.set(column / 6, row ? 0 : .5);
  map.needsUpdate = true;
  return map;
}

/** 用同一行迹的最近一段拖尾；笔锋和根部都收窄，不覆盖两个对象之间的棋盘。 */
function makeTrail(color, root) {
  const geo = new THREE.BufferGeometry();
  const vertices = new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * 6), 3);
  vertices.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', vertices);
  const indices = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const k = i * 2;
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  geo.setIndex(indices);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  root.add(mesh);
  return mesh;
}

/** 所有物件只属于这一发技能，复用图集像素；离场时释放材质和缓冲区。 */
function createEffect(shot, spec, atlas) {
  const root = new THREE.Group();
  const flight = motif(atlas, spec.column, 0);
  const impact = motif(atlas, spec.column, 1);

  /** 用透明原画制作朝向镜头的小物件，层次由与人物的实际距离和绘制顺序共同决定。 */
  function sprite(map, order = 2) {
    const material = new THREE.SpriteMaterial({ map, depthWrite: false, transparent: true, toneMapped: false });
    const node = new THREE.Sprite(material);
    node.renderOrder = order;
    root.add(node);
    return node;
  }

  const source = new THREE.Group();
  const shape = new THREE.Shape();
  const w = CARD_WIDTH / 2 + .05;
  const h = CARD_HEIGHT / 2 + .05;
  shape.moveTo(-w, -h);
  shape.lineTo(w, -h);
  shape.lineTo(w, h);
  shape.lineTo(-w, h);
  shape.closePath();
  const hole = new THREE.Path();
  const edge = .035;
  hole.moveTo(-w + edge, -h + edge);
  hole.lineTo(-w + edge, h - edge);
  hole.lineTo(w - edge, h - edge);
  hole.lineTo(w - edge, -h + edge);
  hole.closePath();
  shape.holes.push(hole);
  const border = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({
    color: shot.color, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }));
  border.position.z = .025;
  source.add(border);
  root.add(source);
  const ring = new THREE.Mesh(new THREE.RingGeometry(.93, 1, 56), new THREE.MeshBasicMaterial({
    color: shot.color, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }));
  ring.rotation.x = -Math.PI / 2;
  root.add(ring);
  const charge = sprite(flight);
  const land = sprite(impact, 4);
  const accent = sprite(flight, 4);
  const heads = Array.from({ length: spec.count }, () => ({ art: sprite(flight), trail: makeTrail(shot.color, root) }));
  root.traverse((node) => { node.raycast = () => {}; });
  return { root, flight, impact, source, border, ring, charge, land, accent, heads,
    from: new THREE.Vector3(), to: new THREE.Vector3(), feet: new THREE.Vector3(), size: new THREE.Vector3(),
    p: new THREE.Vector3(), q: new THREE.Vector3(), normal: new THREE.Vector3(), eye: new THREE.Vector3(),
    box: new THREE.Box3(), cardScale: new THREE.Vector3() };
}

/** 从本帧牌体和灵伴真实可见的原画网格取锚点，排除头上的数字与状态标记。 */
function bindObjects(fx, shot, cards, avatars) {
  const caster = cards[shot.side][shot.slot]?.current;
  const target = shot.target.kind === 'card' ? cards[shot.target.side][shot.targetSlot]?.current : avatars[shot.target.side]?.current;
  if (!caster || !target) return false;
  caster.updateWorldMatrix(true, false);
  caster.matrixWorld.decompose(fx.source.position, fx.source.quaternion, fx.cardScale);
  fx.source.scale.copy(fx.cardScale);
  caster.localToWorld(fx.from.set(0, CARD_HEIGHT * .12, .09));
  target.getWorldPosition(fx.feet);
  fx.size.set(CARD_WIDTH, CARD_HEIGHT, CARD_WIDTH);
  if (shot.target.kind === 'avatar') {
    const body = target.getObjectByName('companion-art')?.children.find((part) => part.visible);
    if (body) {
      body.updateWorldMatrix(true, false);
      if (!body.geometry.boundingBox) body.geometry.computeBoundingBox();
      fx.box.copy(body.geometry.boundingBox).applyMatrix4(body.matrixWorld);
      fx.box.getCenter(fx.feet);
      fx.feet.y = fx.box.min.y;
      fx.box.getSize(fx.size);
    } else {
      fx.size.set(.9, 1.3, .6);
    }
  }
  return true;
}

/** 将物件的世界坐标投到两个很小的文字标记上，镜头缩放和手机布局共用同一投影。 */
function placeLabels(fx, stage, camera, viewport) {
  if (!stage) return;
  fx.p.copy(fx.from).project(camera);
  const sx = Math.round((fx.p.x + 1) * viewport.width / 2);
  const sy = Math.round((1 - fx.p.y) * viewport.height / 2) + 14;
  fx.q.copy(fx.feet);
  fx.q.y += fx.size.y + .10;
  fx.q.project(camera);
  const tx = Math.round((fx.q.x + 1) * viewport.width / 2);
  const ty = Math.round((1 - fx.q.y) * viewport.height / 2) - 3;
  stage.dataset.bound = 'true';
  for (const [key, value] of [['--sx', sx], ['--sy', sy], ['--tx', tx], ['--ty', ty]]) {
    const px = value + 'px';
    if (stage.style.getPropertyValue(key) !== px) stage.style.setProperty(key, px);
  }
}

/** 沿施法牌到受术者的一小截弧线画透视拖尾，剑锋和水滴不会反向或越过目标。 */
function trace(fx, node, u, spec, spread, camera) {
  const points = node.geometry.attributes.position;
  const tail = Math.max(0, u - .34);
  for (let i = 0; i <= SEGMENTS; i++) {
    const k = i / SEGMENTS;
    const at = tail + (u - tail) * k;
    flightPoint(fx.from, fx.to, at, spec.lift, spread, fx.p);
    flightPoint(fx.from, fx.to, Math.min(1, at + .007), spec.lift, spread, fx.q);
    fx.normal.crossVectors(fx.q.sub(fx.p), fx.eye.copy(camera.position).sub(fx.p)).normalize();
    const width = (.018 + spec.size * .039) * Math.sin(Math.PI * k) * Math.min(1, u * 8);
    points.setXYZ(i*2, fx.p.x + fx.normal.x*width, fx.p.y + fx.normal.y*width, fx.p.z + fx.normal.z*width);
    points.setXYZ(i*2+1, fx.p.x - fx.normal.x*width, fx.p.y - fx.normal.y*width, fx.p.z - fx.normal.z*width);
  }
  points.needsUpdate = true;
}

/** 让导向明确的叶剑按镜头里的真实切线旋转，近远方向也能看见剑尖。 */
function aimBlade(fx, node, camera, viewport, u, spec) {
  fx.p.copy(node.position).project(camera);
  flightPoint(fx.from, fx.to, Math.min(1, u + .015), spec.lift, 0, fx.q).project(camera);
  node.material.rotation = Math.atan2((fx.q.y - fx.p.y) * viewport.height, (fx.q.x - fx.p.x) * viewport.width);
}

/** 命中后，各技能沿实际轮廓呈现自己的状态，黄土从脚边生芽，水牢从脚底向上闭合。 */
function showImpact(fx, key, t, hit, fade) {
  const { land, accent, feet, size, to } = fx;
  const grow = ramp(phase(hit, 0, .24));
  land.visible = hit > 0;
  accent.visible = false;
  if (!land.visible) return;
  land.position.copy(to);
  land.material.rotation = 0;
  land.material.opacity = fade;
  const pulse = Math.sin(Math.PI * hit);
  if (key === 'water-prison') {
    const h = size.y * (1.16 * grow + .06);
    land.scale.set(Math.max(size.x, size.z, size.y * .66) * 1.35, h, 1);
    land.position.copy(feet);
    land.position.y += h * .48;
    land.material.opacity *= .83;
  } else if (key === 'loess') {
    const h = size.y * (.10 + .48 * grow);
    land.position.copy(feet);
    land.position.x += size.x * .25;
    land.position.y += h * .52;
    land.scale.setScalar(h);
  } else if (key === 'leaf-sword') {
    land.scale.setScalar(size.y * (.20 + .13 * pulse));
    land.position.x += hit * .42;
    land.position.y += .28 * pulse - .14 * hit;
    land.material.rotation = hit * 2.3;
    accent.visible = hit < .49;
    accent.position.copy(to);
    accent.scale.set(size.y * .90, size.y * .43, 1);
    accent.material.rotation = -.85;
    accent.material.opacity = (1 - phase(hit, .12, .49)) * fade;
  } else if (key === 'starfire') {
    const beat = starfirePulse(t);
    land.scale.setScalar(size.y * (.30 + .37 * beat));
    land.material.opacity *= .68 + .32 * beat;
    land.material.rotation = .25 * hit;
  } else if (key === 'molten-metal') {
    const h = size.y * (.36 + .42 * pulse) * grow;
    land.scale.setScalar(h * 1.32);
    land.position.y += h * .21;
  } else {
    land.scale.setScalar(size.y * (.36 + .18 * Math.sin(t * 29) ** 2) * grow);
    land.material.rotation = .16 * Math.sin(t * 34);
  }
}

/** 场内共用一次时间采样，起手、飞行、受术与定格完全一致。 */
function drawSkill(fx, cast, camera, size, t) {
  const spec = cast.media;
  const key = cast.shot.film;
  const fade = 1 - phase(t, .88, 1);
  const hit = phase(t, spec.land, .94);
  fx.to.copy(fx.feet);
  fx.to.y += cast.shot.target.kind === 'avatar' ? fx.size.y * spec.aim : .07;
  fx.border.material.opacity = (.43 + .54 * Math.sin(Math.min(1, t / spec.launch) * Math.PI)) * fade;
  fx.charge.position.copy(fx.from);
  fx.charge.position.y += .14;
  fx.charge.scale.setScalar((key === 'leaf-sword' ? .68 : .38) * (.60 + .50 * Math.sin(Math.PI * Math.min(1, t / spec.launch))));
  fx.charge.material.opacity = (1 - .76 * phase(t, spec.launch, spec.land)) * fade;
  fx.ring.position.copy(fx.feet);
  fx.ring.position.y += .035;
  const radius = Math.max(.34, Math.max(fx.size.x, fx.size.z) * .55);
  fx.ring.scale.setScalar(radius * (1 + .16 * Math.sin(hit * Math.PI)));
  fx.ring.material.opacity = (.23 + .40 * Math.sin(hit * Math.PI)) * fade;
  fx.heads.forEach(({ art, trail }, index) => {
    const u = phase(t - index * spec.gap, spec.launch, spec.land);
    const spread = spec.spread * (index - (spec.count - 1) / 2);
    art.visible = trail.visible = u > 0 && u < 1;
    if (!art.visible) return;
    flightPoint(fx.from, fx.to, u, spec.lift, spread, art.position);
    art.scale.setScalar(spec.size);
    if (key === 'leaf-sword') aimBlade(fx, art, camera, size, u, spec);
    if (key === 'ignite') art.material.rotation = .25 * Math.sin(u * 8);
    if (key === 'loess') art.material.rotation = index + u * 2;
    trail.material.opacity = .80;
    trace(fx, trail, u, spec, spread, camera);
  });
  showImpact(fx, key, t, hit, fade);
  placeLabels(fx, cast.stage.current, camera, size);
}

/** 只挂载本次施法的特效，小人走开、牌体挪位或回放略过均在同一帧反映。 */
export default function BoardSkill({ cast, cards, avatars }) {
  const atlas = useLoader(THREE.TextureLoader, atlasUrl);
  const group = useRef();
  const current = useRef();
  useLayoutEffect(() => {
    const parent = group.current;
    const fx = createEffect(cast.shot, cast.media, atlas);
    current.current = fx;
    parent.add(fx.root);
    return () => {
      parent.remove(fx.root);
      fx.root.traverse((node) => {
        if (node.isMesh && !node.isSprite) node.geometry.dispose();
        node.material?.dispose();
      });
      fx.flight.dispose();
      fx.impact.dispose();
      current.current = null;
    };
  }, [cast.key, atlas]);
  useFrame(({ camera, size }) => {
    const fx = current.current;
    if (!fx) return;
    fx.root.visible = bindObjects(fx, cast.shot, cards, avatars);
    if (!fx.root.visible) return;
    const t = cast.still ?? (cast.reduced ? .74 : phase(performance.now(), cast.started, cast.started + cast.duration));
    drawSkill(fx, cast, camera, size, t);
  });
  return <group ref={group} />;
}
