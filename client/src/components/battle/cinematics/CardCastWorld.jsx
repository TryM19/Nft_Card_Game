/** 仙山出牌 CG 的实时镜头。轨迹从亮牌落点发出，追随真实的小人坐标；定格审核也使用同一套逐帧计算。 */
import React, { Suspense, useLayoutEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import { placedTransform } from '../cards';
import { FACE_ART_UV } from '../cardTexture';
import BoardSkill from './BoardSkill';
import { inkApparition } from './castMaterials';
import { CAST_FORMS, castKit } from './castSculptures';

const TAU = 2 * Math.PI;
const SAMPLES = 31;
const MOTION = {
  flame: { lift: 1.53, twist: 0.16, width: 0.13 },
  metal: { lift: 1.85, twist: 0.32, width: 0.10 },
  leaf: { lift: 0.98, twist: 0.10, width: 0.085 },
  water: { lift: 1.38, twist: 0.29, width: 0.095 },
  stars: { lift: 2.54, twist: 0.21, width: 0.075 },
  earth: { lift: 0.78, twist: 0.16, width: 0.095 },
  sigil: { lift: 1.18, twist: 0.15, width: 0.09 },
};

/** 把时间片段转换成 0～1，平滑进退场。 */
const range = (t, from, to) => THREE.MathUtils.clamp((t - from) / (to - from), 0, 1);
const ease = (x) => x * x * (3 - 2 * x);

/** 每道流光复用同一个缓冲区，沿镜头可见的法线展开，避免横屏和竖屏下变成一条细线。 */
const ribbon = (material) => {
  const geometry = new THREE.BufferGeometry();
  const points = new THREE.BufferAttribute(new Float32Array(SAMPLES * 6), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', points);
  const indices = [];

  for (let i = 0; i < SAMPLES - 1; i += 1) {
    const k = i * 2;
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }

  geometry.setIndex(indices);
  const node = new THREE.Mesh(geometry, material);
  node.frustumCulled = false;
  node.raycast = () => {};
  return node;
};

/** 同一弧线分成笔锋和两根丝，起点和终点始终是场内坐标。 */
const pointOnArc = (world, u, strand, out) => {
  const { source, target, motion, shot } = world;
  const arch = Math.sin(Math.PI * u);
  const turn = u * TAU * (shot.form === 'metal' || shot.form === 'water' ? 1.5 : 0.6) + strand * 2.1;
  out.lerpVectors(source, target, u);
  out.x += arch * (0.24 + Math.cos(turn) * motion.twist * strand);
  out.y += arch * motion.lift + Math.sin(turn) * arch * motion.twist * strand + 0.34 * u;
};

/** 更新带状笔触的宽度和尖端，两条副线比主笔细。 */
const drawRibbon = (world, node, strand, lead, tail, camera) => {
  const { p, next, normal, toEye } = world;
  const points = node.geometry.attributes.position;

  for (let i = 0; i < SAMPLES; i += 1) {
    const k = i / (SAMPLES - 1);
    const u = THREE.MathUtils.lerp(tail, lead, k);
    pointOnArc(world, u, strand, p);
    pointOnArc(world, u + 0.002, strand, next);
    normal.crossVectors(next.sub(p), toEye.copy(camera.position).sub(p)).normalize();
    const w = world.motion.width * (strand ? 0.30 : 1) * Math.pow(Math.sin(Math.PI * k), 0.65);
    points.setXYZ(i * 2, p.x + normal.x * w, p.y + normal.y * w, p.z + normal.z * w);
    points.setXYZ(i * 2 + 1, p.x - normal.x * w, p.y - normal.y * w, p.z - normal.z * w);
  }

  points.needsUpdate = true;
};

/** 取桌牌的准确落点。卡牌本身和演出都使用同轮、同座位的甩牌偏移。 */
const readCard = (world, side, position, out) => {
  placedTransform({ side, slot: position, round: world.shot.round, tossed: true }, world.placement);
  return out.copy(world.placement.position);
};

/** 辅助与技能同时使用时，另画一条从辅助牌通往主牌的细线，主镜头仍去技能对象。 */
const assistLink = (world) => {
  const { shot, kit } = world;
  if (shot.assist == null) return null;
  const from = readCard(world, shot.side, shot.position, new THREE.Vector3());
  const to = readCard(world, shot.side, shot.assist, new THREE.Vector3());
  const mid = from.clone().lerp(to, 0.5);
  mid.y += 0.39;
  const group = new THREE.Group();
  kit.stroke(group, [from.toArray(), mid.toArray(), to.toArray()], 0.026, kit.materials.light);
  const mark = kit.ring(group, 0.55, 0, kit.materials.mist);
  mark.position.copy(to);
  mark.position.y += 0.07;
  world.root.add(group);
  return group;
};

/** 读取实际目标。小人行走时每帧跟随；地脉固定在本方半阵，辅助特效落在主牌上。 */
const locate = (world, avatars) => {
  const { shot, source, target } = world;
  readCard(world, shot.side, shot.position, source);
  const aim = shot.target;
  if (aim.kind === 'card') readCard(world, aim.side, aim.position, target);
  else if (aim.kind === 'avatar' && avatars[aim.side].current) target.copy(avatars[aim.side].current.position);
  else target.set(source.x * 0.36, 0, (aim.side === 'me' ? 1 : -1) * 1.85);
  source.y += 0.17;
  target.y += 0.095;
};

/** 落点的叶屑、熔滴、飞砂和火星共用一次实例绘制。角度由序号决定，定格时可复现。 */
const scatter = (world, t) => {
  const { dust, dummy, shot } = world;
  dust.visible = t > 0 && t < 1;
  if (!dust.visible) return;

  for (let i = 0; i < dust.count; i += 1) {
    const a = i * 2.39996;
    const v = ((i * 7) % 17) / 17;
    const k = range(t, v * 0.2, 1);
    const radius = (0.29 + k * (0.62 + v * 0.86));
    const height = Math.sin(k * Math.PI) * (0.67 + v * 1.07);
    dummy.position.set(Math.cos(a) * radius, height + 0.06, Math.sin(a) * radius);
    dummy.rotation.set(a + k * 2.1, k * 4.6, a + k);
    const size = (0.035 + 0.066 * v) * Math.sin(Math.PI * k);
    dummy.scale.set(size, size * (shot.form === 'leaf' || shot.form === 'stars' ? 2.6 : 1.35), size * 0.76);
    dummy.updateMatrix();
    dust.setMatrixAt(i, dummy.matrix);
  }

  dust.instanceMatrix.needsUpdate = true;
};

/** 构造单次镜头，物体与画笔缓存随镜头销毁。 */
const makeWorld = (shot, face) => {
  const kit = castKit(shot);
  const { materials: m } = kit;
  const root = new THREE.Group();
  const origin = new THREE.Group();
  const head = new THREE.Group();
  const impact = new THREE.Group();
  const bloom = kit.ring(root, 1, 0, m.mist, true);
  const ribbons = [m.trail, m.light, m.mist].map(ribbon);
  root.add(origin, head, impact, ...ribbons);
  kit.ring(origin, 0.57, 0.04, m.body, true);
  kit.ring(origin, 0.70, 0.05, m.light);
  CAST_FORMS[shot.form]({ head, impact, kit, shot });
  const ink = inkApparition(face, FACE_ART_UV, shot);
  const painting = kit.mesh(root, new THREE.PlaneGeometry(2.8, 1.66), ink);
  painting.visible = Boolean(face);
  const halo = new THREE.Sprite(m.aura);
  halo.scale.setScalar(1.55);
  halo.raycast = () => {};
  head.add(halo);
  const sheen = kit.mesh(impact, new THREE.PlaneGeometry(3.2, 3.2), m.floor, [0, 0.01, 0]);
  sheen.rotation.x = -Math.PI / 2;
  const dust = new THREE.InstancedMesh(kit.shapes.shard, m.light, 26);
  dust.frustumCulled = false;
  dust.raycast = () => {};
  dust.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(dust);
  const vectors = Array.from({ length: 6 }, () => new THREE.Vector3());
  const [source, target, p, next, normal, toEye] = vectors;

  return {
    shot, root, origin, head, impact, bloom, dust, ribbons, kit, painting, ink, motion: MOTION[shot.form],
    source, target, p, next, normal, toEye, dummy: new THREE.Object3D(),
    placement: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() },
  };
};

/** 按同一个时间写出起势、飞行、命中和余韵；减少动态效果与集中审核可以固定时间。 */
const pose = (world, t, camera) => {
  const { head, origin, impact, bloom, dust, ribbons, shot, kit } = world;
  const lead = ease(range(t, 0.11, 0.64));
  const tail = ease(range(t, 0.28, 0.79));
  const burst = range(t, 0.54, 1);
  const strength = ease(range(t, 0, 0.10)) * (1 - ease(range(t, 0.79, 1)));
  for (const m of Object.values(kit.materials)) {
    m.opacity = m.userData.strength * strength;
    if (m.isShaderMaterial) {
      m.uniforms.opacity.value = m.opacity;
      m.uniforms.time.value = t;
    }
  }

  origin.position.copy(world.source);
  if (world.assist) world.assist.visible = t > 0.08 && t < 0.59;
  origin.scale.setScalar(0.58 + 0.54 * Math.sin(Math.PI * t));
  world.painting.visible = Boolean(world.ink.uniforms.painting.value) && t > 0 && t < 0.56;
  world.painting.position.copy(world.source);
  world.painting.position.y += 0.48 + 0.83 * ease(range(t, 0, 0.50));
  world.painting.quaternion.copy(camera.quaternion);
  world.ink.uniforms.phase.value = t;
  ribbons.forEach((node, strand) => drawRibbon(world, node, strand, lead, tail, camera));
  pointOnArc(world, lead, 0, head.position);
  head.visible = t < 0.75;
  head.scale.setScalar((0.24 + ease(range(t, 0, 0.18)) * 0.87) * (1 - ease(range(t, 0.60, 0.76))));

  if (shot.form === 'leaf') {
    pointOnArc(world, lead + 0.01, 0, world.next);
    head.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, world.next.sub(head.position).normalize());
  } else head.rotation.y = t * (shot.form === 'flame' ? 1.4 : 4.2);

  impact.visible = burst > 0;
  impact.position.copy(world.target);
  impact.scale.setScalar(0.04 + ease(range(burst, 0, 0.46)) * 1.12);
  if (shot.form === 'water' || shot.form === 'metal') impact.rotation.y = burst * 0.93;
  bloom.position.copy(world.target);
  bloom.position.y += 0.025;
  bloom.visible = burst > 0;
  bloom.scale.setScalar(0.31 + ease(burst) * 1.36);
  dust.position.copy(world.target);
  scatter(world, burst);
};

/** 正式场景只在演出期间挂载这一组；不参加鼠标拾取。 */
const OrdinaryCast = ({ cast, avatars, face }) => {
  const holder = useRef();
  const current = useRef();
  const start = useRef(0);

  useLayoutEffect(() => {
    const world = makeWorld(cast.shot, face);
    world.assist = assistLink(world);
    const group = holder.current;
    group.add(world.root);
    current.current = world;
    start.current = performance.now();

    return () => {
      group.remove(world.root);
      current.current = null;
      world.ribbons.forEach((node) => node.geometry.dispose());
      world.dust.dispose();
      world.ink.dispose();
      world.kit.dispose();
    };
  }, [cast.key, face]);

  useFrame(({ camera }) => {
    const world = current.current;
    if (!world) return;
    const t = cast.still ?? (cast.reduced ? 0.74 : Math.min(1, (performance.now() - start.current) / cast.duration));
    locate(world, avatars);
    pose(world, t, camera);
  });

  return <group ref={holder} />;
};

/** 技能绑定到实际场内对象，普通攻防仍使用原来的出牌动作。 */
const CardCastWorld = (props) => (
  props.cast.media
    ? <Suspense fallback={null}><BoardSkill {...props} /></Suspense>
    : <OrdinaryCast {...props} />
);

export default CardCastWorld;
