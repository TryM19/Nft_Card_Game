/**
 * 四款原创 3D 小人（前端美化第 2 步，10-29）：焰灵、泡泡、石灵、星狐。
 * 10-29 美化（用户：小人有点丑）：去掉粗黑描边和色块明暗，改成有光泽的玩具质感、Q 版大头大眼——
 *   - 焰灵：水滴形的发光身体，从底下的橙红渐变到头顶的金黄，头上三缕火苗，身边飘着火星
 *   - 泡泡：亮滑的果冻身体，从深蓝渐变到浅蓝，身后一圈蓝光，身边绕着彩虹色的小泡泡
 *   - 石灵：凹凸不平的圆石身体，背上长出发光的青色水晶，眼睛是一道光缝，两块石头拳头浮在身边
 *   - 星狐：毛绒质感的紫色小狐狸，大头、白脸颊、琥珀色大眼，额头一颗金星，毛茸茸的大尾巴
 * 10-30 修改（用户：焰灵做成火苗的样子；星狐要绒毛大耳朵、四脚走路、尾巴灵动一些）——
 *   - 焰灵：整个身体就是一团火苗，下黄上红、自己发光，上半截一直摇曳、火苗尖往一边弯；两边的小火舌当手，
 *     背后探出几条火舌，火苗尖上不时飘走小火苗；输了火变小变暗，攻击、胜利时窜高
 *   - 星狐：四条腿站着，走路时对角的两条腿一起迈；大耳朵里一撮撮白绒毛、耳尖深紫、隔一会儿抖一下；
 *     尾巴是一整条粗细变化的毛绒长条，按「从根到尖一节比一节晚一点」的波浪甩
 * 坐标约定：原点在两脚中间的地面上，脸朝 +z，身高 1.1 ~ 1.4。
 * 每款小人自己身上的小动作（火苗、泡泡、水晶、尾巴、星狐的腿）在这里；整体动作在 Avatar.jsx。
 * openRef 是睁眼程度；motionRef 是这一帧在做的动作和做了多久（{ action, a }，Avatar.jsx 每一帧更新）。
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import {
  bendGeometry, Blush, Eyes, Glow, GlossyMaterial, glowWithVertexColor, latheGeometry, roughenGeometry,
  Smile, smoothNormals, smoothProfile, starGeometry, withGradient,
} from './parts';

// 没传 motionRef 时当作一直待机
const IDLE_MOTION = { action: 'idle', a: 0 };

/** 缓出：开始快、结束慢 */
const easeOut = (k) => 1 - (1 - k) * (1 - k);

// ---------------------------------------------------------------------------
// 焰灵
// ---------------------------------------------------------------------------

// 火苗身体的轮廓 [半径, 高度]：圆圆的底，往上慢慢收成一个尖（会再用样条连得更圆滑）
const EMBER_PROFILE = [
  [0, 0], [0.17, 0.015], [0.3, 0.065], [0.39, 0.15], [0.43, 0.26], [0.43, 0.36], [0.4, 0.47],
  [0.34, 0.58], [0.27, 0.68], [0.2, 0.78], [0.135, 0.88], [0.08, 0.98], [0.035, 1.08], [0, 1.18],
];

const EMBER_HEIGHT = 1.18;
// 火苗身体的颜色：下面金黄、越往上越红（0 = 最低点，1 = 火苗尖）
const EMBER_RAMP = [[0, '#ffb62e'], [0.3, '#ff9420'], [0.55, '#ff6b1a'], [0.8, '#ef4318'], [1, '#cc260b']];
// 一条小火舌的轮廓：下宽上尖（两边的手、背后的火舌、往上飘的小火苗都用它）
const TONGUE = [[0, 0], [0.06, 0.025], [0.085, 0.09], [0.08, 0.17], [0.055, 0.26], [0.025, 0.34], [0, 0.4]];
const TONGUE_RAMP = [[0, '#ffc247'], [0.45, '#ff8a1f'], [1, '#e8340f']];
// 两边当手的小火舌：[x, y, z, 往外歪的角度, 大小]
const EMBER_ARMS = [[-0.37, 0.4, 0.04, 0.85, 0.78], [0.37, 0.4, 0.04, -0.85, 0.78]];

// 背后探出来的火舌：[x, y, z, 往外歪的角度, 大小]
const EMBER_BACK_TONGUES = [
  [-0.17, 0.6, -0.15, 0.45, 1.25],
  [0.18, 0.64, -0.14, -0.4, 1.15],
  [0.02, 0.72, -0.22, -0.05, 1.05],
];

// 身边往上飘的火星：[角度, 半径, 起始相位]
const EMBER_SPARKS = [
  [0, 0.62, 0],
  [0.9, 0.55, 0.55],
  [1.8, 0.66, 0.25],
  [2.7, 0.58, 0.8],
  [3.6, 0.64, 0.4],
  [4.5, 0.56, 0.1],
  [5.4, 0.6, 0.65],
];

// 从火苗尖上脱出、往上飘走的小火苗：[起始相位, 左右摆的相位]
const EMBER_WISPS = [[0, 0], [0.34, 2.1], [0.67, 4.2]];

/**
 * 做火苗身体：样条轮廓转一圈 → 按高度上渐变色，正面下半身调亮（像火最热的芯，脸长在这里）
 * → 上半截往右弯出火苗尖、前后压扁一点 → 焊接缝、算法线。每一帧的摇曳在 flickerFlame 里做
 */
const makeFlameBody = (chibi) => {
  // 棋盘尺寸下 48 道经线足以保住火尖弧线，同时减少每帧需要重算的顶点。
  const profile = smoothProfile(EMBER_PROFILE, chibi ? 36 : 56);
  const geometry = withGradient(latheGeometry(profile, chibi ? 48 : 96), EMBER_RAMP);
  const positions = geometry.attributes.position;
  const colors = geometry.attributes.color;
  const core = new THREE.Color('#ffcf4d');
  const color = new THREE.Color();

  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const h = y / EMBER_HEIGHT;

    // 正面（越朝前越亮）、下半身（越往上越淡）往浅黄里调
    const front = THREE.MathUtils.smoothstep(z / Math.max(Math.hypot(x, z), 1e-6), 0.1, 1);
    const hot = front * (1 - THREE.MathUtils.smoothstep(h, 0.3, 0.62));
    color.fromBufferAttribute(colors, i).lerp(core, hot * 0.5);
    colors.setXYZ(i, color.r, color.g, color.b);

    // 上半截往右弯、前后压扁，火苗尖就斜斜地翘向一边
    const bend = THREE.MathUtils.smoothstep(h, 0.45, 1);
    positions.setXYZ(i, x + 0.16 * bend * bend, y, z * (1 - 0.3 * bend));
  }

  return smoothNormals(geometry);
};

/** 做一条小火舌：轮廓转一圈、往一侧弯、重算法线，再上「下黄上红」的渐变色 */
const makeTongue = () => withGradient(smoothNormals(bendGeometry(latheGeometry(TONGUE, 28), 0.1)), TONGUE_RAMP);

/**
 * 火苗身体每一帧的摇曳（直接改顶点位置）：上半截左右摇、前后晃，火苗尖一伸一缩，表面一圈圈往上走的起伏。
 * 脸所在的下半身不动，眼睛才不会陷进去。rest 是不动时的顶点位置；strength 是幅度（1 正常，输了变小，攻击、胜利时变大）
 */
const flickerFlame = (geometry, rest, t, strength) => {
  const positions = geometry.attributes.position;
  const array = positions.array;

  for (let i = 0; i < array.length; i += 3) {
    const x = rest[i];
    const y = rest[i + 1];
    const z = rest[i + 2];
    const h = y / EMBER_HEIGHT;
    const w = THREE.MathUtils.smoothstep(h, 0.42, 1);
    const sway = w * w * strength;
    const ripple = 1 + Math.sin(t * 9 - h * 14 + Math.atan2(z, x) * 2) * 0.025 * w * strength;

    array[i] = x * ripple + (Math.sin(t * 3.2 + h * 3) * 0.07 + Math.sin(t * 7.3 + h * 6) * 0.02) * sway;
    array[i + 1] = y + (Math.sin(t * 5.1) * 0.035 + Math.sin(t * 11.7 + h * 4) * 0.012) * sway * h;
    array[i + 2] = z * ripple + Math.sin(t * 2.6 + h * 2.2) * 0.035 * sway;
  }

  positions.needsUpdate = true;
};

/** 火舌的材质：光泽 + 自发光跟着顶点渐变色走 */
const FlameMaterial = ({ intensity = 0.4 }) => (
  <GlossyMaterial
    vertexColors
    color="#ffffff"
    emissive="#ffffff"
    emissiveIntensity={intensity}
    roughness={0.35}
    clearcoat={0.5}
    onBeforeCompile={glowWithVertexColor}
  />
);

/** 焰灵：一团会摇曳的小火苗 */
export const EmberModel = ({ openRef, motionRef, chibi }) => {
  const root = useRef();
  const bodyMesh = useRef();
  const arms = useRef();
  const backTongues = useRef();
  const wisps = useRef();
  const sparks = useRef();
  const halo = useRef();

  const body = useMemo(() => makeFlameBody(chibi), [chibi]);
  const rest = useMemo(() => Float32Array.from(body.attributes.position.array), [body]);
  const tongue = useMemo(makeTongue, []);

  // 每一帧：火势（输了慢慢变小变暗，攻击、胜利时窜高）→ 身体摇曳、上下飘 → 火舌伸缩 → 小火苗、火星往上飘 → 光晕明暗
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const { action, a } = motionRef?.current ?? IDLE_MOTION;
    const fade = action === 'lose' ? Math.min(a / 0.6, 1) : 0;
    const flare = action === 'attack' || action === 'win' ? 1.6 : 1;
    const strength = flare * (1 - 0.7 * fade);

    flickerFlame(body, rest, t, strength);
    bodyMesh.current.material.emissiveIntensity = 0.32 * (1 - 0.5 * fade);
    root.current.position.y = 0.05 + Math.sin(t * 2.2) * 0.02 * (1 - fade);

    // 两边的手、背后的火舌：一伸一缩、左右摆；输了耷拉下来、变短
    arms.current.children.forEach((child, index) => {
      const [, , , tilt, size] = EMBER_ARMS[index];
      child.scale.y = size * (1 + Math.sin(t * 8 + index * 2.3) * 0.12 * strength) * (1 - 0.35 * fade);
      child.rotation.z = tilt * (1 + 0.5 * fade) + Math.sin(t * 4 + index * 1.3) * 0.12;
      if (chibi) {
        // 左右火舌轮流挥起，走路、庆祝和静止时从轮廓即可分辨。
        const speed = action === 'win' ? 11 : 9;
        const wave = action === 'win' || action === 'walk' ? Math.sin(t * speed + index * Math.PI) : 0;
        child.rotation.z += wave * 0.42;
      }
    });

    backTongues.current.children.forEach((child, index) => {
      const [, , , tilt, size] = EMBER_BACK_TONGUES[index];
      child.scale.y = size * (1 + Math.sin(t * 9 + index * 1.7) * 0.14 * strength) * (1 - 0.4 * fade);
      child.rotation.z = tilt + Math.sin(t * 5 + index) * 0.1;
    });

    // 小火苗：从火苗尖上脱出，一边往上飘一边左右摆，越飘越小、越淡
    wisps.current.children.forEach((child, index) => {
      const [phase, swayPhase] = EMBER_WISPS[index];
      const life = (t * 0.55 + phase) % 1;
      child.position.set(0.14 + Math.sin(life * 5 + swayPhase) * 0.07, 1.0 + life * 0.55, -0.02);
      child.scale.setScalar(0.32 * (1 - life) * (1 - fade));
      child.material.opacity = Math.min(life * 5, 1) * (1 - life);
    });

    // 火星：绕着身体往上飘、越飘越小
    sparks.current.children.forEach((child, index) => {
      const [angle, radius, phase] = EMBER_SPARKS[index];
      const life = (t * 0.45 + phase) % 1;
      child.position.set(Math.cos(angle + t * 0.6) * radius, 0.15 + life * 1.2, Math.sin(angle + t * 0.6) * radius);
      child.scale.setScalar((1 - life) * 1.2 * (1 - fade));
    });

    halo.current.material.opacity = (0.32 + Math.sin(t * 3) * 0.08) * (1 - 0.6 * fade);
  });

  return (
    <group ref={root} scale={chibi ? [1.1, 0.92, 1.04] : 1}>
      {/* 身后一大团暖光、脚下一小团光 */}
      <Glow glowRef={halo} position={[0, 0.62, -0.3]} color="#ff6a1a" size={1.7} opacity={0.32} />
      <Glow position={[0, 0.02, 0.05]} color="#ffb347" size={0.9} opacity={0.22} />

      {/* 火苗身体：顶点渐变色，自发光也跟着渐变色走（下黄上红） */}
      <mesh ref={bodyMesh} geometry={body}>
        <GlossyMaterial
          vertexColors
          color="#ffffff"
          emissive="#ffffff"
          emissiveIntensity={0.32}
          roughness={0.35}
          clearcoat={0.6}
          onBeforeCompile={glowWithVertexColor}
        />
      </mesh>

      {/* 两边当手的小火舌：往外歪、尖往上翘（右边那条左右镜像） */}
      <group ref={arms}>
        {EMBER_ARMS.map(([x, y, z, tilt, size]) => (
          <mesh
            key={x}
            geometry={tongue}
            position={[x, y, z]}
            rotation={[0, 0, tilt]}
            scale={[size * (x < 0 ? 1 : -1), size, size * 0.75]}
          >
            <FlameMaterial />
          </mesh>
        ))}
      </group>

      {/* 背后探出来的火舌，尖往中间勾 */}
      <group ref={backTongues}>
        {EMBER_BACK_TONGUES.map(([x, y, z, tilt, size]) => (
          <mesh
            key={x}
            geometry={tongue}
            position={[x, y, z]}
            rotation={[0, 0, tilt]}
            scale={[size * (x < 0 ? 1 : -1), size, size * 0.75]}
          >
            <FlameMaterial />
          </mesh>
        ))}
      </group>

      {/* 脸 */}
      <Eyes
        left={[-0.15, 0.43, 0.372]}
        right={[0.15, 0.43, 0.372]}
        size={chibi ? 0.12 : 0.1}
        iris="#7c2d12"
        openRef={openRef}
      />
      {chibi && (
        <mesh geometry={tongue} position={[0, 0.55, 0.365]} rotation={[-0.48, 0, -0.18]} scale={[0.56, 0.39, 0.23]}>
          <meshBasicMaterial color="#ffe6a2" />
        </mesh>
      )}
      <Blush position={[-0.27, 0.33, 0.335]} />
      <Blush position={[0.27, 0.33, 0.335]} />
      <Smile position={[0, 0.32, 0.428]} radius={0.045} />

      {/* 从火苗尖上飘走的小火苗 */}
      <group ref={wisps}>
        {EMBER_WISPS.map(([phase]) => (
          <mesh key={phase} geometry={tongue}>
            <meshBasicMaterial vertexColors transparent depthWrite={false} toneMapped={false} />
          </mesh>
        ))}
      </group>

      {/* 身边飘的火星 */}
      <group ref={sparks}>
        {EMBER_SPARKS.map(([angle]) => (
          <mesh key={angle}>
            <sphereGeometry args={[0.025, 10, 10]} />
            <meshBasicMaterial color="#ffd166" toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
};

// ---------------------------------------------------------------------------
// 泡泡
// ---------------------------------------------------------------------------

// 头顶小水滴尖的轮廓
const DROP_TIP = [[0, 0], [0.1, 0.03], [0.11, 0.08], [0.07, 0.17], [0.03, 0.24], [0, 0.27]];
// 绕着身体的小泡泡：[角度, 半径, 高度, 大小]
const BUBBLES = [[0, 0.66, 0.1, 0.06], [1.6, 0.6, -0.05, 0.045], [3.1, 0.68, 0.18, 0.055], [4.7, 0.62, 0.02, 0.04]];

/** 泡泡 */
export const BubbleModel = ({ openRef, motionRef, chibi }) => {
  const orbit = useRef();
  const glow = useRef();
  const fins = useRef();

  const body = useMemo(
    () => withGradient(
      new THREE.SphereGeometry(0.47, chibi ? 40 : 64, chibi ? 28 : 64),
      chibi
        ? [[0, '#177185'], [0.4, '#3cbbc0'], [0.78, '#94e2df'], [1, '#d1f9ed']]
        : [[0, '#1565c0'], [0.5, '#2fa8ef'], [1, '#a8ecff']],
    ),
    [chibi],
  );

  const tip = useMemo(() => withGradient(latheGeometry(DROP_TIP, 32), [[0, '#6fd3ff'], [1, '#c9f4ff']]), []);

  // 小泡泡绕着转、一高一低；身体后面的光晕一明一暗
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    orbit.current.rotation.y = t * 0.8;

    orbit.current.children.forEach((child, index) => {
      child.position.y = BUBBLES[index][2] + Math.sin(t * 1.8 + index) * 0.06;
    });

    glow.current.material.opacity = 0.28 + Math.sin(t * 2.6) * 0.08;
    if (fins.current) {
      const { action } = motionRef?.current ?? IDLE_MOTION;
      const swim = action === 'walk' || action === 'win';
      const beat = Math.sin(t * (swim ? 9 : 2.7)) * (swim ? 0.34 : 0.09);
      fins.current.children.forEach((fin, i) => {
        const side = i === 0 ? -1 : 1;
        fin.rotation.z = -side * (1.18 + beat);
      });
    }
  });

  return (
    <group scale={chibi ? [1.06, 0.95, 1] : 1}>
      <Glow glowRef={glow} position={[0, 0.42, -0.3]} color="#38bdf8" size={1.4} opacity={0.28} />

      {/* 果冻身体：从下面的深蓝渐变到头顶的浅蓝，表面亮滑 */}
      <mesh geometry={body} position={[0, 0.42, 0]} scale={[1, 0.88, 1]}>
        <GlossyMaterial
          vertexColors
          color="#ffffff"
          emissive="#0ea5e9"
          emissiveIntensity={0.08}
          roughness={0.3}
          clearcoat={0.7}
          clearcoatRoughness={0.2}
        />
      </mesh>

      {/* 头顶的小尖 */}
      <mesh geometry={tip} position={[0, 0.78, -0.03]} rotation={[-0.2, 0, 0.15]}>
        <GlossyMaterial vertexColors color="#ffffff" roughness={0.12} clearcoat={1} />
      </mesh>

      {/* 成对水鳍共用头冠的水滴轮廓，两片长短不同的鳍瓣随划水一起摆动。 */}
      {chibi && (
        <group ref={fins}>
          {[-1, 1].map((side) => (
            <group key={side} position={[side * 0.38, 0.43, 0]} rotation={[0, 0, -side * 1.18]}>
              <mesh geometry={tip} scale={[0.92, 1.27, 0.48]}>
                <GlossyMaterial color="#70dbd3" clearcoat={0.85} />
              </mesh>
              <mesh geometry={tip} rotation={[0, 0, -side * 0.58]} scale={[0.67, 0.91, 0.42]}>
                <GlossyMaterial color="#3dbab4" clearcoat={0.8} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* 身上的高光，看起来像水 */}
      <mesh position={[-0.22, 0.63, 0.34]} rotation={[0, -0.45, 0.6]} scale={[1, 0.5, 0.3]}>
        <sphereGeometry args={[0.09, 16, 16]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.85} toneMapped={false} />
      </mesh>

      {/* 脸（身体半径 0.47，眼睛要贴在表面上，不然会埋进去看不见） */}
      <Eyes
        left={[-0.15, 0.48, 0.44]}
        right={[0.15, 0.48, 0.44]}
        size={chibi ? 0.111 : 0.092}
        iris={chibi ? '#036680' : '#0369a1'}
        openRef={openRef}
      />
      <Blush position={[-0.28, 0.37, 0.39]} />
      <Blush position={[0.28, 0.37, 0.39]} />
      <Smile position={[0, 0.36, 0.475]} radius={0.045} />

      {/* 彩虹色的小泡泡 */}
      <group ref={orbit} position={[0, 0.45, 0]}>
        {BUBBLES.map(([angle, radius, y, size]) => (
          <mesh key={angle} position={[Math.cos(angle) * radius, y, Math.sin(angle) * radius]}>
            <sphereGeometry args={[size, 24, 24]} />
            <GlossyMaterial
              color="#c8f4ff"
              emissive="#67d4ff"
              emissiveIntensity={0.55}
              transparent
              opacity={0.75}
              roughness={0.05}
              iridescence={1}
              iridescenceIOR={1.6}
              clearcoat={1}
              flashable={false}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
};

// ---------------------------------------------------------------------------
// 石灵
// ---------------------------------------------------------------------------

// 背上长出的水晶：[x, y, z, 绕 x 转, 绕 z 转, 大小]
const CRYSTALS = [
  [0, 0.86, -0.12, -0.35, 0, 1.15],
  [-0.17, 0.8, -0.1, -0.3, 0.55, 0.85],
  [0.17, 0.8, -0.1, -0.3, -0.55, 0.85],
  [-0.08, 0.72, -0.28, -0.8, 0.3, 0.7],
  [0.1, 0.7, -0.3, -0.85, -0.25, 0.65],
];

/** 一根水晶：六棱柱加一个尖顶，发青光 */
const Crystal = ({ position, rotation, scale }) => (
  <group position={position} rotation={rotation} scale={scale}>
    <mesh position={[0, 0.08, 0]}>
      <cylinderGeometry args={[0.055, 0.07, 0.16, 6]} />
      <GlossyMaterial
        color="#7df9ea"
        emissive="#14d8c4"
        emissiveIntensity={0.7}
        roughness={0.12}
        clearcoat={1}
        transmission={0.25}
        flatShading
        flashable={false}
      />
    </mesh>
    <mesh position={[0, 0.21, 0]}>
      <coneGeometry args={[0.055, 0.1, 6]} />
      <GlossyMaterial
        color="#b6fff6"
        emissive="#2ee6d6"
        emissiveIntensity={0.8}
        roughness={0.1}
        clearcoat={1}
        flatShading
        flashable={false}
      />
    </mesh>
  </group>
);

/** 石灵 */
export const PebbleModel = ({ openRef, motionRef, chibi }) => {
  const fists = useRef();
  const rune = useRef();

  const body = useMemo(
    () => withGradient(
      roughenGeometry(new THREE.IcosahedronGeometry(0.44, 4), 0.05, 2),
      chibi
        ? [[0, '#4c5147'], [0.5, '#88816c'], [1, '#beb198']]
        : [[0, '#2f3344'], [0.55, '#4d5368'], [1, '#6e7590']],
    ),
    [chibi],
  );

  const fist = useMemo(() => roughenGeometry(new THREE.IcosahedronGeometry(0.13, 2), 0.08, 5), []);

  // 两块石头拳头浮在身边上下漂；胸口的符文一明一暗
  useFrame((state) => {
    const t = state.clock.elapsedTime;

    fists.current.children.forEach((child, index) => {
      child.position.y = 0.42 + Math.sin(t * 2 + index * Math.PI) * 0.05;
      child.position.z = 0.08;
      child.rotation.y = t * 0.6 * (index ? -1 : 1);
      if (chibi) {
        const { action, a } = motionRef?.current ?? IDLE_MOTION;
        // 先收拳，再随身体前扑挥出右拳；另一只留在脸侧。
        const strike = action === 'attack' ? Math.max(0, 1 - Math.abs(a - 0.4) / 0.18) : 0;
        child.position.z += (index === 1 ? 0.35 : -0.08) * strike;
        child.position.y += 0.055 + (action === 'win' ? 0.18 : 0);
      }
    });

    rune.current.material.opacity = 0.6 + Math.sin(t * 2.5) * 0.3;
  });

  return (
    <group>
      {chibi && (
        <mesh geometry={body} position={[0, 0.245, -0.015]} scale={[0.7, 0.47, 0.68]}>
          <GlossyMaterial vertexColors color="#c2b5a0" roughness={0.83} clearcoat={0.12} />
        </mesh>
      )}
      {/* 石头、脸和水晶一起形成宽头轮廓，拳头和脚独立留在地面上方。 */}
      <group position-y={chibi ? 0.22 : 0} scale={chibi ? [1.1, 0.83, 1.03] : 1}>
        <mesh geometry={body} position={[0, 0.5, 0]} scale={[1, 0.95, 0.92]}>
          <GlossyMaterial vertexColors color="#ffffff" roughness={0.78} clearcoat={0.15} />
        </mesh>

        {/* 背上的水晶，后面一圈青光 */}
        <Glow position={[0, 0.85, -0.25]} color="#2ee6d6" size={1.1} opacity={0.45} />
        {CRYSTALS.map(([x, y, z, rx, rz, size]) => (
          <Crystal key={`${x}-${z}`} position={[x, y, z]} rotation={[rx, 0, rz]} scale={size} />
        ))}

        {/* 肚子上发光的符文圈 */}
        <mesh ref={rune} position={[0, 0.27, 0.36]} rotation={[0.55, 0, 0]}>
          <torusGeometry args={[0.06, 0.009, 8, 40]} />
          <meshBasicMaterial color="#5eead4" transparent toneMapped={false} />
        </mesh>

        {/* 发光的眼缝和一道发光的笑嘴 */}
        {chibi && (
          <mesh position={[0, 0.575, 0.315]} scale={[0.31, 0.13, 0.105]}>
            <sphereGeometry args={[1, 24, 16]} />
            <GlossyMaterial color="#344a48" roughness={0.65} clearcoat={0.22} />
          </mesh>
        )}
        <Eyes
          left={[-0.13, 0.58, chibi ? 0.42 : 0.385]}
          right={[0.13, 0.58, chibi ? 0.42 : 0.385]}
          size={chibi ? 0.092 : 0.075}
          glow="#7df9ea"
          openRef={openRef}
        />
        <mesh position={[0, 0.47, 0.405]} rotation={[-0.15, 0, Math.PI]}>
          <torusGeometry args={[0.05, 0.011, 8, 24, Math.PI]} />
          <meshBasicMaterial color="#7df9ea" toneMapped={false} />
        </mesh>
      </group>

      {/* 浮在身边的两块石头拳头 */}
      <group ref={fists}>
        {[-1, 1].map((side) => (
          <mesh key={side} geometry={fist} position={[side * 0.55, 0.42, 0.08]} scale={chibi ? 1.18 : 1}>
            <GlossyMaterial color={chibi ? '#a39982' : '#6f758b'} roughness={0.8} clearcoat={0.1} />
          </mesh>
        ))}
      </group>

      {/* 两只石头脚 */}
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={fist} position={[side * 0.17, 0.06, 0.06]} scale={[1, 0.6, 1.15]}>
          <GlossyMaterial color={chibi ? '#655f53' : '#555a6d'} roughness={0.85} clearcoat={0.1} />
        </mesh>
      ))}
    </group>
  );
};

// ---------------------------------------------------------------------------
// 星狐
// ---------------------------------------------------------------------------

// 大耳朵的轮廓：底宽、中间微微鼓、顶上尖（比原来大一圈）
const FOX_EAR = [[0, 0], [0.15, 0.02], [0.17, 0.1], [0.15, 0.22], [0.1, 0.36], [0.05, 0.46], [0, 0.52]];
// 大耳朵外面的颜色：根部紫、耳尖深紫
const FOX_EAR_RAMP = [[0, '#8b5cf6'], [0.6, '#7c4dff'], [0.85, '#5b2fc9'], [1, '#3b1d78']];
// 一撮绒毛的轮廓：下圆上尖（耳朵里、胸口的白毛都用它）
const FUR_TUFT = [[0, 0], [0.032, 0.015], [0.04, 0.055], [0.032, 0.1], [0.017, 0.145], [0, 0.18]];

// 耳朵里的一撮撮白绒毛（按左耳摆，右耳左右镜像）：[x, y, z, 往外歪的角度, 大小]，x 为正是靠头顶中间的一侧
const EAR_FLUFF = [
  [0.045, 0.07, 0.09, 0.25, 0.95],
  [0.075, 0.1, 0.085, -0.15, 0.85],
  [0.01, 0.09, 0.092, 0.55, 0.8],
  [0.06, 0.16, 0.08, 0.1, 0.75],
  [0.09, 0.19, 0.07, -0.35, 0.65],
  [0.03, 0.2, 0.082, 0.45, 0.6],
];

// 胸口围脖下沿的一圈白绒毛团：[x, y, z, 大小]（10-30 从尖尖的几撮改成圆的：拉近看尖的像一排小獠牙）
const CHEST_FLUFF = [
  [-0.09, -0.06, 0.04, 0.05],
  [-0.047, -0.088, 0.075, 0.056],
  [0, -0.1, 0.088, 0.06],
  [0.047, -0.088, 0.075, 0.056],
  [0.09, -0.06, 0.04, 0.05],
];

// 四条腿：[x, z, 是不是前腿]，顺序是左前、右前、左后、右后
const FOX_LEGS = [[-0.1, 0.07, true], [0.1, 0.07, true], [-0.11, -0.2, false], [0.11, -0.2, false]];
// 每条腿的步子相位：对角的两条（左前 + 右后、右前 + 左后）一起迈
const LEG_PHASE = [0, Math.PI, Math.PI, 0];
// 脚掌前面的 4 个脚趾（10-30 加）：[x, z, 往外撇的角度]，从左到右，中间两个稍微靠前
const FOX_TOES = [[-0.037, 0.045, 0.22], [-0.0125, 0.056, 0.07], [0.0125, 0.056, -0.07], [0.037, 0.045, -0.22]];

// 尾巴：一串骨节，外面包一层粗细变化的毛绒长条
const TAIL_BONES = 8;
const TAIL_BONE_LENGTH = 0.1;
const TAIL_LENGTH = TAIL_BONES * TAIL_BONE_LENGTH;
const TAIL_RINGS = 36; // 沿尾巴方向的截面圈数
const TAIL_SIDES = 16; // 每一圈的点数
// 每节往上翘多少（弧度）：先往后伸、再慢慢往上翘，尖上往回勾一点（S 形，斜着看时尾巴露在头的旁边）
const TAIL_CURL = [0.25, 0.12, 0.14, 0.16, 0.14, 0.1, 0.02, -0.08];
// 尾巴的颜色：根部紫、中间浅紫、尖上白（0 = 根部，1 = 尾巴尖）
const TAIL_RAMP = [[0, '#7c4dff'], [0.45, '#9b6cf8'], [0.62, '#c4b5fd'], [0.74, '#f5f3ff'], [1, '#ffffff']];

const TEMP_COLOR = new THREE.Color();

/** 毛绒材质：物理材质加一层绒毛光泽（sheen），粗糙一点，像布偶；其他参数（比如 vertexColors）原样传下去 */
const FurMaterial = ({ color, sheenColor = '#f3e8ff', flashable = true, ...props }) => (
  <GlossyMaterial
    color={color}
    roughness={0.7}
    clearcoat={0.15}
    sheen={1}
    sheenRoughness={0.45}
    sheenColor={sheenColor}
    flashable={flashable}
    {...props}
  />
);

/** 做一撮绒毛：轮廓转一圈、尖往一侧弯一点、重算法线 */
const makeTuft = () => smoothNormals(bendGeometry(latheGeometry(FUR_TUFT, 16), 0.03));

/** 四足共用同一个带顶点色的棋盘脚掌，抬脚时可以看见爪尖和肉垫。 */
const makePlushPaw = () => {
  const pieces = [];
  const addPiece = (shape, hex) => {
    const count = shape.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    const color = new THREE.Color(hex);
    for (let i = 0; i < count; i += 1) color.toArray(colors, i * 3);
    shape.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(shape);
  };
  const oval = (x, y, z, sx, sy, sz) => (
    new THREE.SphereGeometry(1, 12, 8).scale(sx, sy, sz).translate(x, y, z)
  );
  addPiece(oval(0, 0, -0.004, 0.069, 0.034, 0.065), '#6333a3');
  addPiece(oval(0, -0.03, -0.014, 0.041, 0.012, 0.03), '#efb1bb');
  FOX_TOES.forEach(([x, z, splay]) => {
    addPiece(oval(x * 1.13, -0.008, z, 0.024, 0.02, 0.03), '#8951c1');
    addPiece(oval(x * 1.13, -0.027, z + 0.004, 0.013, 0.005, 0.012), '#efb1bb');
    const claw = new THREE.ConeGeometry(0.008, 0.022, 8);
    addPiece(claw.rotateX(1.75).rotateY(splay).translate(x * 1.13, -0.012, z + 0.028), '#fff1e2');
  });
  const paw = mergeGeometries(pieces);
  pieces.forEach((piece) => piece.dispose());
  return paw;
};

/**
 * 星狐的一只脚掌（10-30 加，原点在脚掌中心）：深紫色的掌，前面 4 个分开的圆脚趾，脚趾尖上一点白色小爪尖；
 * 脚底一个大肉垫加 4 个小肉垫（粉色，抬脚、翻过来时看得见）。pawRef 交给 StarfoxModel，每一帧把脚掌放平
 */
const FoxPaw = ({ pawRef, ...groupProps }) => (
  <group ref={pawRef} {...groupProps}>
    {/* 脚掌 */}
    <mesh position={[0, 0, -0.004]} scale={[1.05, 0.55, 1.1]}>
      <sphereGeometry args={[0.058, 20, 16]} />
      <FurMaterial color="#5b21b6" />
    </mesh>

    {/* 脚底的大肉垫 */}
    <mesh position={[0, -0.029, -0.014]} scale={[1.25, 0.32, 0.95]}>
      <sphereGeometry args={[0.03, 16, 12]} />
      <GlossyMaterial color="#f9a8d4" roughness={0.45} clearcoat={0.3} />
    </mesh>

    {/* 4 个脚趾：每个带一个小肉垫、一个爪尖 */}
    {FOX_TOES.map(([x, z, splay]) => (
      <group key={x} position={[x, -0.008, z]} rotation={[0, splay, 0]}>
        <mesh scale={[1, 0.82, 1.18]}>
          <sphereGeometry args={[0.024, 16, 12]} />
          <FurMaterial color="#7c3aed" />
        </mesh>
        <mesh position={[0, -0.019, 0.004]} scale={[1, 0.4, 1]}>
          <sphereGeometry args={[0.012, 12, 8]} />
          <GlossyMaterial color="#f9a8d4" roughness={0.45} clearcoat={0.3} />
        </mesh>
        <mesh position={[0, -0.004, 0.026]} rotation={[1.75, 0, 0]}>
          <coneGeometry args={[0.0075, 0.022, 8]} />
          <GlossyMaterial color="#f5f3ff" roughness={0.25} clearcoat={1} />
        </mesh>
      </group>
    ))}
  </group>
);

/**
 * 一条腿这一帧怎么摆：返回 [绕 x 轴转的角度（负数是往前伸）, 缩短的比例（越大爪子抬得越高）, 脚掌往回转的角度]。
 * 脚掌往回转是为了走路时脚掌尽量平着落地；趴下时前爪平放在地上、后爪翻过来露出肉垫。
 * stride 是这条腿的步子相位（已经错开了对角的半步），front 是不是前腿，lie 是趴下的程度（0 ~ 1）
 */
const legPose = (action, a, stride, front, lie) => {
  switch (action) {
    case 'walk': {
      // 往前迈的半步抬起爪子，往后蹬的半步踩在地上；脚掌尽量放平
      const angle = -0.55 * Math.sin(stride);
      return [angle, 0.18 * Math.max(Math.cos(stride), 0), -0.6 * angle];
    }

    case 'attack': {
      if (a < 0.25) {
        // 蓄力：四条腿往肚子底下收、蹲低
        const k = a / 0.25;
        const angle = (front ? 0.25 : -0.3) * k;
        return [angle, 0.15 * k, -0.4 * angle];
      }

      if (a < 0.4) {
        // 扑出去：前腿往前伸、后腿往后蹬
        const k = (a - 0.25) / 0.15;
        const angle = front ? 0.25 - 1.25 * k : -0.3 + 1.2 * k;
        return [angle, 0.15 * (1 - k), -0.4 * angle];
      }

      // 落地、慢慢收回来
      const k = easeOut(Math.min((a - 0.4) / 0.35, 1));
      const angle = (front ? -1 : 0.9) * (1 - k);
      return [angle, 0, -0.4 * angle];
    }

    case 'win':
      // 跳起来时前腿往前伸、后腿往后蹬（和 Avatar.jsx 胜利的跳同一个节奏）
      return [(front ? -0.7 : 0.6) * Math.abs(Math.sin(a * 5)), 0, 0];

    case 'lose':
      // 趴下：前腿往前、后腿往后摊平；前爪转回来平放，后爪翻过来
      return [(front ? -1.35 : 1.35) * lie, 0, front ? 1.1 * lie : 0];

    default:
      return [0, 0, 0];
  }
};

/** 按 0 ~ 1 的位置在一串 [位置, 颜色] 里取渐变色，写进 target（尾巴按长度上色用） */
const rampColor = (stops, at, target) => {
  let index = 0;
  while (index < stops.length - 2 && at > stops[index + 1][0]) index += 1;
  const [fromAt, fromHex] = stops[index];
  const [toAt, toHex] = stops[index + 1];
  return target.set(fromHex).lerp(TEMP_COLOR.set(toHex), THREE.MathUtils.clamp((at - fromAt) / (toAt - fromAt), 0, 1));
};

/** 尾巴每一处的粗细（u：0 根部 → 1 尾巴尖）：根部细、中间最蓬松、尖上收成圆头 */
const tailRadius = (u) => {
  const swell = Math.sin((Math.min(u / 0.55, 1) * Math.PI) / 2);
  const tip = u <= 0.55 ? 1 : Math.sqrt(Math.max(0, 1 - ((u - 0.55) / 0.45) ** 2));
  return (0.05 + 0.1 * swell) * tip;
};

/** 准备尾巴要用的东西：几何体（点、法线、颜色、三角形）、骨节点、穿过骨节点的曲线、每一帧计算用的临时向量 */
const createTail = () => {
  const count = TAIL_RINGS * TAIL_SIDES;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));

  // 颜色只跟「在尾巴的哪一段」有关，算一次就行
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();

  for (let ring = 0; ring < TAIL_RINGS; ring += 1) {
    rampColor(TAIL_RAMP, ring / (TAIL_RINGS - 1), color);
    for (let side = 0; side < TAIL_SIDES; side += 1) color.toArray(colors, (ring * TAIL_SIDES + side) * 3);
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  // 三角形：相邻两圈之间连成一圈四边形，每个四边形两个三角形（从外面看是逆时针，正面朝外）
  const indices = [];

  for (let ring = 0; ring < TAIL_RINGS - 1; ring += 1) {
    for (let side = 0; side < TAIL_SIDES; side += 1) {
      const a = ring * TAIL_SIDES + side;
      const b = ring * TAIL_SIDES + ((side + 1) % TAIL_SIDES);
      indices.push(a, b, a + TAIL_SIDES, b, b + TAIL_SIDES, a + TAIL_SIDES);
    }
  }

  geometry.setIndex(indices);

  const points = Array.from({ length: TAIL_BONES + 1 }, () => new THREE.Vector3());

  return {
    geometry,
    points,
    curve: new THREE.CatmullRomCurve3(points, false, 'centripetal'),
    tip: new THREE.Vector3(),
    temp: {
      q: new THREE.Quaternion(),
      joint: new THREE.Quaternion(),
      euler: new THREE.Euler(0, 0, 0, 'YXZ'),
      dir: new THREE.Vector3(),
      center: new THREE.Vector3(),
      ahead: new THREE.Vector3(),
      behind: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      binormal: new THREE.Vector3(),
      out: new THREE.Vector3(),
    },
  };
};

/**
 * 尾巴这一帧怎么甩：返回 { swing 左右摆的幅度, speed 摆的快慢, curl 往上翘的倍数 }。
 * 待机懒洋洋地甩、隔一会儿用力甩一下；走路跟着步子摆；受击炸一下；胜利时使劲摇；攻击时绷直往后；趴下时放平、几乎不动
 */
const tailMotion = (action, a, t) => {
  switch (action) {
    case 'walk':
      return { swing: 0.2, speed: 5, curl: 0.9 };
    case 'attack':
      return { swing: 0.06, speed: 6, curl: 0.45 };
    case 'hit':
      return { swing: 0.35, speed: 14, curl: 1.15 };
    case 'win':
      return { swing: 0.45, speed: 10, curl: 1.1 };
    case 'lose':
      return { swing: 0.05, speed: 1.5, curl: 1 - 0.85 * Math.min(a / 0.6, 1) };
    default: {
      // 待机：每 3.8 秒用力甩一下
      const flick = Math.exp(-(((t % 3.8) - 0.4) ** 2) / 0.02);
      return { swing: 0.2 + 0.3 * flick, speed: 3.2, curl: 1 };
    }
  }
};

/** 摆好尾巴：先按波浪算出每个骨节点，再沿穿过它们的曲线一圈圈铺出毛绒长条的点和法线 */
const poseTail = (tail, t, motion) => {
  const { points, curve, geometry, temp } = tail;
  const { q, joint, euler, dir, center, ahead, behind, tangent, normal, binormal, out } = temp;

  // 1. 骨节：每节在上一节的方向上再转一点。左右摆是「从根到尖越来越大、一节比一节晚一点」的波浪，尾巴就像鞭子一样甩起来
  q.identity();
  points[0].set(0, 0, 0);

  for (let i = 0; i < TAIL_BONES; i += 1) {
    const k = i / (TAIL_BONES - 1);
    const yaw = motion.swing * (0.35 + 0.65 * k) * Math.sin(t * motion.speed - i * 0.6);
    const pitch = TAIL_CURL[i] * motion.curl + Math.sin(t * motion.speed * 0.6 - i * 0.5) * 0.04;
    q.multiply(joint.setFromEuler(euler.set(pitch, yaw, 0)));
    dir.set(0, 0, -1).applyQuaternion(q);
    points[i + 1].copy(points[i]).addScaledVector(dir, TAIL_BONE_LENGTH);
  }

  // 2. 毛绒长条：沿曲线每一圈算圆心和切线；法线方向一圈圈「平移」过去（长条不会突然拧一下），再按粗细铺一圈点
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  normal.set(1, 0, 0);

  for (let ring = 0; ring < TAIL_RINGS; ring += 1) {
    const u = ring / (TAIL_RINGS - 1);
    curve.getPoint(u, center);
    curve.getPoint(Math.min(u + 0.005, 1), ahead);
    curve.getPoint(Math.max(u - 0.005, 0), behind);
    tangent.subVectors(ahead, behind).normalize();
    normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
    binormal.crossVectors(tangent, normal);

    // 粗细变化的地方，法线要往尾巴尖方向偏一点，圆头才有立体感
    const radius = tailRadius(u);

    const slope = THREE.MathUtils.clamp(
      (tailRadius(Math.min(u + 0.01, 1)) - tailRadius(Math.max(u - 0.01, 0))) / (0.02 * TAIL_LENGTH),
      -6,
      6,
    );

    for (let side = 0; side < TAIL_SIDES; side += 1) {
      const angle = (side / TAIL_SIDES) * Math.PI * 2;
      const index = ring * TAIL_SIDES + side;
      out.copy(normal).multiplyScalar(Math.cos(angle)).addScaledVector(binormal, Math.sin(angle));
      positions.setXYZ(index, center.x + out.x * radius, center.y + out.y * radius, center.z + out.z * radius);
      out.addScaledVector(tangent, -slope).normalize();
      normals.setXYZ(index, out.x, out.y, out.z);
    }
  }

  positions.needsUpdate = true;
  normals.needsUpdate = true;
  curve.getPoint(0.97, tail.tip);
};

/** 星狐的大尾巴（放在屁股上）：每一帧按动作甩，尾巴尖跟着一团一闪一闪的星光 */
const FoxTail = ({ motionRef, ...groupProps }) => {
  const sparkle = useRef();
  const tail = useMemo(createTail, []);

  // 每一帧：按动作定甩法 → 摆好尾巴 → 星光挪到尾巴尖、一闪一闪
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const { action, a } = motionRef?.current ?? IDLE_MOTION;
    poseTail(tail, t, tailMotion(action, a, t));
    sparkle.current.position.copy(tail.tip);
    sparkle.current.material.opacity = 0.35 + Math.max(Math.sin(t * 4), 0) * 0.6;
  });

  return (
    <group {...groupProps}>
      <mesh geometry={tail.geometry} frustumCulled={false}>
        <FurMaterial vertexColors color="#ffffff" />
      </mesh>
      <Glow glowRef={sparkle} position={[0, 0, 0]} color="#fde68a" size={0.35} opacity={0.6} />
    </group>
  );
};

/** 星狐：四条腿的紫色小狐狸 */
export const StarfoxModel = ({ openRef, motionRef, chibi }) => {
  const root = useRef();
  const head = useRef();
  const star = useRef();
  const legs = useRef([]);
  const paws = useRef([]);
  const ears = useRef([]);

  const ear = useMemo(() => withGradient(latheGeometry(FOX_EAR, 32), FOX_EAR_RAMP), []);
  const tuft = useMemo(makeTuft, []);
  const starShape = useMemo(() => starGeometry(1, 0.45, 0.35), []);
  const plushPaw = useMemo(() => (chibi ? makePlushPaw() : null), [chibi]);
  useEffect(() => () => plushPaw?.dispose(), [plushPaw]);

  // 每一帧：按动作摆四条腿（走路、扑、跳、趴下）→ 趴下时身子放低 → 头歪一歪、点点头 → 耳朵（隔一会儿抖一下）→ 额头的星星
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const { action, a } = motionRef?.current ?? IDLE_MOTION;
    const lie = action === 'lose' ? Math.min(a / 0.6, 1) : 0;
    const stride = t * 10;

    // 腿缩短来抬爪子时，脚掌反过来放大回去，脚趾不会被压扁
    legs.current.forEach((leg, index) => {
      const [angle, lift, pawTilt] = legPose(action, a, stride + LEG_PHASE[index], FOX_LEGS[index][2], lie);
      leg.rotation.x = angle;
      leg.scale.y = 1 - lift;
      paws.current[index].rotation.x = pawTilt;
      paws.current[index].scale.y = 1 / (1 - lift);
    });

    root.current.position.y = -0.17 * lie;

    // 头：待机轻轻歪头，走路随步子点头，趴下时低头，胜利时抬头
    const nod = action === 'walk' ? Math.sin(stride * 2) * 0.04 : Math.sin(t * 1.1) * 0.03;
    head.current.rotation.x = nod + 0.35 * lie - (action === 'win' ? 0.15 : 0);
    head.current.rotation.z = Math.sin(t * 0.8) * 0.07 * (1 - lie) + 0.1 * lie;
    // 棋盘上待机时偶尔循声回头，停顿后回正；其余动作仍沿行进方向。
    const listen = chibi && action === 'idle' ? Math.sin(Math.PI * Math.min((t % 5.2) / 1.8, 1)) ** 2 : 0;
    head.current.rotation.y = 0.32 * listen;

    // 耳朵：两只轮流隔一会儿往外抖一下；走路时一颠一颠；趴下时耷拉、往后贴；胜利时竖直
    ears.current.forEach((earGroup, index) => {
      const side = index === 0 ? -1 : 1;
      const twitch = Math.exp(-((((t + index * 1.9) % 4.6) - 0.3) ** 2) / 0.003);
      earGroup.rotation.z = -side * (0.3 + 0.18 * twitch + 0.7 * lie - (action === 'win' ? 0.12 : 0));
      earGroup.rotation.x = -0.08 - 0.35 * lie + (action === 'walk' ? Math.sin(stride * 2) * 0.06 : 0);
    });

    star.current.rotation.z = Math.sin(t * 1.5) * 0.25;
  });

  return (
    <group ref={root}>
      {/* 身体（横着的胶囊）和肚子的白毛 */}
      <mesh position={[0, 0.33, -0.07]} rotation={[Math.PI / 2, 0, 0]}>
        <capsuleGeometry args={[0.16, 0.24, 12, 32]} />
        <FurMaterial color="#8b5cf6" />
      </mesh>
      <mesh position={[0, 0.25, -0.04]} scale={[0.8, 0.6, 1.5]}>
        <sphereGeometry args={[0.13, 24, 24]} />
        <FurMaterial color="#f5f3ff" />
      </mesh>

      {/* 胸口的白毛围脖，下沿一圈圆圆的绒毛团 */}
      <group position={[0, 0.37, 0.12]}>
        <mesh scale={[1, 1.05, 0.85]}>
          <sphereGeometry args={[0.145, 28, 28]} />
          <FurMaterial color="#faf7ff" />
        </mesh>
        {CHEST_FLUFF.map(([x, y, z, size]) => (
          <mesh key={x} position={[x, y, z]} scale={[1, 0.85, 0.8]}>
            <sphereGeometry args={[size, 20, 16]} />
            <FurMaterial color="#faf7ff" />
          </mesh>
        ))}
      </group>

      {/* 四条腿：从肩膀 / 胯部往下，深紫色的「袜子」和带脚趾、肉垫的脚掌；后腿上面有圆圆的大腿 */}
      {FOX_LEGS.map(([x, z, front], index) => (
        <group key={`${x}-${z}`} ref={(node) => { legs.current[index] = node; }} position={[x, 0.3, z]}>
          {!front && (
            <mesh position={[0, 0.01, -0.01]} scale={[0.8, 1, 1.05]}>
              <sphereGeometry args={[0.1, 20, 20]} />
              <FurMaterial color="#8b5cf6" />
            </mesh>
          )}
          <mesh position={[0, -0.12, 0]}>
            <capsuleGeometry args={[0.05, 0.14, 8, 16]} />
            <FurMaterial color="#6d28d9" />
          </mesh>
          {plushPaw ? (
            <mesh
              geometry={plushPaw}
              ref={(node) => { paws.current[index] = node; }}
              position={[0, -0.252, 0.012]}
            >
              <FurMaterial vertexColors color="#ffffff" />
            </mesh>
          ) : (
            <FoxPaw pawRef={(node) => { paws.current[index] = node; }} position={[0, -0.252, 0.012]} />
          )}
        </group>
      ))}

      {/* 大头（整个头可以歪、点、低下去） */}
      <group ref={head} position={[0, 0.6, 0.13]} scale={chibi ? [1.17, 1.06, 1.09] : 1}>
        <mesh scale={[1.06, 0.95, 0.96]}>
          <sphereGeometry args={[0.34, 48, 48]} />
          <FurMaterial color="#8b5cf6" />
        </mesh>

        {/* 白色的下半张脸、两侧蓬松的脸颊毛 */}
        <mesh position={[0, -0.08, 0.13]} scale={[1.15, 0.72, 0.85]}>
          <sphereGeometry args={[0.25, 32, 32]} />
          <FurMaterial color="#faf7ff" />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={side}>
            <mesh position={[side * 0.31, -0.1, 0.04]} scale={[1, 0.8, 0.9]}>
              <sphereGeometry args={[0.1, 20, 20]} />
              <FurMaterial color="#faf7ff" />
            </mesh>
            <mesh position={[side * 0.36, -0.16, 0]} scale={[0.9, 0.7, 0.8]}>
              <sphereGeometry args={[0.07, 16, 16]} />
              <FurMaterial color="#faf7ff" />
            </mesh>
          </group>
        ))}

        {/* 吻部和小鼻子 */}
        <mesh position={[0, -0.09, 0.31]} scale={[1.2, 0.85, 0.9]}>
          <sphereGeometry args={[0.075, 24, 24]} />
          <FurMaterial color="#ffffff" />
        </mesh>
        <mesh position={[0, -0.06, 0.385]} scale={[1.3, 0.9, 0.9]}>
          <sphereGeometry args={[0.028, 16, 16]} />
          <GlossyMaterial color="#2a1636" roughness={0.2} clearcoat={1} />
        </mesh>

        {/* 绒毛大耳朵：外面紫色、耳尖深紫，里面粉色，耳朵里一撮撮白绒毛（右耳是左耳的镜像） */}
        {[-1, 1].map((side, index) => (
          <group
            key={side}
            ref={(node) => { ears.current[index] = node; }}
            position={[side * 0.19, 0.2, -0.03]}
            rotation={[-0.08, 0, -side * 0.3]}
            scale={[-side, 1, 1]}
          >
            <mesh geometry={ear} scale={[1, 1, 0.55]}>
              <FurMaterial vertexColors color="#ffffff" />
            </mesh>
            <mesh geometry={ear} position={[0.01, 0.035, 0.05]} scale={[0.6, 0.78, 0.35]}>
              <FurMaterial color="#f9a8d4" sheenColor="#ffe4ef" />
            </mesh>
            {EAR_FLUFF.map(([x, y, z, tilt, size]) => (
              <mesh
                key={`${x}-${y}`}
                geometry={tuft}
                position={[x, y, z]}
                rotation={[0.25, 0, tilt]}
                scale={[size, size, size * 0.7]}
              >
                <FurMaterial color="#faf7ff" />
              </mesh>
            ))}
          </group>
        ))}

        {/* 额头的金星 */}
        <group ref={star} position={[0, 0.16, 0.29]} rotation={[-0.3, 0, 0]}>
          <mesh geometry={starShape} scale={chibi ? 0.06 : 0.045}>
            <GlossyMaterial
              color="#ffd54a"
              emissive="#ffb300"
              emissiveIntensity={0.7}
              roughness={0.25}
              clearcoat={1}
              flashable={false}
            />
          </mesh>
        </group>

        {/* 脸：琥珀色大眼、腮红、小嘴 */}
        <Eyes
          left={[-0.135, 0.04, 0.28]}
          right={[0.135, 0.04, 0.28]}
          size={chibi ? 0.101 : 0.088}
          iris="#d97706"
          turn={0.28}
          openRef={openRef}
        />
        <Blush position={[-0.23, -0.08, 0.27]} size={0.055} />
        <Blush position={[0.23, -0.08, 0.27]} size={0.055} />
        <Smile position={[0, -0.14, 0.36]} radius={0.032} tilt={-0.3} />
      </group>

      {/* 毛茸茸的大尾巴 */}
      <FoxTail
        motionRef={motionRef}
        position={[0, 0.38, -0.3]}
        rotation={[0, chibi ? -0.54 : 0, 0]}
        scale={chibi ? 1.12 : 1}
      />
    </group>
  );
};

// 四脚走：Avatar.jsx 看到这个，走路不再一蹦一蹦、趴下不再往前栽（腿在上面的 useFrame 里动）
StarfoxModel.gait = 'quadruped';
