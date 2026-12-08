/**
 * 战场正中的法阵（前端美化第 3 步，10-30 用户要求）：划出出牌区，出的牌摆在它里面。
 * 法阵底纹用场景贴图，外圈和五行阵图仍由 canvas 绘制；左键点法阵交给外面（拿着牌时 = 去放牌）。
 *
 * 11-09（UI 重构 3.1，docs/UI重构-进度.md）：紫色发光的五芒星换成「五行阵」，颜色从场景取（scenes.js）：
 *   - 外圈（慢慢转）：金色的双环、一圈刻度、十二地支、每 30° 一颗小金菱
 *   - 里面的五行图（不转）：五个点按相生顺序顺时针排（火在对面，然后 土 金 水 木），
 *     外面的五边形是相生（金线，边上有箭头），里面的五角星是相克（墨线，箭头指向被克的一方）；
 *     五个点是五行的颜色，中间写字
 *   - 法阵底下一块颜色略深的石面，让纹样在石台上看得清
 *   - active（小人拿着牌）时：底下亮起一圈淡金色的光、边上的光幕变亮一闪一闪、飘的光点变多，提示「走进来就能放牌」
 *   画法从「白色纹样 + 叠加发光」改成「直接画颜色、正常叠放」，在浅色的石台上才看得见、不刺眼
 */
import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import { getPaintedMagicCircleBase } from './environments/xianshan/painted';
import { MAGIC_RADIUS } from './layout';

const PARTICLES = 260;
const RISE_HEIGHT = 1.7;
const KAI = '"KaiTi", "STKaiti", "Kaiti SC", serif';
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

// 五行图上五个点的顺序：从对面（画布上方）开始顺时针，正好是相生的顺序 火 → 土 → 金 → 水 → 木
const NODES = ['火', '土', '金', '水', '木'];

// 相克：火克金、金克木、木克土、土克水、水克火（每一对是 [克的, 被克的]）
const OVERCOMES = [['火', '金'], ['金', '木'], ['木', '土'], ['土', '水'], ['水', '火']];

const textures = {}; // 整个页面共用的法阵贴图：场景 + 名字 → 贴图

/** 新建一张方形画布（原点挪到正中），交给 draw(ctx, 半径) 画，画完做成贴图（sRGB） */
const canvasTexture = (draw) => {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.translate(size / 2, size / 2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  draw(ctx, size / 2 - 8);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
};

/** 画一个圆环（颜色、线宽由调用的地方给） */
const ring = (ctx, radius, width, color) => {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
};

/** 在 (x, y) 画一个朝 angle 方向的小箭头（两笔），size 是箭头长短 */
const arrowHead = (ctx, x, y, angle, size) => {
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(angle - 0.5) * size, y - Math.sin(angle - 0.5) * size);
  ctx.lineTo(x, y);
  ctx.lineTo(x - Math.cos(angle + 0.5) * size, y - Math.sin(angle + 0.5) * size);
  ctx.stroke();
};

/** 外圈（会慢慢转）：金色双环、刻度（每 10 道一道长的）、十二地支、每 30° 一颗小金菱 */
const getOuterTexture = (scene) => {
  const key = `${scene.id}-outer`;

  if (textures[key]) {
    return textures[key];
  }

  const { gold, ink } = scene.colors;

  textures[key] = canvasTexture((ctx, r) => {
    ring(ctx, r * 0.985, 8, gold);
    ring(ctx, r * 0.935, 3, gold);
    ring(ctx, r * 0.8, 2, gold);

    // 刻度：在两道金环之间
    ctx.strokeStyle = ink;

    for (let i = 0; i < 120; i += 1) {
      const angle = (i / 120) * Math.PI * 2;
      const inner = r * (i % 10 === 0 ? 0.935 : 0.95);
      ctx.lineWidth = i % 10 === 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * r * 0.97, Math.sin(angle) * r * 0.97);
      ctx.stroke();
    }

    // 十二地支：写在里面那道带子里，字头朝外
    ctx.fillStyle = ink;
    ctx.font = `bold ${Math.round(r * 0.085)}px ${KAI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    BRANCHES.forEach((branch, i) => {
      const angle = (i / BRANCHES.length) * Math.PI * 2;
      ctx.save();
      ctx.rotate(angle);
      ctx.translate(0, -r * 0.868);
      ctx.fillText(branch, 0, 0);
      ctx.restore();
    });

    // 每 30° 一颗小金菱（在两个地支中间）
    ctx.fillStyle = gold;

    for (let i = 0; i < 12; i += 1) {
      ctx.save();
      ctx.rotate(((i + 0.5) / 12) * Math.PI * 2);
      ctx.translate(0, -r * 0.868);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-7, -7, 14, 14);
      ctx.restore();
    }
  });

  return textures[key];
};

/** 五行图上一个点的位置：从画布上方开始顺时针，每隔 72° 一个；radius 是到圆心的距离 */
const nodePoint = (element, radius) => {
  const angle = -Math.PI / 2 + (NODES.indexOf(element) * Math.PI * 2) / NODES.length;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
};

/**
 * 里面的五行图（不转）：相生的金色五边形（每条边中间一个箭头，顺着相生的方向）、
 * 相克的墨色五角星（箭头靠近被克的一方）、中间的细双环、五个五行色的圆点（中间写字）
 */
const getArrayTexture = (scene) => {
  const key = `${scene.id}-array`;

  if (textures[key]) {
    return textures[key];
  }

  const { gold, ink } = scene.colors;

  textures[key] = canvasTexture((ctx, r) => {
    const nodeRing = r * 0.78;
    const nodeSize = r * 0.088;

    // 中间的细双环
    ring(ctx, r * 0.2, 3, gold);
    ring(ctx, r * 0.16, 1.5, gold);

    // 相克：五角星的五笔，箭头放在快到被克的点的地方
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.8;

    OVERCOMES.forEach(([from, to]) => {
      const [x1, y1] = nodePoint(from, nodeRing);
      const [x2, y2] = nodePoint(to, nodeRing);
      const angle = Math.atan2(y2 - y1, x2 - x1);
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      const tipX = x2 - Math.cos(angle) * (nodeSize + 22);
      const tipY = y2 - Math.sin(angle) * (nodeSize + 22);
      ctx.lineWidth = 5;
      arrowHead(ctx, tipX, tipY, angle, 26);
    });

    ctx.globalAlpha = 1;

    // 相生：五边形，按 火 → 土 → 金 → 水 → 木 → 火 的顺序连，每条边中间一个箭头
    ctx.strokeStyle = gold;

    NODES.forEach((element, k) => {
      const next = NODES[(k + 1) % NODES.length];
      const [x1, y1] = nodePoint(element, nodeRing);
      const [x2, y2] = nodePoint(next, nodeRing);
      const angle = Math.atan2(y2 - y1, x2 - x1);
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.lineWidth = 7;
      arrowHead(ctx, (x1 + x2) / 2 + Math.cos(angle) * 14, (y1 + y2) / 2 + Math.sin(angle) * 14, angle, 30);
    });

    // 五个点：五行色的圆、金边、中间写字（金的颜色太浅，字用墨色）
    ctx.font = `bold ${Math.round(nodeSize * 1.25)}px ${KAI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    NODES.forEach((element) => {
      const [x, y] = nodePoint(element, nodeRing);
      ctx.beginPath();
      ctx.arc(x, y, nodeSize, 0, Math.PI * 2);
      ctx.fillStyle = scene.elements[element];
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = gold;
      ctx.stroke();
      ctx.fillStyle = element === '金' ? ink : '#F7F3EA';
      ctx.fillText(element, x, y + nodeSize * 0.06);
    });
  });

  return textures[key];
};

/** 拿着牌时底下亮起的那圈光：中间透明、靠外一圈淡金色、再往外淡掉 */
const getGlowTexture = () => {
  if (!textures.glow) {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255, 244, 214, 0)');
    gradient.addColorStop(0.62, 'rgba(255, 244, 214, 0.08)');
    gradient.addColorStop(0.86, 'rgba(255, 236, 190, 0.55)');
    gradient.addColorStop(1, 'rgba(255, 236, 190, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    textures.glow = new THREE.CanvasTexture(canvas);
  }

  return textures.glow;
};

/** 光幕的贴图：竖着的渐变，底下亮、往上淡出 */
const getCurtainTexture = () => {
  if (!textures.curtain) {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 256, 0, 0);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
    gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.3)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 4, 256);
    textures.curtain = new THREE.CanvasTexture(canvas);
  }

  return textures.curtain;
};

/** 光点的贴图：中间亮、往外透明的小圆 */
const getMoteTexture = () => {
  if (!textures.mote) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(0.3, 'rgba(255, 255, 255, 0.5)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    textures.mote = new THREE.CanvasTexture(canvas);
  }

  return textures.mote;
};

/**
 * 准备光点：每个光点一个起点（角度、半径，多数靠近法阵边上）、上升速度、起始进度、颜色（淡金 / 白），
 * 加上点的位置和颜色（带透明度）两个缓冲区，每一帧在 useFrame 里改
 */
const createMotes = () => {
  const gold = new THREE.Color('#F3DFA2');
  const white = new THREE.Color('#FFFFFF');

  const motes = Array.from({ length: PARTICLES }, (_, i) => ({
    angle: Math.random() * Math.PI * 2,
    radius: MAGIC_RADIUS * (0.5 + 0.5 * Math.sqrt(Math.random())),
    speed: 0.2 + Math.random() * 0.35,
    phase: Math.random(),
    color: i % 2 === 0 ? gold : white,
  }));

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PARTICLES * 3), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(PARTICLES * 4), 4));
  return { motes, geometry };
};

/**
 * 五行阵（说明见文件开头）。scene：这局的场景（颜色）；active：小人拿着牌、可以放牌；onClick：左键点法阵
 */
const MagicCircle = ({ scene, active, onClick }) => {
  const outer = useRef();
  const glowRing = useRef();
  const curtain = useRef();
  const glow = useRef(0);
  const { motes, geometry } = useMemo(createMotes, []);
  const { map: baseTexture } = getPaintedMagicCircleBase();

  // 每一帧：外圈慢慢转 → 亮度朝「拿着牌亮、没拿暗」缓动 → 底下的光圈、光幕跟着亮、一闪一闪 → 光点往上飘
  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const dt = Math.min(delta, 0.05);
    outer.current.rotation.z -= dt * 0.03;

    glow.current += ((active ? 1 : 0) - glow.current) * (1 - Math.exp(-dt * 6));
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    glowRing.current.material.opacity = glow.current * (0.55 + 0.35 * pulse);
    curtain.current.material.opacity = 0.06 + glow.current * (0.22 + 0.16 * pulse);

    const positions = geometry.attributes.position.array;
    const colors = geometry.attributes.color.array;
    const speedUp = 1 + glow.current;

    motes.forEach((mote, i) => {
      const life = (t * mote.speed * 0.45 * speedUp + mote.phase) % 1;
      const angle = mote.angle + t * 0.12;
      positions[i * 3] = Math.cos(angle) * mote.radius;
      positions[i * 3 + 1] = life * RISE_HEIGHT;
      positions[i * 3 + 2] = Math.sin(angle) * mote.radius;
      colors[i * 4] = mote.color.r;
      colors[i * 4 + 1] = mote.color.g;
      colors[i * 4 + 2] = mote.color.b;
      colors[i * 4 + 3] = Math.sin(life * Math.PI) * (0.3 + 0.6 * glow.current);
    });

    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  });

  /** 左键点法阵：交给外面（不再往下传给地面） */
  const handleClick = (event) => {
    event.stopPropagation();
    onClick?.(event);
  };

  return (
    <group>
      {/* 法阵底纹（接左键点法阵） */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} onClick={handleClick}>
        <circleGeometry args={[MAGIC_RADIUS, 96]} />
        <meshBasicMaterial map={baseTexture} depthWrite={false} toneMapped={false} />
      </mesh>

      {/* 拿着牌时亮起的光圈 */}
      <mesh ref={glowRing} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <circleGeometry args={[MAGIC_RADIUS * 1.12, 96]} />
        <meshBasicMaterial
          map={getGlowTexture()}
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      {/* 外圈（慢慢转）、里面的五行图（不转） */}
      <mesh ref={outer} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[MAGIC_RADIUS, 96]} />
        <meshBasicMaterial map={getOuterTexture(scene)} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.016, 0]}>
        <circleGeometry args={[MAGIC_RADIUS, 96]} />
        <meshBasicMaterial map={getArrayTexture(scene)} transparent depthWrite={false} toneMapped={false} />
      </mesh>

      {/* 边上的光幕：平时几乎看不见，拿着牌时亮起来 */}
      <mesh ref={curtain} position={[0, 0.55, 0]}>
        <cylinderGeometry args={[MAGIC_RADIUS * 0.99, MAGIC_RADIUS * 0.99, 1.1, 96, 1, true]} />
        <meshBasicMaterial
          map={getCurtainTexture()}
          color={scene.colors.gold}
          transparent
          opacity={0.06}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      {/* 往上飘的光点 */}
      <points geometry={geometry} frustumCulled={false}>
        <pointsMaterial
          map={getMoteTexture()}
          size={0.12}
          vertexColors
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </points>
    </group>
  );
};

export default MagicCircle;
