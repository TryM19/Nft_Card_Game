/**
 * 「灵契仙山」的云和仙鹤（11-09 写在 XianshanEnvironment.jsx 里，11-10 拆出来、加细节）：
 *   - CloudSea：脚下的云海（着色器画的两层噪声，慢慢流动，远处融进雾里；11-13 起可以在远处变透明，露出全景远景）
 *   - CloudPuffs：一团团的云（永远面朝镜头的贴片），围着台子的下沿，各自慢慢飘；11-16 起贴即梦画的透明云团
 *   - Cranes：两只仙鹤绕着台子外面慢慢飞，翅膀一扇一扇（羽翼贴图与鹤身贴图分开）
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import cloudPuffUrl from '../../../../assets/scenes/xianshan-cloud-puff.png';
import craneBodyUrl from '../../../../assets/scenes/xianshan-crane-body.png';
import craneWingUrl from '../../../../assets/scenes/xianshan-crane-wing.png';
import { seeded } from '../common';
import { loadXianshanTexture } from './textureLoading';

const CLOUD_VERTEX = `
  varying vec3 vWorld;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// 云海：两层噪声叠出云的浓淡，浓的地方亮、缝里偏蓝灰；按到镜头的距离融进雾的颜色；
// 11-13 加：按离台子中心的水平距离，从 uFadeNear 到 uFadeFar 慢慢变透明（有全景远景时露出后面的全景）
const CLOUD_FRAGMENT = `
  uniform float uTime;
  uniform vec3 uLight;
  uniform vec3 uShade;
  uniform vec3 uDeep;
  uniform vec3 uFog;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uFadeNear;
  uniform float uFadeFar;
  varying vec3 vWorld;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 6; i++) {
      value += amplitude * noise(p);
      p = p * 2.02 + vec2(1.7, 9.2);
      amplitude *= 0.5;
    }
    return value;
  }

  void main() {
    vec2 p = vWorld.xz * 0.075;
    vec2 drift = vec2(uTime * 0.012, uTime * 0.005);
    float base = fbm(p + drift);
    float detail = fbm(p * 2.6 - drift * 1.7 + 3.1);
    float density = smoothstep(0.3, 0.74, base * 0.75 + detail * 0.35);

    vec3 color = mix(uDeep, uShade, smoothstep(0.0, 0.45, density));
    color = mix(color, uLight, smoothstep(0.45, 0.95, density));

    float distanceToEye = distance(vWorld, cameraPosition);
    color = mix(color, uFog, smoothstep(uFogNear, uFogFar, distanceToEye));

    float edge = 1.0 - smoothstep(uFadeNear, uFadeFar, length(vWorld.xz));
    gl_FragColor = vec4(color, edge);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// 不传 fade 时云海一直铺到边（和 11-13 以前一样）：开始变透明的距离比云海平面还大，就等于不变透明
const NO_FADE = [1000, 1001];

/**
 * 脚下的云海：一大块平面，用着色器画慢慢流动的云，远处融进雾里。
 * fade = [从多远开始变透明, 到多远完全透明]（离台子中心的水平距离）：有全景远景时传，好露出后面的全景（11-13）
 */
export const CloudSea = ({ scene, fade = NO_FADE }) => {
  const [fadeNear, fadeFar] = fade;
  const fades = fadeNear < NO_FADE[0];

  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    transparent: fades,
    uniforms: {
      uTime: { value: 0 },
      uLight: { value: new THREE.Color('#FFFFFF') },
      uShade: { value: new THREE.Color('#C8D6E1') },
      uDeep: { value: new THREE.Color('#8FA6BA') },
      uFog: { value: new THREE.Color(scene.fog.color) },
      uFogNear: { value: scene.fog.near },
      uFogFar: { value: scene.fog.far },
      uFadeNear: { value: fadeNear },
      uFadeFar: { value: fadeFar },
    },
  }), [scene.fog.color, scene.fog.near, scene.fog.far, fades, fadeNear, fadeFar]);

  // 材质通过属性传给 mesh，R3F 不会按声明式子节点回收；替换材质或卸载云海时显式释放。
  useEffect(() => () => material.dispose(), [material]);

  // 每一帧：把时间交给着色器，云慢慢飘
  useFrame((state) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
  });

  // 变透明的时候排在别的半透明东西（云团、花瓣）前面画，免得后画的云海把它们盖住
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -3.4, 0]} material={material} renderOrder={-0.5}>
      <planeGeometry args={[240, 240]} />
    </mesh>
  );
};

const puff = {}; // 整个页面共用的云团贴图
const craneBodyTexture = {}; // 两只仙鹤共用一张鹤身贴图
const craneWingTexture = {}; // 两只仙鹤共用一张羽翼贴图

/** 一团云的贴图：即梦画的白色厚涂云团，PNG 透明通道保留柔和边缘 */
const getPuffTexture = () => {
  if (puff.texture) {
    return puff.texture;
  }

  puff.texture = loadXianshanTexture(cloudPuffUrl);
  puff.texture.colorSpace = THREE.SRGBColorSpace;
  puff.texture.anisotropy = 8;
  return puff.texture;
};

/** 仙鹤鹤身：一张透明 RGBA 图，两只仙鹤共用 */
const getCraneBodyTexture = () => {
  if (craneBodyTexture.texture) {
    return craneBodyTexture.texture;
  }

  craneBodyTexture.texture = loadXianshanTexture(craneBodyUrl);
  craneBodyTexture.texture.colorSpace = THREE.SRGBColorSpace;
  craneBodyTexture.texture.anisotropy = 8;
  return craneBodyTexture.texture;
};

/** 仙鹤羽翼：一张透明羽毛图，两侧翅膀共用，翅尖黑色仍由几何体顶点颜色叠出来 */
const getCraneWingTexture = () => {
  if (craneWingTexture.texture) {
    return craneWingTexture.texture;
  }

  craneWingTexture.texture = loadXianshanTexture(craneWingUrl);
  craneWingTexture.texture.colorSpace = THREE.SRGBColorSpace;
  craneWingTexture.texture.anisotropy = 8;
  return craneWingTexture.texture;
};

/**
 * 云团摆在哪：一圈绕着台子最下一层（半径 8.6 ~ 11）。
 * 11-13 用户「拿掉小石峰」：原来缠在每座石峰半腰的云团也一起拿掉了，不然会悬在半空
 */
const puffLayout = () => {
  const rand = seeded(909);

  const ring = Array.from({ length: 20 }, (_, i) => {
    const angle = (i / 20) * Math.PI * 2 + rand() * 0.25;
    const radius = 8.6 + rand() * 2.4;
    const width = 3.6 + rand() * 3.2;
    return { x: Math.cos(angle) * radius, y: -3.2 + rand() * 0.9, z: Math.sin(angle) * radius, width };
  });

  return ring.map((cloud) => ({ ...cloud, height: cloud.width * 0.55, phase: rand() * Math.PI * 2 }));
};

/** 一团团的云，各自慢慢左右飘 */
export const CloudPuffs = () => {
  const sprites = useRef([]);
  const puffs = useMemo(puffLayout, []);

  // 每一帧：每团云按自己的节奏左右飘一点
  useFrame((state) => {
    const t = state.clock.elapsedTime;

    puffs.forEach((cloud, i) => {
      const sprite = sprites.current[i];

      if (sprite) {
        sprite.position.x = cloud.x + Math.sin(t * 0.05 + cloud.phase) * 0.4;
      }
    });
  });

  return (
    <group>
      {puffs.map((cloud, i) => (
        <sprite
          key={i}
          ref={(node) => { sprites.current[i] = node; }}
          position={[cloud.x, cloud.y, cloud.z]}
          scale={[cloud.width, cloud.height, 1]}
        >
          <spriteMaterial map={getPuffTexture()} transparent depthWrite={false} opacity={0.92} />
        </sprite>
      ))}
    </group>
  );
};

/**
 * 仙鹤的身子：一张透明 PNG 贴在水平平面上；鹤头朝 +z。
 * 几何体只提供比例和 UV，细节、轮廓、尾羽与腿都来自贴图。
 */
const craneBodyGeometry = () => {
  const geometry = new THREE.PlaneGeometry(0.885, 1.18);
  geometry.rotateX(-Math.PI / 2);

  // 平面朝上时，局部 y+ 会映到 z-；翻转 V 轴让贴图顶端（鹤头）落在 +z。
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setY(i, 1 - uv.getY(i));
  }
  uv.needsUpdate = true;
  return geometry;
};

/**
 * 一只翅膀（顶点颜色）：从翅根往外伸的长条，后缘有几道锯齿像飞羽；离翅根远的地方（翅尖）是黑的。
 * 翅膀在 xz 平面里，往 +x 伸出去；另一边的翅膀把它镜像过去
 */
const wingGeometry = () => {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.08);
  shape.lineTo(0.3, 0.1);
  shape.lineTo(0.56, 0.06);
  shape.lineTo(0.64, -0.02);
  shape.lineTo(0.52, -0.08);
  shape.lineTo(0.46, -0.04);
  shape.lineTo(0.4, -0.12);
  shape.lineTo(0.32, -0.08);
  shape.lineTo(0.24, -0.15);
  shape.lineTo(0.12, -0.1);
  shape.lineTo(0, -0.08);
  shape.closePath();

  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  geometry.computeBoundingBox();
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const bounds = geometry.boundingBox;
  const width = bounds.max.x - bounds.min.x;
  const depth = bounds.max.z - bounds.min.z;
  const white = new THREE.Color('#F4F2EC');
  const black = new THREE.Color('#1E1E1E');
  const colors = [];

  for (let i = 0; i < position.count; i += 1) {
    // ShapeGeometry 默认 UV 直接使用形状坐标，会只采到贴图的一小角；把整个羽翼范围映射到整张图。
    uv.setXY(
      i,
      (position.getX(i) - bounds.min.x) / width,
      (position.getZ(i) - bounds.min.z) / depth,
    );

    const shade = position.getX(i) > 0.44 ? black : white;
    colors.push(shade.r, shade.g, shade.b);
  }

  uv.needsUpdate = true;
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
};

// 两只仙鹤：绕着台子飞的半径、高度、一圈飞多久（秒，负数是反着飞）、起点（都是放大前的世界坐标）
const CRANES = [
  { radius: 11.4, height: 0.9, period: 46, phase: 0.3 },
  { radius: 12.8, height: 0.3, period: -58, phase: 2.6 },
];

const CRANE_SCALE = 2.2; // 整只放大多少倍好看清

/**
 * 一只仙鹤：沿着圆圈飞，身子朝飞的方向、往圈里微微侧倾，翅膀上下扇。
 * 只在远处那半圈（世界坐标 z < -1.5）看得见，飞到我这边以前慢慢淡掉，免得挡住我的手牌
 */
const Crane = ({ radius, height, period, phase, body, wing, previewPosition, previewRotation }) => {
  const group = useRef();
  const left = useRef();
  const right = useRef();
  const materials = useRef([]);
  const local = radius / CRANE_SCALE;

  // 每一帧：算出圆圈上的位置和朝向 → 上下浮一点 → 两只翅膀一起扇 → 按在哪半圈调透明度
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const flap = Math.sin(t * 3.2 + phase) * 0.55;

    if (previewPosition) {
      group.current.position.set(...previewPosition);
      group.current.rotation.set(...previewRotation);
      left.current.rotation.z = flap;
      right.current.rotation.z = flap;
      materials.current.forEach((material) => {
        material.opacity = 1;
      });
      group.current.visible = true;
      return;
    }

    const angle = phase + (t / period) * Math.PI * 2;
    const direction = Math.sign(period);

    group.current.position.set(
      Math.cos(angle) * local,
      (height + Math.sin(t * 0.7 + phase) * 0.15) / CRANE_SCALE,
      Math.sin(angle) * local,
    );

    group.current.rotation.set(0, -angle - (direction > 0 ? 0 : Math.PI), direction * 0.25);

    left.current.rotation.z = flap;
    right.current.rotation.z = flap; // 右翅膀外面套了镜像，转同样的角度就是对称地扇

    const worldZ = Math.sin(angle) * radius;
    const opacity = THREE.MathUtils.smoothstep(-worldZ, 1.5, 4.5);

    materials.current.forEach((material) => {
      material.opacity = opacity;
    });

    group.current.visible = opacity > 0.01;
  });

  /** 记下这只鹤的材质（每一帧调透明度用）；卸载时 React 会传 null 进来，那时不动 */
  const keep = (index) => (material) => {
    if (material) {
      materials.current[index] = material;
    }
  };

  return (
    <group ref={group}>
      <mesh geometry={body} position={[0, 0.045, 0.04]}>
        <meshStandardMaterial
          ref={keep(0)}
          map={getCraneBodyTexture()}
          roughness={0.72}
          side={THREE.DoubleSide}
          transparent
          alphaTest={0.01}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={left} geometry={wing} position={[0.04, 0.03, 0.02]}>
        <meshStandardMaterial
          ref={keep(1)}
          map={getCraneWingTexture()}
          vertexColors
          roughness={0.7}
          side={THREE.DoubleSide}
          transparent
          alphaTest={0.01}
          depthWrite={false}
        />
      </mesh>
      <group scale={[-1, 1, 1]}>
        <mesh ref={right} geometry={wing} position={[0.04, 0.03, 0.02]}>
          <meshStandardMaterial
            ref={keep(2)}
            map={getCraneWingTexture()}
            vertexColors
            roughness={0.7}
            side={THREE.DoubleSide}
            transparent
            alphaTest={0.01}
            depthWrite={false}
          />
        </mesh>
      </group>
    </group>
  );
};

/** 两只绕着台子飞的仙鹤（身子、翅膀的几何体做一次共用），整只放大 CRANE_SCALE 倍好看清 */
export const Cranes = ({ preview = false }) => {
  const body = useMemo(craneBodyGeometry, []);
  const wing = useMemo(wingGeometry, []);

  // 两只鹤共用几何体，在父组件卸载时统一释放，避免每次重进场景都留下一份显存。
  useEffect(() => () => {
    body.dispose();
    wing.dispose();
  }, [body, wing]);

  return (
    <group scale={CRANE_SCALE}>
      {preview ? (
        <Crane
          {...CRANES[0]}
          body={body}
          wing={wing}
          previewPosition={[-3.5, 0.8, -5.5]}
          previewRotation={[0, Math.PI, 0]}
        />
      ) : (
        CRANES.map((crane) => (
          <Crane key={crane.phase} {...crane} body={body} wing={wing} />
        ))
      )}
    </group>
  );
};
