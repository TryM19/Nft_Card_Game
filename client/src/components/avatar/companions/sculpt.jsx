/** 新版仙山伙伴共用的雕塑零件。模型脸朝 +Z，羽片、水鳍、火焰和狐尾由带宽度的空间曲线雕出。 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

import { GlossyMaterial, withGradient } from '../parts';

// 表面按介质区分；水灵的高光取自环境，身体绘制为不透明以免遮住自己的五官。
const FINISH = {
  fur: { roughness: 0.75, clearcoat: 0.05, sheen: 0.82, sheenRoughness: 0.64, sheenColor: '#e6d6cd' },
  fire: { roughness: 0.48, clearcoat: 0.17, emissive: '#f17620', emissiveIntensity: 0.11 },
  pearl: { roughness: 0.29, clearcoat: 0.85, iridescence: 0.24, iridescenceIOR: 1.2 },
  jade: { roughness: 0.25, clearcoat: 0.61, metalness: 0.08 },
  crystal: { roughness: 0.22, clearcoat: 0.64, metalness: 0.13, emissive: '#49cda6', emissiveIntensity: 0.22 },
  shale: { roughness: 0.9, clearcoat: 0.01 },
  gold: { roughness: 0.39, clearcoat: 0.24, metalness: 0.46 },
};

const UNIT_SPHERE = new THREE.SphereGeometry(1, 24, 18);

/** 由当前组件创建的几何要在换角色时释放。纯色体块共用一颗球，始终保留。 */
export const useGeometryLifetime = (geometry) => {
  useEffect(() => () => {
    if (geometry !== UNIT_SPHERE) geometry.dispose();
  }, [geometry]);
};

/** 一个有质感的软体体块；颜色渐变随模型表面一起转动。 */
export const Oval = ({ color, ramp, finish = 'fur', ...props }) => {
  const geometry = useMemo(() => {
    return ramp ? withGradient(UNIT_SPHERE.clone(), ramp) : UNIT_SPHERE;
  }, [ramp]);
  useGeometryLifetime(geometry);

  return (
    <mesh {...props} geometry={geometry} castShadow>
      <GlossyMaterial {...FINISH[finish]} vertexColors={Boolean(ramp)} color={color ?? '#ffffff'} />
    </mesh>
  );
};

/** 拇指打磨过的石块。半径是边角倒圆的绝对值，正中保留大切面，仍能清楚辨认石头。 */
export const Stone = ({ size, radius = 0.06, color, ...props }) => {
  const [w, h, d] = size;
  const geometry = useMemo(() => new RoundedBoxGeometry(w, h, d, 2, radius), [w, h, d, radius]);
  useGeometryLifetime(geometry);

  return (
    <mesh geometry={geometry} castShadow {...props}>
      <GlossyMaterial color={color} {...FINISH.shale} />
    </mesh>
  );
};

/** 以中心线的切向建立局部截面，每段由独立长短半径控制，顶点相接且两端收尖。 */
const sweepGeometry = (profile, ramp, facets) => {
  const curve = new THREE.CatmullRomCurve3(profile.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const rings = Math.max(16, (profile.length - 1) * 6);
  const sides = facets ?? 18;
  const vertices = [];
  const colors = [];
  const indices = [];
  const reference = new THREE.Vector3(0, 0, 1);
  const palette = ramp.map(([at, value]) => [at, new THREE.Color(value)]);
  const color = new THREE.Color();

  for (let row = 0; row <= rings; row += 1) {
    const u = row / rings;
    const point = curve.getPoint(u);
    const tangent = curve.getTangent(u).normalize();
    const across = new THREE.Vector3().crossVectors(tangent, reference);
    if (across.lengthSq() < 0.0001) across.set(1, 0, 0);
    across.normalize();
    const depth = new THREE.Vector3().crossVectors(across, tangent).normalize();
    const segment = Math.min(profile.length - 2, Math.floor(u * (profile.length - 1)));
    const k = u * (profile.length - 1) - segment;
    const width = Math.max(0.0001, THREE.MathUtils.lerp(profile[segment][3], profile[segment + 1][3], k));
    const thick = Math.max(0.0001, THREE.MathUtils.lerp(profile[segment][4], profile[segment + 1][4], k));
    const next = Math.max(1, palette.findIndex(([at]) => at >= u));
    const [low, high] = [palette[next - 1], palette[next]];
    color.copy(low[1]).lerp(high[1], (u - low[0]) / (high[0] - low[0]));

    for (let col = 0; col < sides; col += 1) {
      const a = 2 * Math.PI * col / sides;
      const p = point.clone().addScaledVector(across, Math.cos(a) * width).addScaledVector(depth, Math.sin(a) * thick);
      vertices.push(p.x, p.y, p.z);
      colors.push(color.r, color.g, color.b);
      if (row === rings) continue;
      const n = row * sides + col;
      const neighbor = row * sides + (col + 1) % sides;
      indices.push(n, n + sides, neighbor, neighbor, n + sides, neighbor + sides);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  if (facets) {
    const crystal = geometry.toNonIndexed();
    geometry.dispose();
    crystal.computeVertexNormals();
    return crystal;
  }
  return geometry;
};

/** 带有多段配色的弯曲轮廓；镜像组件使用外层 group 的 scale.x。 */
export const Plume = ({ profile, ramp, finish = 'fur', facets, ...props }) => {
  const geometry = useMemo(() => sweepGeometry(profile, ramp, facets), [profile, ramp, facets]);
  useGeometryLifetime(geometry);
  return (
    <mesh geometry={geometry} castShadow {...props}>
      <GlossyMaterial {...FINISH[finish]} vertexColors flatShading={Boolean(facets)} />
    </mesh>
  );
};

/** 脸颊、眉头和镶嵌纹的弧形笔触。 */
export const Stroke = ({ path, color, radius = 0.014, ...props }) => {
  const geometry = useMemo(() => new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(path.map((v) => new THREE.Vector3(...v))), 14, radius, 6, false,
  ), [path, radius]);
  useGeometryLifetime(geometry);

  return <mesh geometry={geometry} {...props}><meshStandardMaterial color={color} roughness={0.58} /></mesh>;
};

/** 带有厚虹膜、眼白、高光的杏仁眼；休息和受击与既有眨眼时钟同步。 */
export const GemEyes = ({ x, y, z, size, iris, light, openRef, tilt = 0.3, slope = 0.08, width = 1, height = 1 }) => {
  const eyes = useRef([]);

  useFrame(() => {
    const open = Math.max(0.07, openRef.current);
    eyes.current.forEach((eye) => { if (eye) eye.scale.y = open; });
  });

  return [-1, 1].map((side, i) => (
    <group key={side} position={[side * x, y, z]} rotation={[-0.16, side * tilt, side * slope]}>
      <group ref={(node) => { eyes.current[i] = node; }}>
        <group scale={[size * width, size * height, size]}>
          <Oval color="#2e2635" position={[0, 0.04, 0]} scale={[0.89, 1.04, 0.30]} finish="pearl" />
          <Oval color="#fff3e7" position={[0, -0.035, 0.09]} scale={[0.83, 0.96, 0.27]} finish="pearl" />
          <Oval color={iris} position={[-side * 0.045, 0, 0.16]} scale={[0.72, 0.90, 0.29]} finish="jade" />
          <Oval color="#18192c" position={[-side * 0.045, 0.12, 0.30]} scale={[0.54, 0.68, 0.23]} finish="pearl" />
          <mesh position={[-0.23, 0.44, 0.50]} scale={[0.23, 0.28, 0.08]}>
            <sphereGeometry args={[1, 12, 8]} /><meshBasicMaterial color="#fffbeb" toneMapped={false} />
          </mesh>
          <mesh position={[0.20, -0.45, 0.43]} scale={[0.16, 0.095, 0.06]}>
            <sphereGeometry args={[1, 10, 8]} /><meshBasicMaterial color={light} toneMapped={false} />
          </mesh>
        </group>
      </group>
    </group>
  ));
};

/** 小人局部关节读取根控制器的动作时间，相同角色之间保留独立相位。 */
export const motionTime = (state, motionRef) => motionRef.current.t ?? state.clock.elapsedTime;
