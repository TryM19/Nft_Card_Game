/**
 * 各个对战场景共用的零件（UI 重构 3.1，2026-11-09）：
 *   - seeded：带种子的随机数（石板颜色、碎石点、云的位置每次打开都一样，不会一刷新就变）
 *   - tint：把一个颜色按比例调亮 / 调暗
 *   - SceneAtmosphere：场景的雾和灯光（天光、主光、补光、环境反射），数据来自 scenes.js
 *   - part / mergeParts / placed：把很多小零件（栏杆、华表、松树）先摆好、再合成一块几何体，一次就画完，不拖慢画面（11-10）
 */
import React, { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { StudioEnvironment } from '../../avatar/parts';
import { bindEnvironment } from './environmentBinding';

/**
 * 带种子的随机数（mulberry32）：返回一个函数，每次调用给出 0 ~ 1 之间的下一个数；
 * 同一个种子每次给出的序列都一样
 */
export const seeded = (seed) => {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/**
 * 把十六进制颜色（#RRGGBB）按比例调亮或调暗：factor > 1 变亮、< 1 变暗，返回 canvas 能用的 rgb(...) 字符串。
 * 直接按十六进制的数算（canvas 用的就是这种颜色）；不能用 THREE.Color，它会把颜色换成线性的，画出来发暗
 */
export const tint = (hex, factor) => {
  const channel = (start) => Math.min(255, Math.round(parseInt(hex.slice(start, start + 2), 16) * factor));
  return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
};

const UP = new THREE.Vector3(0, 1, 0);

/**
 * 一个变换矩阵：放到 position（[x, y, z]），绕 x、y、z 轴转 rotation（弧度），缩放 scale（数字或 [x, y, z]）
 */
export const placed = (position = [0, 0, 0], rotation = [0, 0, 0], scale = 1) => {
  const scales = Array.isArray(scale) ? scale : [scale, scale, scale];

  return new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scales),
  );
};

/**
 * 一个变换矩阵：把一根沿 y 轴放的零件（圆柱这类）摆到从 from 到 to 的那一段上（中点、朝向、长度由调用的地方算好几何体）
 */
export const alongSegment = (from, to) => {
  const start = new THREE.Vector3(...from);
  const end = new THREE.Vector3(...to);
  const direction = end.clone().sub(start).normalize();
  const middle = start.clone().add(end).multiplyScalar(0.5);

  return new THREE.Matrix4().compose(
    middle,
    new THREE.Quaternion().setFromUnitVectors(UP, direction),
    new THREE.Vector3(1, 1, 1),
  );
};

/**
 * 准备一块要合并的零件：套上变换矩阵 matrix → 转成不带索引的（各种几何体才能合在一起）→
 * 给了 color 就整块刷成这个颜色（加顶点颜色）→ keepUv 为 false 时去掉贴图坐标（只用顶点颜色的模型不需要）
 */
export const part = (geometry, { matrix, color, keepUv = true } = {}) => {
  let result = geometry.index ? geometry.toNonIndexed() : geometry.clone();

  if (matrix) {
    result.applyMatrix4(matrix);
  }

  if (color) {
    const tone = new THREE.Color(color);
    const count = result.attributes.position.count;
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i += 1) {
      colors[i * 3] = tone.r;
      colors[i * 3 + 1] = tone.g;
      colors[i * 3 + 2] = tone.b;
    }

    result.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  if (!keepUv) {
    result.deleteAttribute('uv');
  }

  geometry.dispose();
  return result;
};

/** 把准备好的零件合成一块几何体（零件要么都有顶点颜色、要么都没有；贴图坐标也一样） */
export const mergeParts = (parts) => {
  const merged = mergeGeometries(parts, false);
  parts.forEach((piece) => piece.dispose());
  return merged;
};

const SKY_VERTEX = `
  varying vec3 vDirection;

  void main() {
    vDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// 户外天光：上面天蓝、地平线暖白、下面灰，太阳那个方向一团亮光（输出线性颜色，给环境反射用）
const SKY_FRAGMENT = `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uBottom;
  uniform vec3 uSun;
  uniform vec3 uSunDirection;
  varying vec3 vDirection;

  void main() {
    float h = vDirection.y;
    vec3 color = h > 0.0 ? mix(uHorizon, uTop, smoothstep(0.0, 0.6, h)) : mix(uHorizon, uBottom, smoothstep(0.0, -0.4, h));
    float sun = pow(max(dot(normalize(vDirection), normalize(uSunDirection)), 0.0), 48.0);
    gl_FragColor = vec4(color + uSun * sun * 3.0, 1.0);
  }
`;

/**
 * 户外的环境反射（11-10，用户：还要再细）：用天空的颜色现生成一张环境贴图挂到场景上，
 * 玉珠、铜鼎、汉白玉反射的是天和太阳（原来用的「房间」环境，反射出来像在屋里）；离开时恢复、释放
 */
const SkyEnvironment = ({ colors, sunPosition, intensity }) => {
  const { gl, scene } = useThree();

  // 生成环境贴图：一个从里面看的大球，按方向上色，交给 PMREM 处理成能反射的贴图
  useEffect(() => {
    const skyScene = new THREE.Scene();
    const geometry = new THREE.SphereGeometry(10, 48, 24);

    const material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: THREE.BackSide,
      uniforms: {
        uTop: { value: new THREE.Color(colors.top) },
        uHorizon: { value: new THREE.Color(colors.horizon) },
        uBottom: { value: new THREE.Color(colors.bottom) },
        uSun: { value: new THREE.Color(colors.sun) },
        uSunDirection: { value: new THREE.Vector3(...sunPosition).normalize() },
      },
    });

    skyScene.add(new THREE.Mesh(geometry, material));

    const generator = new THREE.PMREMGenerator(gl);
    const target = generator.fromScene(skyScene, 0.02);
    const release = bindEnvironment(scene, target.texture, intensity);

    return () => {
      release();
      target.dispose();
      generator.dispose();
      geometry.dispose();
      material.dispose();
    };
  }, [gl, scene, colors.top, colors.horizon, colors.bottom, colors.sun, sunPosition, intensity]);

  return null;
};

/**
 * 场景的雾和灯光：进场时把雾挂到 three.js 的场景上，离开时恢复；
 * 灯光是天光（上下两种颜色）+ 主光（太阳）+ 补光，再加环境反射（小人和金属的光泽）。
 * withEnvironment：默认提供基础反射；仙山全景就绪后设为 false，释放不再需要的临时天光。
 * 11-10：场景的 light.shadows 为 true 时，太阳投影子（只照台面附近 ±11 的范围，影子边缘柔一点）
 */
export const SceneAtmosphere = ({ scene, withEnvironment = true }) => {
  const { scene: three } = useThree();
  const { fog, light } = scene;

  // 挂上这个场景的雾，离开或换场景时换回原来的
  useEffect(() => {
    const previous = three.fog;
    three.fog = new THREE.Fog(fog.color, fog.near, fog.far);

    return () => {
      three.fog = previous;
    };
  }, [three, fog.color, fog.near, fog.far]);

  return (
    <>
      {/* 户外场景（有 light.skyColors）用天光做环境反射，其余用「房间」环境 */}
      {withEnvironment && (light.skyColors
        ? <SkyEnvironment colors={light.skyColors} sunPosition={light.sunPosition} intensity={light.env} />
        : <StudioEnvironment intensity={light.env} />)}
      <hemisphereLight args={[light.sky, light.ground, light.hemi]} />
      <directionalLight
        position={light.sunPosition}
        intensity={light.sunIntensity}
        color={light.sun}
        castShadow={Boolean(light.shadows)}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-11}
        shadow-camera-right={11}
        shadow-camera-top={11}
        shadow-camera-bottom={-11}
        shadow-camera-near={1}
        shadow-camera-far={40}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-radius={4}
      />
      <directionalLight position={light.fillPosition} intensity={light.fillIntensity} color={light.fill} />
    </>
  );
};
