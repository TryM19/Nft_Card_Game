/**
 * 「灵契仙山」四周从云海里长出来的石峰（11-10，用户：建模太简陋，再细致一些；参照张家界、黄山的石峰）：
 *   - 石峰：高高的石柱，侧面有一道道竖着的石棱、横着的岩层，越往上越亮，峰顶长青苔
 *   - 黄山松：弯弯的树干、几根平伸的枝，枝头是一团团扁平的松针（零件合成一块，一棵松一次画完）
 *   - 左边那座石峰上挂一道瀑布（着色器画往下流的水线），落进云里
 * 石峰都放在镜头看得到的左右两边和远处，不挡台面上的牌和小人。
 * 11-10（用户：还要再细）第二次细化：每座主峰旁边长一两根小峰凑成一簇；峰顶加灌木和石块；右边那座也挂一道瀑布
 */
import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import { alongSegment, mergeParts, part, placed, seeded } from '../common';

// 石峰：位置（x、z）、峰顶高度、半径、整座多高、种子、峰顶上的松树（[x, z, 大小, 第几种松]）。
// 都比台面低、离台子远，峰顶从云海（y = -3.4）里露出来；细高的峰更像张家界那样的石柱
export const PEAKS = [
  {
    x: -12.6,
    z: -3.6,
    top: -1.5,
    radius: 1.15,
    height: 14,
    seed: 3,
    pines: [[-0.2, 0.15, 1.2, 0], [0.4, -0.25, 0.85, 1]],
  },
  { x: -9.8, z: -12.6, top: -2.1, radius: 1.0, height: 13, seed: 17, pines: [[0.05, 0.05, 1.05, 2]] },
  { x: 12.9, z: -2.4, top: -1.8, radius: 1.05, height: 14, seed: 29, pines: [[0.15, 0.1, 1.15, 1]] },
  { x: 10.4, z: -13.2, top: -2.3, radius: 1.25, height: 13, seed: 41, pines: [[-0.2, 0.05, 1.1, 0]] },
  { x: -15.6, z: 4.6, top: -2.5, radius: 1.35, height: 13, seed: 53, pines: [[0.2, 0.1, 1.25, 2]] },
  { x: 15.9, z: 5.2, top: -2.3, radius: 1.15, height: 13, seed: 67, pines: [[0, 0, 1.15, 0]] },
  { x: 1.6, z: -17.6, top: -2.8, radius: 1.5, height: 13, seed: 79, pines: [[0.4, 0.1, 1.25, 1]] },
  { x: -9.9, z: 1.6, top: -2.9, radius: 0.6, height: 10, seed: 91, pines: [[0, 0, 0.8, 1]] },
  { x: 10.1, z: 2.4, top: -3.0, radius: 0.55, height: 10, seed: 97, pines: [] },
];

const ROCK_LIGHT = new THREE.Color('#A7A196');
const ROCK_BASE = new THREE.Color('#77716A');
const ROCK_GROOVE = new THREE.Color('#4E4943');
const MOSS = new THREE.Color('#4F6A47');

/**
 * 一座石峰：圆柱分很多段，按角度加竖着的石棱、按高度加横着的岩层和整体的鼓凹；
 * 顶点颜色：越往上越亮，石棱凹进去的地方暗，峰顶一圈是青苔
 */
const peakGeometry = ({ radius, height, seed }) => {
  const geometry = new THREE.CylinderGeometry(radius, radius * 0.8, height, 36, 56);
  const position = geometry.attributes.position;
  const point = new THREE.Vector3();
  const colors = [];

  for (let i = 0; i < position.count; i += 1) {
    point.fromBufferAttribute(position, i);
    const up = (point.y + height / 2) / height; // 0 = 最下面，1 = 峰顶
    const angle = Math.atan2(point.z, point.x);
    const distance = Math.hypot(point.x, point.z);
    let ridge = 0;

    // 侧面变形（顶面、底面的圆心不动）
    if (distance > 0.001) {
      ridge = Math.sin(angle * 9 + seed) * 0.07
        + Math.sin(angle * 17 + up * 4 + seed) * 0.045
        + Math.sin(angle * 29 + seed * 2) * 0.02;

      const strata = Math.sin(up * 38 + seed) * 0.025 + Math.sin(up * 91 + angle * 3) * 0.01;
      const bulge = 1 + 0.1 * Math.sin(up * 3.4 + seed) + 0.08 * Math.sin(up * 7.1 + seed * 1.7);
      const scale = bulge * (1 + ridge + strata);
      point.x *= scale;
      point.z *= scale;
      position.setXYZ(i, point.x, point.y, point.z);
    }

    // 峰顶的面中间拱起来一点（不是平平的一块）
    const isTop = point.y >= height / 2 - 0.001;

    if (isTop) {
      point.y += (1 - Math.min(1, distance / radius)) * 0.22;
      position.setY(i, point.y);
    }

    const shade = ROCK_BASE.clone().lerp(ROCK_LIGHT, THREE.MathUtils.smoothstep(up, 0.15, 0.95));

    if (ridge < 0) {
      shade.lerp(ROCK_GROOVE, Math.min(1, -ridge / 0.1) * 0.7);
    }

    if (up > 0.965 || isTop) {
      shade.lerp(MOSS, 0.75);
    }

    colors.push(shade.r, shade.g, shade.b);
  }

  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
};

/**
 * 一团松针：压扁的二十面体，顶点随手挪一点（不那么规整），上面亮、下面暗，摆到 matrix 的位置
 */
const needlePad = (radius, matrix, rand) => {
  const geometry = new THREE.IcosahedronGeometry(radius, 1);
  const position = geometry.attributes.position;
  const dark = new THREE.Color('#203A28');
  const light = new THREE.Color(rand() < 0.5 ? '#3E6B48' : '#4A7A50');
  const colors = [];

  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i) * (0.85 + rand() * 0.3);
    const y = position.getY(i) * 0.4;
    const z = position.getZ(i) * (0.85 + rand() * 0.3);
    position.setXYZ(i, x, y, z);
    const shade = dark.clone().lerp(light, y > 0 ? 1 : 0.25);
    colors.push(shade.r, shade.g, shade.b);
  }

  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return part(geometry, { matrix, keepUv: false });
};

/**
 * 一棵黄山松（合成一块几何体）：树干是几段由粗到细、往一边歪的圆柱；
 * 树干上长出几根差不多平伸的枝，每根枝头一簇扁平的松针，树顶再一簇
 */
const pineGeometry = (seed) => {
  const rand = seeded(seed);
  const parts = [];
  const bark = '#4B3A2C';
  const lean = (rand() - 0.5) * 0.7;

  const trunk = [
    [0, 0, 0],
    [lean * 0.2, 0.35, 0.05],
    [lean * 0.5 - 0.06, 0.7, -0.05],
    [lean * 0.8 + 0.08, 1.0, 0.04],
    [lean + 0.16, 1.24, 0],
  ];

  // 树干：一段一段由粗到细
  for (let i = 0; i < trunk.length - 1; i += 1) {
    const from = new THREE.Vector3(...trunk[i]);
    const to = new THREE.Vector3(...trunk[i + 1]);
    const thick = 0.075 * (1 - i * 0.17);
    const thin = 0.075 * (1 - (i + 1) * 0.17);

    parts.push(part(new THREE.CylinderGeometry(thin, thick, from.distanceTo(to), 7), {
      matrix: alongSegment(trunk[i], trunk[i + 1]),
      color: bark,
      keepUv: false,
    }));
  }

  // 平伸的枝：从树干第 2 ~ 4 个点长出来，朝不同方向，枝头一簇松针
  const arms = [
    { from: 1, angle: rand() * Math.PI * 2, length: 0.62 },
    { from: 2, angle: rand() * Math.PI * 2, length: 0.78 },
    { from: 2, angle: rand() * Math.PI * 2, length: 0.55 },
    { from: 3, angle: rand() * Math.PI * 2, length: 0.5 },
  ];

  arms.forEach(({ from, angle, length }) => {
    const start = trunk[from];

    const bend = [
      start[0] + Math.cos(angle) * length * 0.55,
      start[1] + 0.12,
      start[2] + Math.sin(angle) * length * 0.55,
    ];

    const end = [start[0] + Math.cos(angle) * length, start[1] + 0.1, start[2] + Math.sin(angle) * length];

    [[start, bend], [bend, end]].forEach(([a, b], k) => {
      const segment = new THREE.Vector3(...a).distanceTo(new THREE.Vector3(...b));

      parts.push(part(new THREE.CylinderGeometry(0.02 - k * 0.005, 0.032 - k * 0.008, segment, 6), {
        matrix: alongSegment(a, b),
        color: bark,
        keepUv: false,
      }));
    });

    for (let p = 0; p < 4; p += 1) {
      const pad = [
        end[0] + (rand() - 0.5) * 0.36,
        end[1] + 0.04 + (rand() - 0.5) * 0.08,
        end[2] + (rand() - 0.5) * 0.36,
      ];

      parts.push(needlePad(0.17 + rand() * 0.09, placed(pad, [0, rand() * Math.PI, 0]), rand));
    }
  });

  // 树顶一簇
  const crown = trunk[trunk.length - 1];

  for (let p = 0; p < 5; p += 1) {
    const pad = [
      crown[0] + (rand() - 0.5) * 0.4,
      crown[1] + 0.02 + (rand() - 0.5) * 0.1,
      crown[2] + (rand() - 0.5) * 0.4,
    ];

    parts.push(needlePad(0.19 + rand() * 0.1, placed(pad, [0, rand() * Math.PI, 0]), rand));
  }

  return mergeParts(parts);
};

const WATER_VERTEX = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// 瀑布：分成十几条竖线，每条按自己的速度往下流（亮的水线一段一段往下走），两边、底下淡掉
const WATER_FRAGMENT = `
  uniform float uTime;
  varying vec2 vUv;

  float hash(float n) {
    return fract(sin(n) * 43758.5453);
  }

  void main() {
    float column = floor(vUv.x * 18.0);
    float speed = 0.5 + hash(column) * 0.5;
    float streak = fract(vUv.y * 3.0 + uTime * speed + hash(column + 3.1));
    float line = smoothstep(0.0, 0.5, streak) * (1.0 - smoothstep(0.5, 1.0, streak));
    float edge = smoothstep(0.0, 0.25, vUv.x) * (1.0 - smoothstep(0.75, 1.0, vUv.x));
    float fade = smoothstep(0.0, 0.4, vUv.y);
    vec3 color = mix(vec3(0.78, 0.86, 0.92), vec3(1.0), line);
    gl_FragColor = vec4(color, (0.4 + 0.45 * line) * edge * fade);
    #include <colorspace_fragment>
  }
`;

/** 一道瀑布：竖着的长条，着色器画往下流的水；position 是中心、facing 是朝哪个方向（绕 y 轴的角度） */
const Waterfall = ({ position, facing, height }) => {
  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: WATER_VERTEX,
    fragmentShader: WATER_FRAGMENT,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  }), []);

  // 每一帧：把时间交给着色器，水往下流
  useFrame((state) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return (
    <mesh position={position} rotation={[0, facing, 0]} material={material}>
      <planeGeometry args={[0.5, height]} />
    </mesh>
  );
};

/**
 * 峰顶的灌木和石块（合成一块，顶点颜色，11-10 第二次细化）：
 * 几团压扁的绿色小球当灌木、几块灰色的多面体当石头，随手撒在峰顶上（离边留一点）
 */
const summitGeometry = (radius, seed) => {
  const rand = seeded(seed * 7 + 1);
  const parts = [];

  for (let k = 0; k < 4; k += 1) {
    const angle = rand() * Math.PI * 2;
    const distance = radius * (0.25 + rand() * 0.45);
    const size = 0.13 + rand() * 0.12;

    parts.push(part(new THREE.IcosahedronGeometry(size, 1), {
      matrix: placed(
        [Math.cos(angle) * distance, size * 0.35, Math.sin(angle) * distance],
        [0, rand() * Math.PI, 0],
        [1, 0.6, 1],
      ),
      color: rand() < 0.5 ? '#3D6346' : '#4D7650',
      keepUv: false,
    }));
  }

  for (let k = 0; k < 2; k += 1) {
    const angle = rand() * Math.PI * 2;
    const distance = radius * (0.2 + rand() * 0.5);
    const size = 0.09 + rand() * 0.1;

    parts.push(part(new THREE.DodecahedronGeometry(size, 0), {
      matrix: placed(
        [Math.cos(angle) * distance, size * 0.4, Math.sin(angle) * distance],
        [rand(), rand(), rand()],
        [1, 0.7, 1],
      ),
      color: '#8C877F',
      keepUv: false,
    }));
  }

  return mergeParts(parts);
};

/**
 * 主峰旁边的小峰（11-10 第二次细化）：每座主峰旁边长一两根更细、更矮的石柱，凑成一簇，轮廓不那么孤零零
 */
const satellitesOf = ({ x, z, top, radius, height, seed }) => {
  const rand = seeded(seed * 13 + 5);
  const count = radius > 0.8 ? 2 : 1;

  return Array.from({ length: count }, (_, k) => {
    const angle = rand() * Math.PI * 2;
    const distance = radius * (1.15 + rand() * 0.45);
    const scale = 0.38 + rand() * 0.22;

    return {
      x: x + Math.cos(angle) * distance,
      z: z + Math.sin(angle) * distance,
      top: top - 0.6 - rand() * 1.2,
      radius: radius * scale,
      height: height * 0.85,
      seed: seed * 100 + k,
    };
  });
};

/** 一座石峰、峰顶的松树、灌木和石块（松树的几何体由外面做好传进来，几座峰共用） */
const Peak = ({ x, z, top, radius, height, seed, pines = [], pineGeometries, plain = false }) => {
  const rock = useMemo(() => peakGeometry({ radius, height, seed }), [radius, height, seed]);
  const summit = useMemo(() => (plain ? null : summitGeometry(radius, seed)), [plain, radius, seed]);

  return (
    <group position={[x, top, z]}>
      <mesh geometry={rock} position={[0, -height / 2, 0]} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.95} />
      </mesh>
      {summit && (
        <mesh geometry={summit} position={[0, 0.12, 0]}>
          <meshStandardMaterial vertexColors roughness={0.9} flatShading />
        </mesh>
      )}
      {pines.map(([px, pz, scale, kind]) => (
        <mesh key={`${px},${pz}`} geometry={pineGeometries[kind]} position={[px, 0.1, pz]} scale={scale} castShadow>
          <meshStandardMaterial vertexColors roughness={0.9} flatShading />
        </mesh>
      ))}
    </group>
  );
};

/** 一道挂在某座石峰朝台子那一面的瀑布：算好位置和朝向 */
const waterfallOn = (peak, height) => {
  const facing = Math.atan2(-peak.x, -peak.z); // 朝着台子那一面

  return {
    facing,
    height,
    position: [
      peak.x + Math.sin(facing) * peak.radius * 1.08,
      peak.top - 0.15 - height / 2,
      peak.z + Math.cos(facing) * peak.radius * 1.08,
    ],
  };
};

/** 所有石峰（每座带一两根小峰）、峰顶的松树灌木石块，和左右两座峰上的瀑布 */
const Peaks = () => {
  const pineGeometries = useMemo(() => [pineGeometry(101), pineGeometry(202), pineGeometry(303)], []);
  const satellites = useMemo(() => PEAKS.flatMap(satellitesOf), []);
  const falls = [waterfallOn(PEAKS[0], 5), waterfallOn(PEAKS[2], 4.2)];

  return (
    <group>
      {PEAKS.map((peak) => (
        <Peak key={peak.seed} {...peak} pineGeometries={pineGeometries} />
      ))}
      {satellites.map((peak) => (
        <Peak key={peak.seed} {...peak} pineGeometries={pineGeometries} plain />
      ))}
      {falls.map((fall) => (
        <Waterfall key={fall.facing} {...fall} />
      ))}
    </group>
  );
};

export default Peaks;
