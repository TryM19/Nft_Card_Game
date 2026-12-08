/**
 * 小人身上的技能效果特效（11-01 前端美化：对战动画第 2 项，用户选「其它对战动画」）：
 * 一方身上有效果、而且这一回合在效果的起止回合里，他的小人身上就一直带着对应的特效——
 *   持续掉血：橙色火星绕着身体往上冒（着火）；不能行动：头上几颗黄色星星转圈（眩晕）；
 *   重伤 / 削弱攻击 / 削弱防御：脚下一圈暗红 / 粉红 / 蓝色的光圈，一闪一闪；扣 Mana：蓝色光点从身上往下沉。
 * 另外有回血时冒一阵的绿色光点（HealBurst）。贴图都用 canvas 画，不用外部图片；挂在小人的 group 里，跟着小人走。
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const textures = {}; // 整个页面共用的特效贴图：名字 → 贴图

// 效果种类编号（规则合约 v1，见 chain/effects.js 的 EFFECT_KINDS）→ 特效的样子：
// motion 是 rise（往上冒）/ sink（往下沉）/ orbit（头上转圈）/ ring（脚下光圈）；count 粒子个数；size 粒子大小
const LOOKS = {
  2: { motion: 'rise', color: '#fb923c', count: 28, size: 0.16 },
  3: { motion: 'ring', color: '#dc2626' },
  4: { motion: 'ring', color: '#f472b6' },
  5: { motion: 'ring', color: '#38bdf8' },
  6: { motion: 'orbit', color: '#fde047', count: 5, size: 0.26 },
  7: { motion: 'sink', color: '#60a5fa', count: 20, size: 0.13 },
};

const HEAL_COLOR = '#4ade80';

/** 新建一张方形画布和它的贴图，交给 draw(ctx, 边长) 画 */
const canvasTexture = (size, draw) => {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext('2d'), size);
  return new THREE.CanvasTexture(canvas);
};

/** 发光的小圆点：中间亮、往外透明（火星、光点用） */
const getDotTexture = () => {
  if (!textures.dot) {
    textures.dot = canvasTexture(64, (ctx, size) => {
      const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
      gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.6)');
      gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    });
  }

  return textures.dot;
};

/** 五角星：一个角朝上，白色（用材质的颜色染黄），眩晕时头上转圈的星星用 */
const getStarTexture = () => {
  if (!textures.star) {
    textures.star = canvasTexture(64, (ctx, size) => {
      const center = size / 2;
      ctx.beginPath();

      for (let k = 0; k < 10; k += 1) {
        const radius = k % 2 === 0 ? size * 0.46 : size * 0.2;
        const angle = -Math.PI / 2 + (k * Math.PI) / 5;
        const x = center + Math.cos(angle) * radius;
        const y = center + Math.sin(angle) * radius;

        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 6;
      ctx.fill();
    });
  }

  return textures.star;
};

/**
 * 准备一群粒子：每个粒子的角度（绕小人一圈均匀分开再随机偏一点）、半径、速度、起始进度，
 * 和位置、颜色（带透明度）两个缓冲区，每一帧在 useFrame 里改
 */
const createParticles = (count) => {
  const items = Array.from({ length: count }, (_, i) => ({
    angle: (i / count) * Math.PI * 2 + Math.random() * 0.5,
    radius: 0.25 + Math.random() * 0.22,
    speed: 0.45 + Math.random() * 0.4,
    phase: Math.random(),
  }));

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 4), 4));
  return { items, geometry };
};

/** 一群粒子的材质：发光叠加、不挡后面的东西、颜色和透明度按每个粒子来 */
const ParticleMaterial = ({ texture, size }) => (
  <pointsMaterial
    map={texture}
    size={size}
    vertexColors
    transparent
    blending={THREE.AdditiveBlending}
    depthWrite={false}
    toneMapped={false}
  />
);

/**
 * 一直绕着小人的一群粒子：motion 是 rise（绕着身体往上冒、慢慢淡出）、sink（从身上往下沉、慢慢淡出）、
 * orbit（头上转圈，一直亮着）；color 颜色，count 个数，size 大小
 */
const Particles = ({ motion, color, count, size }) => {
  const { items, geometry } = useMemo(() => createParticles(count), [count]);
  const tint = useMemo(() => new THREE.Color(color), [color]);
  const texture = motion === 'orbit' ? getStarTexture() : getDotTexture();

  // 卸载时释放缓冲区
  useEffect(() => () => geometry.dispose(), [geometry]);

  // 每一帧：按 motion 摆每个粒子的位置、透明度
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const positions = geometry.attributes.position.array;
    const colors = geometry.attributes.color.array;

    items.forEach((item, i) => {
      const life = (t * item.speed + item.phase) % 1;
      let angle = item.angle + t * 0.6;
      let radius = item.radius;
      let y = 0.2 + life * 1.3;
      let alpha = Math.sin(life * Math.PI);
      if (motion === 'sink') y = 1.5 - life * 1.3;

      if (motion === 'orbit') {
        angle = item.angle + t * 2.6;
        radius = 0.38;
        y = 1.62 + Math.sin(t * 3 + item.phase * 6) * 0.04;
        alpha = 1;
      }

      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      colors[i * 4] = tint.r;
      colors[i * 4 + 1] = tint.g;
      colors[i * 4 + 2] = tint.b;
      colors[i * 4 + 3] = alpha;
    });

    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <ParticleMaterial texture={texture} size={size} />
    </points>
  );
};

/** 脚下的光圈：平铺在地上一点点，一闪一闪；radius 半径（几个光圈同时有时，一个比一个大） */
const GroundRing = ({ color, radius }) => {
  const mesh = useRef();

  // 一闪一闪（不同半径的光圈错开节奏）
  useFrame((state) => {
    mesh.current.material.opacity = 0.5 + Math.sin(state.clock.elapsedTime * 4 + radius * 10) * 0.3;
  });

  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
      <ringGeometry args={[radius - 0.07, radius, 48]} />
      <meshBasicMaterial
        color={color}
        transparent
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
};

/** 小人身上的全部效果特效：kinds 是现在生效的效果种类编号（已经去掉重复的）；不认识的种类不画 */
export const StatusEffects = ({ kinds }) => {
  const rings = kinds.filter((kind) => LOOKS[kind]?.motion === 'ring');

  return (
    <group>
      {kinds.map((kind) => {
        const look = LOOKS[kind];
        if (!look) return null;

        if (look.motion === 'ring') {
          return <GroundRing key={kind} color={look.color} radius={0.5 + rings.indexOf(kind) * 0.12} />;
        }

        return <Particles key={kind} motion={look.motion} color={look.color} count={look.count} size={look.size} />;
      })}
    </group>
  );
};

/** 回血时冒一阵的绿色光点（11-01）：一批光点错开一点先后，从脚边往上冒、散开、淡掉，大约 1.4 秒；之后由外面卸掉 */
export const HealBurst = () => {
  const { items, geometry } = useMemo(() => createParticles(24), []);
  const tint = useMemo(() => new THREE.Color(HEAL_COLOR), []);
  const born = useRef(null);

  // 卸载时释放缓冲区
  useEffect(() => () => geometry.dispose(), [geometry]);

  // 每一帧：按出生后过了多久摆每个光点
  useFrame((state) => {
    if (born.current === null) born.current = state.clock.elapsedTime;
    const age = state.clock.elapsedTime - born.current;
    const positions = geometry.attributes.position.array;
    const colors = geometry.attributes.color.array;

    items.forEach((item, i) => {
      const life = Math.min(1, Math.max(0, age / 1.1 - item.phase * 0.25));
      const radius = item.radius * (1 + life * 0.6);

      positions[i * 3] = Math.cos(item.angle) * radius;
      positions[i * 3 + 1] = 0.2 + life * 1.6 * item.speed * 1.4;
      positions[i * 3 + 2] = Math.sin(item.angle) * radius;
      colors[i * 4] = tint.r;
      colors[i * 4 + 1] = tint.g;
      colors[i * 4 + 2] = tint.b;
      colors[i * 4 + 3] = life > 0 && life < 1 ? Math.sin(life * Math.PI) : 0;
    });

    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <ParticleMaterial texture={getDotTexture()} size={0.18} />
    </points>
  );
};
