/**
 * HeroScene —— 首页背景的 3D 场景（前端美化第 1 步，10-28；10-29 粒子做精细、跟着页面滚动变化）
 * 全部用代码生成，不用外部图片，从远到近四层：
 *   1. 星云：铺满画面的着色器（分形噪声）。往下滚时慢慢往上移，颜色从紫红过渡到青蓝
 *   2. 远处星空：几千颗很细的星，各自一闪一闪；往下滚时整片星空慢慢转过去
 *   3. 火星：细小的发光粒子往上飘
 *   4. 星河：8 万颗细星，加一层很淡的大光点，叠出旋臂上的光；里圈转得快、外圈转得慢。
 *      往下滚时整个星系往下沉、慢慢淡出，下面内容区的背后是星云和星空，不会变成纯黑
 * 卡牌环先停用（用户 10-28 说旧卡牌素材不要用）：传了 cardImages（非空）就显示卡牌环代替星河。
 * scrollProgress 是 motion 的滚动进度（0 = 页面顶部，1 = 底部），每一帧读一次。
 * 镜头跟着鼠标轻微移动（视差）。这个文件在首页里懒加载，three.js 不会打进别的页面。
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';

/** 读滚动进度（0 ~ 1）：没传进来就当作在页面顶部 */
const readProgress = (scrollProgress) => (scrollProgress?.get ? scrollProgress.get() : 0);

/** 往正或负方向随机偏一点：大多数很小、少数较大（power 越大越集中在 0 附近） */
const randomSpread = (power) => Math.pow(Math.random(), power) * (Math.random() < 0.5 ? 1 : -1);

// 细星点的片元着色器（远处星空、火星、星河共用）：中心一个很小的亮点，外面一圈很淡的光
const FINE_POINT_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float core = exp(-d * d * 14.0);
    float halo = exp(-d * d * 3.0) * 0.18;
    float alpha = (core + halo) * vAlpha;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

// ---------------------------------------------------------------------------
// 1. 星云背景
// ---------------------------------------------------------------------------

// 顶点着色器：不管镜头在哪，这块板子都直接铺满整个画面（裁剪空间坐标），放在最远处
const NEBULA_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

// 片元着色器：两层分形噪声叠出星云，越往边缘越暗；uScroll 让星云随滚动上移、颜色慢慢偏蓝
const NEBULA_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uAspect;
  uniform float uScroll;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 6; i++) {
      value += amplitude * noise(p);
      p *= 2.0;
      amplitude *= 0.5;
    }
    return value;
  }

  void main() {
    vec2 uv = vUv * 2.0 - 1.0;
    uv.x *= uAspect;
    uv.y -= uScroll * 2.4;
    float t = uTime * 0.03;

    float n1 = fbm(uv * 1.5 + vec2(t, -t * 0.6));
    float n2 = fbm(uv * 3.0 - vec2(t * 1.3, t * 0.4) + n1);

    vec3 deep = vec3(0.03, 0.015, 0.06);
    vec3 violet = mix(vec3(0.34, 0.12, 0.66), vec3(0.14, 0.2, 0.64), uScroll);
    vec3 crimson = mix(vec3(0.58, 0.07, 0.24), vec3(0.44, 0.1, 0.52), uScroll);
    vec3 cyan = vec3(0.05, 0.5, 0.68);

    vec3 color = deep;
    color = mix(color, violet, smoothstep(0.38, 0.85, n1) * 0.9);
    color = mix(color, crimson, smoothstep(0.55, 0.95, n2) * 0.55);
    color += cyan * pow(smoothstep(0.55, 1.0, n1 * n2 * 1.7), 2.0) * 0.4;

    float vignette = smoothstep(1.8, 0.2, length(vUv * 2.0 - 1.0));
    color *= 0.55 + 0.6 * vignette;
    gl_FragColor = vec4(color, 1.0);
  }
`;

/** 星云背景：一块铺满画面的板子，着色器里按时间流动；宽高比、滚动进度每一帧同步给着色器 */
const Nebula = ({ scrollProgress }) => {
  const material = useRef();
  const { size } = useThree();
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uAspect: { value: 1 }, uScroll: { value: 0 } }), []);

  // 每一帧推进时间、更新宽高比和滚动进度
  useFrame((state) => {
    material.current.uniforms.uTime.value = state.clock.elapsedTime;
    material.current.uniforms.uAspect.value = size.width / Math.max(size.height, 1);
    material.current.uniforms.uScroll.value = readProgress(scrollProgress);
  });

  return (
    <mesh frustumCulled={false} renderOrder={-1}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        ref={material}
        vertexShader={NEBULA_VERTEX}
        fragmentShader={NEBULA_FRAGMENT}
        uniforms={uniforms}
        depthWrite={false}
        depthTest={false}
      />
    </mesh>
  );
};

// ---------------------------------------------------------------------------
// 2. 远处星空
// ---------------------------------------------------------------------------

const STAR_COUNT = 7000;

// 远处星星的颜色：大多是白色，少数偏蓝、偏金
const STAR_COLORS = ['#ffffff', '#ffffff', '#e0e7ff', '#c7d2fe', '#fde68a'].map((hex) => new THREE.Color(hex));

// 顶点着色器：星星大小不随距离变（远处的星本来就一样细），每颗星按自己的节奏闪
const STAR_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = aSize * uPixelRatio;

    vColor = aColor;
    vAlpha = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * (0.6 + aPhase * 1.4) + aPhase * 6.2831));
  }
`;

/** 生成远处星空：星星散在镜头周围 40 ~ 90 的一层球壳上，大多很小，少数亮一点（只算一次） */
const createStarData = () => {
  const positions = new Float32Array(STAR_COUNT * 3);
  const sizes = new Float32Array(STAR_COUNT);
  const phases = new Float32Array(STAR_COUNT);
  const colors = new Float32Array(STAR_COUNT * 3);
  const direction = new THREE.Vector3();

  for (let i = 0; i < STAR_COUNT; i += 1) {
    direction.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
    const radius = 40 + Math.random() * 50;
    positions[i * 3] = direction.x * radius;
    positions[i * 3 + 1] = direction.y * radius;
    positions[i * 3 + 2] = direction.z * radius;

    sizes[i] = Math.random() < 0.04 ? 3 + Math.random() * 2 : 1.4 + Math.random() * 1.6;
    phases[i] = Math.random();

    const color = STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)];
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  return { positions, sizes, phases, colors };
};

/** 远处星空：整片星空极慢地转，往下滚时再多转一点，像镜头在往下看 */
const Starfield = ({ scrollProgress }) => {
  const group = useRef();
  const material = useRef();
  const { gl } = useThree();
  const data = useMemo(createStarData, []);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPixelRatio: { value: 1 } }), []);

  // 每一帧推进闪烁时间；星空的倾斜角度跟着滚动进度缓动过去
  useFrame((state, delta) => {
    material.current.uniforms.uTime.value = state.clock.elapsedTime;
    material.current.uniforms.uPixelRatio.value = gl.getPixelRatio();
    group.current.rotation.y += delta * 0.004;
    group.current.rotation.x += (readProgress(scrollProgress) * 0.55 - group.current.rotation.x) * 0.05;
  });

  return (
    <group ref={group}>
      <points frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[data.sizes, 1]} />
          <bufferAttribute attach="attributes-aPhase" args={[data.phases, 1]} />
          <bufferAttribute attach="attributes-aColor" args={[data.colors, 3]} />
        </bufferGeometry>
        <shaderMaterial
          ref={material}
          vertexShader={STAR_VERTEX}
          fragmentShader={FINE_POINT_FRAGMENT}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
};

// ---------------------------------------------------------------------------
// 3. 火星粒子
// ---------------------------------------------------------------------------

const EMBER_COUNT = 2400;

// 粒子的颜色：紫、粉、金、青
const EMBER_COLORS = ['#a78bfa', '#c084fc', '#f0abfc', '#fcd34d', '#67e8f9'].map((hex) => new THREE.Color(hex));

// 顶点着色器：粒子在 -12 ~ 12 的高度里循环往上飘，左右轻微摆动；离镜头越近越大，但有上限
const EMBER_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aSpeed;
  attribute float aSize;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.y = mod(p.y + uTime * aSpeed + 12.0, 24.0) - 12.0;
    p.x += sin(uTime * 0.3 + position.z * 2.0) * 0.3;

    vec4 viewPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = min(aSize * uPixelRatio * (11.0 / -viewPosition.z), 5.0 * uPixelRatio);

    vColor = aColor;
    vAlpha = 0.5 + 0.5 * sin(uTime * 2.2 + position.x * 12.0);
  }
`;

/** 生成火星粒子的初始数据：位置、上飘速度、大小、颜色（只在第一次渲染时算一次） */
const createEmberData = () => {
  const positions = new Float32Array(EMBER_COUNT * 3);
  const speeds = new Float32Array(EMBER_COUNT);
  const sizes = new Float32Array(EMBER_COUNT);
  const colors = new Float32Array(EMBER_COUNT * 3);

  for (let i = 0; i < EMBER_COUNT; i += 1) {
    positions[i * 3] = (Math.random() - 0.5) * 34;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 24;
    positions[i * 3 + 2] = -Math.random() * 22 + 4;
    speeds[i] = 0.1 + Math.random() * 0.35;
    sizes[i] = 1.5 + Math.random() * 3;

    const color = EMBER_COLORS[Math.floor(Math.random() * EMBER_COLORS.length)];
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  return { positions, speeds, sizes, colors };
};

/** 火星粒子：一个 Points 对象，运动全在着色器里算，CPU 每帧只更新时间 */
const Embers = () => {
  const material = useRef();
  const { gl } = useThree();
  const data = useMemo(createEmberData, []);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPixelRatio: { value: 1 } }), []);

  // 每一帧推进时间；像素比按屏幕实际值，高分屏上粒子不会变小
  useFrame((state) => {
    material.current.uniforms.uTime.value = state.clock.elapsedTime;
    material.current.uniforms.uPixelRatio.value = gl.getPixelRatio();
  });

  return (
    <points frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
        <bufferAttribute attach="attributes-aSpeed" args={[data.speeds, 1]} />
        <bufferAttribute attach="attributes-aSize" args={[data.sizes, 1]} />
        <bufferAttribute attach="attributes-aColor" args={[data.colors, 3]} />
      </bufferGeometry>
      <shaderMaterial
        ref={material}
        vertexShader={EMBER_VERTEX}
        fragmentShader={FINE_POINT_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
};

// ---------------------------------------------------------------------------
// 4. 星河（旋涡星系）
// ---------------------------------------------------------------------------

const GALAXY_STAR_COUNT = 80000; // 细星
const GALAXY_DUST_COUNT = 6000; // 旋臂上的淡光
const GALAXY_RADIUS = 15;
const GALAXY_ARMS = 4; // 旋臂条数
const GALAXY_SPIN = 1.05; // 离中心每远 1 个单位，旋臂多转的角度（弧度）
const GALAXY_BASE_Y = -5.1; // 页面在顶部时星系的高度，往下滚时再往下沉

// 从里到外的颜色：中心暖白、中间紫粉、外圈青蓝
const GALAXY_INSIDE = new THREE.Color('#ffe7c2');
const GALAXY_MIDDLE = new THREE.Color('#c084fc');
const GALAXY_OUTSIDE = new THREE.Color('#38bdf8');
const WHITE = new THREE.Color('#ffffff');

// 顶点着色器（细星和淡光共用）：每个点绕中心转，离中心越近转得越快（差速自转）；
// uSizeScale 控制大小随距离的变化，uMaxSize 是最大像素，uFade 是往下滚时的整体淡出
const GALAXY_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSizeScale;
  uniform float uMaxSize;
  uniform float uFade;
  attribute float aSize;
  attribute float aBright;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    float distanceToCenter = length(p.xz);
    float angle = atan(p.z, p.x) + uTime * 0.5 / (distanceToCenter + 1.4);
    p.x = cos(angle) * distanceToCenter;
    p.z = sin(angle) * distanceToCenter;

    vec4 viewPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = clamp(aSize * uPixelRatio * (uSizeScale / -viewPosition.z), 1.0, uMaxSize * uPixelRatio);

    vColor = aColor;
    float twinkle = 0.8 + 0.2 * sin(uTime * 1.7 + distanceToCenter * 3.0 + position.x * 9.0);
    vAlpha = aBright * twinkle * uFade;
  }
`;

// 淡光的片元着色器：边缘很柔的大光点，一层层叠起来像旋臂在发光
const GALAXY_DUST_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float alpha = pow(max(1.0 - d, 0.0), 2.2) * vAlpha;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/**
 * 生成星系里的点：沿几条螺旋旋臂分布，越往中心越密。
 * count 是个数；spread 是偏离旋臂的程度；dust 为 true 时生成淡光（大、暗、颜色偏紫），否则生成细星
 */
const createGalaxyData = (count, spread, dust) => {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const brights = new Float32Array(count);
  const color = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const radius = Math.pow(Math.random(), dust ? 1.4 : 1.2) * GALAXY_RADIUS;
    const armAngle = ((i % GALAXY_ARMS) / GALAXY_ARMS) * Math.PI * 2;
    const spinAngle = radius * GALAXY_SPIN;
    const offset = spread * (radius + 0.6);

    positions[i * 3] = Math.cos(armAngle + spinAngle) * radius + randomSpread(3) * offset;
    positions[i * 3 + 1] = randomSpread(3) * offset * 0.25; // 星系是扁的
    positions[i * 3 + 2] = Math.sin(armAngle + spinAngle) * radius + randomSpread(3) * offset;

    // 颜色按离中心的距离在三种颜色之间渐变；细星再随机掺一点白，颜色更丰富
    const t = radius / GALAXY_RADIUS;

    if (t < 0.45) color.copy(GALAXY_INSIDE).lerp(GALAXY_MIDDLE, t / 0.45);
    else color.copy(GALAXY_MIDDLE).lerp(GALAXY_OUTSIDE, (t - 0.45) / 0.55);

    if (!dust) color.lerp(WHITE, Math.random() * 0.35);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;

    if (dust) {
      sizes[i] = 20 + Math.random() * 26;
      brights[i] = 0.035 + Math.random() * 0.035;
    } else {
      // 绝大多数是 1 ~ 2 像素的细星，3% 是亮星
      const bright = Math.random() < 0.03;
      sizes[i] = bright ? 2.4 + Math.random() * 1.4 : 0.7 + Math.random() * 0.8;
      brights[i] = bright ? 1 : 0.35 + 0.65 * Math.pow(Math.random(), 0.6);
    }
  }

  return { positions, colors, sizes, brights };
};

/** 星系中心的光晕贴图：用 canvas 画一个从白到紫再到透明的径向渐变 */
const createGlowTexture = () => {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255, 244, 225, 1)');
  gradient.addColorStop(0.16, 'rgba(255, 206, 160, 0.7)');
  gradient.addColorStop(0.42, 'rgba(168, 85, 247, 0.22)');
  gradient.addColorStop(1, 'rgba(76, 29, 149, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};

/** 星系里的一层点（细星或淡光）：几何数据 + 共用的顶点着色器，材质交给调用方的 ref 每一帧更新 */
const GalaxyLayer = ({ data, materialRef, uniforms, fragmentShader }) => (
  <points frustumCulled={false}>
    <bufferGeometry>
      <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
      <bufferAttribute attach="attributes-aColor" args={[data.colors, 3]} />
      <bufferAttribute attach="attributes-aSize" args={[data.sizes, 1]} />
      <bufferAttribute attach="attributes-aBright" args={[data.brights, 1]} />
    </bufferGeometry>
    <shaderMaterial
      ref={materialRef}
      vertexShader={GALAXY_VERTEX}
      fragmentShader={fragmentShader}
      uniforms={uniforms}
      transparent
      depthWrite={false}
      blending={THREE.AdditiveBlending}
    />
  </points>
);

/** 一层星系点要用的 uniform（时间、像素比、大小随距离的系数、最大像素、淡出） */
const galaxyUniforms = (sizeScale, maxSize) => ({
  uTime: { value: 0 },
  uPixelRatio: { value: 1 },
  uSizeScale: { value: sizeScale },
  uMaxSize: { value: maxSize },
  uFade: { value: 1 },
});

/**
 * 星河：斜着放在按钮下方的旋涡星系（占原来卡牌环的位置），近的一半从画面下沿铺出去，远的一半在标题后面淡淡露出来。
 * 两层点：8 万颗细星 + 6000 个淡光点，中心叠一团光晕。往下滚时整个星系往下沉、慢慢淡出
 */
const Galaxy = ({ scrollProgress }) => {
  const group = useRef();
  const starMaterial = useRef();
  const dustMaterial = useRef();
  const glowMaterial = useRef();
  const { gl } = useThree();

  const stars = useMemo(() => createGalaxyData(GALAXY_STAR_COUNT, 0.36, false), []);
  const dust = useMemo(() => createGalaxyData(GALAXY_DUST_COUNT, 0.22, true), []);
  const glowTexture = useMemo(createGlowTexture, []);
  const starUniforms = useMemo(() => galaxyUniforms(22, 6), []);
  const dustUniforms = useMemo(() => galaxyUniforms(22, 90), []);

  // 每一帧：推进时间；按滚动进度让星系下沉、淡出（滚过页面的 40% 左右基本看不见了）
  useFrame((state) => {
    const progress = readProgress(scrollProgress);
    const fade = 1 - THREE.MathUtils.smoothstep(progress, 0, 0.4) * 0.92;

    [starMaterial.current, dustMaterial.current].forEach((material) => {
      material.uniforms.uTime.value = state.clock.elapsedTime;
      material.uniforms.uPixelRatio.value = gl.getPixelRatio();
      material.uniforms.uFade.value = fade;
    });

    glowMaterial.current.opacity = fade;
    group.current.position.y += (GALAXY_BASE_Y - progress * 9 - group.current.position.y) * 0.08;
  });

  return (
    <group ref={group} position={[0, GALAXY_BASE_Y, -6.5]} rotation={[0.62, 0, 0.12]}>
      <GalaxyLayer
        data={dust}
        materialRef={dustMaterial}
        uniforms={dustUniforms}
        fragmentShader={GALAXY_DUST_FRAGMENT}
      />
      <GalaxyLayer
        data={stars}
        materialRef={starMaterial}
        uniforms={starUniforms}
        fragmentShader={FINE_POINT_FRAGMENT}
      />

      {/* 中心的光晕：精灵总是正对镜头 */}
      <sprite scale={[9, 9, 1]}>
        <spriteMaterial
          ref={glowMaterial}
          map={glowTexture}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
};

// ---------------------------------------------------------------------------
// 卡牌环（先停用：等补上新的卡牌美术，传 cardImages 进来就会显示）
// ---------------------------------------------------------------------------

const CARD_WIDTH = 1.6;
const CARD_HEIGHT = CARD_WIDTH / 0.77; // 卡牌图片的宽高比约 0.77
const RING_RADIUS = 7.5;

/** 一张漂浮的卡：放在环上第 index 个位置，面朝外，自己上下浮动、轻轻摇摆 */
const FloatingCard = ({ texture, index, count }) => {
  const mesh = useRef();
  const angle = (index / count) * Math.PI * 2;

  // 每一帧算浮动的高度和摇摆角度，每张卡错开相位
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    mesh.current.position.y = Math.sin(t * 0.8 + index * 1.7) * 0.3;
    mesh.current.rotation.z = Math.sin(t * 0.5 + index) * 0.06;
  });

  return (
    <group position={[Math.sin(angle) * RING_RADIUS, 0, Math.cos(angle) * RING_RADIUS]} rotation={[0, angle, 0]}>
      <mesh ref={mesh}>
        <planeGeometry args={[CARD_WIDTH, CARD_HEIGHT]} />
        <meshBasicMaterial map={texture} transparent side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </group>
  );
};

/** 卡牌环：加载卡牌图片做贴图，整圈慢慢转；环放得比标题低，前排的卡从画面下沿扫过，不挡标题和按钮 */
const CardRing = ({ images }) => {
  const group = useRef();
  const textures = useLoader(THREE.TextureLoader, images);

  // 贴图按 sRGB 显示，颜色才和原图一样
  useMemo(() => textures.forEach((texture) => { texture.colorSpace = THREE.SRGBColorSpace; }), [textures]);

  // 每一帧转一点
  useFrame((state, delta) => {
    group.current.rotation.y += delta * 0.07;
  });

  return (
    <group ref={group} position={[0, -2.8, -6.5]} rotation={[0.12, 0, 0]}>
      {textures.map((texture, index) => (
        <FloatingCard key={images[index]} texture={texture} index={index} count={textures.length} />
      ))}
    </group>
  );
};

// ---------------------------------------------------------------------------
// 镜头和整个画布
// ---------------------------------------------------------------------------

/** 镜头视差：记下鼠标在窗口里的位置（-1 ~ 1），每一帧让镜头慢慢靠过去；往下滚时镜头再轻轻往下移一点 */
const CameraRig = ({ scrollProgress }) => {
  const pointer = useRef({ x: 0, y: 0 });

  // 鼠标在整个窗口上移动都算（画布被页面文字盖着，收不到自己的鼠标事件）
  useEffect(() => {
    // 把鼠标坐标换算成 -1 ~ 1
    const onMove = (event) => {
      pointer.current.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = -((event.clientY / window.innerHeight) * 2 - 1);
    };

    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  // 镜头位置向鼠标方向缓动，始终看着场景中心
  useFrame(({ camera }) => {
    const targetY = pointer.current.y * 0.55 - readProgress(scrollProgress) * 1.2;
    camera.position.x += (pointer.current.x * 0.9 - camera.position.x) * 0.035;
    camera.position.y += (targetY - camera.position.y) * 0.035;
    camera.lookAt(0, -0.4, -4);
  });

  return null;
};

/**
 * 首页背景画布。
 *   cardImages：卡牌环用的图片地址（10 张左右）。没传或者是空数组就显示星河；以后补上新的卡牌美术，传进来就换成卡牌环
 *   scrollProgress：页面的滚动进度（motion 的 MotionValue，0 ~ 1），星云、星空、星河、镜头都跟着它变
 */
const HeroScene = ({ cardImages = [], scrollProgress }) => (
  <Canvas dpr={[1, 1.5]} camera={{ position: [0, 0, 9], fov: 50, far: 200 }} gl={{ antialias: true }}>
    <Nebula scrollProgress={scrollProgress} />
    <Starfield scrollProgress={scrollProgress} />
    <Embers />
    {cardImages.length > 0 ? <CardRing images={cardImages} /> : <Galaxy scrollProgress={scrollProgress} />}
    <CameraRig scrollProgress={scrollProgress} />
  </Canvas>
);

// 星云和远处星空也给小人展示台当背景用（前端美化第 2 步）
export { Nebula, Starfield };

export default HeroScene;
