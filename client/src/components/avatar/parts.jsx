/**
 * 3D 小人共用的零件（前端美化第 2 步，10-29）。
 * 10-29 美化（用户：小人有点丑）：从「卡通色块 + 粗黑描边」改成有光泽的玩具质感——
 *   - 光泽材质：物理材质 + 清漆层，配合 StudioEnvironment 的环境反射，表面有柔和的高光
 *   - 竖直渐变：按高度给顶点上色，身体从下到上自然过渡
 *   - 大眼睛：彩色虹膜 + 深色瞳孔 + 两个高光点，会眨眼；石灵是发光的眼缝
 *   - 腮红、脚下的软阴影
 * 10-30 加（焰灵改成火苗、星狐加绒毛）：自发光跟着顶点颜色走、样条轮廓、把几何体弯一弯、焊接缝重算法线。
 * 小人都用这些零件拼出来，不用外部模型文件。
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// 环境光照
// ---------------------------------------------------------------------------

/**
 * 环境反射：用 three.js 自带的「房间」环境生成一张环境贴图，光泽材质才有柔和的反光。
 * intensity 是环境光的强度（太亮颜色会发白）。放进画布里就生效，卸载时恢复；不用下载任何 HDR 文件
 */
export const StudioEnvironment = ({ intensity = 0.45 }) => {
  const { gl, scene } = useThree();

  // 生成环境贴图挂到场景上，离开时释放
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl);
    const environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    const previous = { map: scene.environment, intensity: scene.environmentIntensity };
    scene.environment = environment;
    scene.environmentIntensity = intensity;

    return () => {
      scene.environment = previous.map;
      scene.environmentIntensity = previous.intensity;
      environment.dispose();
      generator.dispose();
    };
  }, [gl, scene, intensity]);

  return null;
};

// ---------------------------------------------------------------------------
// 光泽材质
// ---------------------------------------------------------------------------

/**
 * 光泽材质（物理材质）。常用参数：color、roughness（越小越亮滑）、clearcoat（清漆层）、emissive（自发光）、
 * vertexColors（用顶点渐变色）、sheen（绒毛感，星狐用）、transmission（透光，泡泡用）。
 * flashable 为 true 时受击会闪红（见 Avatar.jsx）
 */
export const GlossyMaterial = ({
  flashable = true,
  roughness = 0.38,
  clearcoat = 0.6,
  clearcoatRoughness = 0.25,
  ...props
}) => (
  <meshPhysicalMaterial
    roughness={roughness}
    clearcoat={clearcoat}
    clearcoatRoughness={clearcoatRoughness}
    userData={{ flashable }}
    {...props}
  />
);

/**
 * 让自发光跟着顶点颜色走（焰灵用）：物理材质的自发光本来只有一种颜色，这里在着色器里乘上顶点颜色，
 * 火苗就是「下面黄、上面红」地发光。配合 emissive="#ffffff"、emissiveIntensity 调亮度；
 * 受击闪红照常生效（Avatar.jsx 改的是 emissive）。用法：<GlossyMaterial vertexColors onBeforeCompile={glowWithVertexColor} />
 */
export const glowWithVertexColor = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <emissivemap_fragment>',
    '#include <emissivemap_fragment>\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\n\ttotalEmissiveRadiance *= vColor.rgb;\n#endif',
  );
};

// ---------------------------------------------------------------------------
// 几何体工具
// ---------------------------------------------------------------------------

/** 用一串 [半径, 高度] 点绕竖轴转一圈，生成一个光滑的旋转体（身体、火苗、耳朵都用它） */
export const latheGeometry = (profile, segments = 64) => (
  new THREE.LatheGeometry(profile.map(([radius, y]) => new THREE.Vector2(radius, y)), segments)
);

/** 把一串 [半径, 高度] 轮廓点用样条连成更密、更圆滑的 count 个点（火苗身体用，轮廓不会一折一折的） */
export const smoothProfile = (profile, count = 48) => (
  new THREE.SplineCurve(profile.map(([radius, y]) => new THREE.Vector2(radius, y)))
    .getPoints(count - 1)
    .map(({ x, y }) => [Math.max(x, 0), y])
);

/** 把几何体往 +x 一侧弯：越往上弯得越多（偏 amount × 高度比例²）。火舌、绒毛用它弯出弧度，弯完要用 smoothNormals 重算法线 */
export const bendGeometry = (geometry, amount) => {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const height = Math.max(max.y - min.y, 1e-6);
  const positions = geometry.attributes.position;

  for (let i = 0; i < positions.count; i += 1) {
    const k = (positions.getY(i) - min.y) / height;
    positions.setX(i, positions.getX(i) + amount * k * k);
  }

  return geometry;
};

/**
 * 变形以后重算法线（光照方向）：先把接缝、尖顶上重合的点焊成一个，再算，旋转体的接缝就不会出现一道线。
 * 会去掉贴图坐标（小人不用贴图）；返回一个新的几何体
 */
export const smoothNormals = (geometry) => {
  geometry.deleteAttribute('normal');
  geometry.deleteAttribute('uv');
  const welded = mergeVertices(geometry, 1e-4);
  welded.computeVertexNormals();
  return welded;
};

/** 给几何体按高度上渐变色：stops 是 [[0, '#底部颜色'], [0.5, '#中间'], [1, '#顶部']]（0 = 最低点，1 = 最高点） */
export const withGradient = (geometry, stops) => {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const height = Math.max(max.y - min.y, 1e-6);
  const positions = geometry.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  const parsed = stops.map(([at, hex]) => [at, new THREE.Color(hex)]);
  const color = new THREE.Color();

  for (let i = 0; i < positions.count; i += 1) {
    const t = (positions.getY(i) - min.y) / height;
    let index = 0;
    while (index < parsed.length - 2 && t > parsed[index + 1][0]) index += 1;
    const [fromAt, fromColor] = parsed[index];
    const [toAt, toColor] = parsed[index + 1];
    color.copy(fromColor).lerp(toColor, THREE.MathUtils.clamp((t - fromAt) / Math.max(toAt - fromAt, 1e-6), 0, 1));
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
};

/** 让几何体表面凹凸不平（石头用）：每个点按位置算一个固定的起伏，同一个位置总是同样的起伏，不会裂开 */
export const roughenGeometry = (geometry, amount = 0.07, seed = 1) => {
  const positions = geometry.attributes.position;
  const point = new THREE.Vector3();

  for (let i = 0; i < positions.count; i += 1) {
    point.fromBufferAttribute(positions, i);

    const n = Math.sin(point.x * 7.1 + seed)
      * Math.sin(point.y * 6.3 + seed * 1.3)
      * Math.sin(point.z * 5.7 + seed * 0.7)
      + 0.5 * Math.sin(point.x * 13.7 + point.z * 11.1 + seed * 2.1);

    point.multiplyScalar(1 + n * amount);
    positions.setXYZ(i, point.x, point.y, point.z);
  }

  geometry.computeVertexNormals();
  return geometry;
};

/** 五角星的平面形状挤出成一颗有厚度的小星星（星狐额头上那颗） */
export const starGeometry = (outer = 1, inner = 0.45, depth = 0.35) => {
  const shape = new THREE.Shape();

  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;

    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }

  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.12,
    bevelSegments: 2,
  });

  geometry.center();
  return geometry;
};

// ---------------------------------------------------------------------------
// 眼睛
// ---------------------------------------------------------------------------

/** 一只大眼睛：彩色虹膜（扁椭球）+ 深色瞳孔 + 右上大高光、左下小高光；turn 让眼睛顺着脸的弧度朝外转一点 */
const CuteEye = ({ position, size, iris, turn, eyeRef }) => (
  <group position={position} rotation={[0, turn, 0]}>
    <group ref={eyeRef}>
      <mesh scale={[0.84, 1, 0.4]}>
        <sphereGeometry args={[size, 32, 32]} />
        <meshPhysicalMaterial color={iris} roughness={0.2} clearcoat={1} clearcoatRoughness={0.1} />
      </mesh>
      <mesh position={[0, -size * 0.06, size * 0.1]} scale={[0.64, 0.8, 0.34]}>
        <sphereGeometry args={[size, 32, 32]} />
        <meshPhysicalMaterial color="#120a22" roughness={0.15} clearcoat={1} clearcoatRoughness={0.05} />
      </mesh>
      <mesh position={[size * 0.3, size * 0.36, size * 0.36]}>
        <sphereGeometry args={[size * 0.27, 16, 16]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>
      <mesh position={[-size * 0.24, -size * 0.34, size * 0.34]}>
        <sphereGeometry args={[size * 0.12, 12, 12]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>
    </group>
  </group>
);

/** 一只发光的眼缝（石灵）：横着的胶囊，自己发光 */
const GlowEye = ({ position, size, glow, turn, eyeRef }) => (
  <group position={position} rotation={[0, turn, 0]}>
    <group ref={eyeRef}>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <capsuleGeometry args={[size * 0.42, size * 1.1, 8, 16]} />
        <meshBasicMaterial color={glow} toneMapped={false} />
      </mesh>
    </group>
  </group>
);

/**
 * 一对眼睛。left / right 是两只眼的位置，size 是大小，iris 是虹膜颜色（glow 传颜色时换成发光的眼缝）。
 * openRef.current 是睁开的程度（1 = 全睁，0 = 闭上），由 Avatar.jsx 每一帧算好；这里每一帧按它把眼睛上下压扁
 */
export const Eyes = ({ left, right, size = 0.085, iris = '#7c3aed', glow, turn = 0.22, openRef }) => {
  const leftRef = useRef();
  const rightRef = useRef();
  const EyeShape = glow ? GlowEye : CuteEye;

  // 每一帧按睁眼程度压扁两只眼睛（最少留 8%，看起来像一条缝）
  useFrame(() => {
    const open = Math.max(openRef?.current ?? 1, 0.08);
    leftRef.current.scale.y = open;
    rightRef.current.scale.y = open;
  });

  return (
    <>
      <EyeShape eyeRef={leftRef} position={left} size={size} iris={iris} glow={glow} turn={-turn} />
      <EyeShape eyeRef={rightRef} position={right} size={size} iris={iris} glow={glow} turn={turn} />
    </>
  );
};

// ---------------------------------------------------------------------------
// 腮红、嘴、阴影
// ---------------------------------------------------------------------------

/** 脸颊上的一小团腮红：半透明的扁椭球 */
export const Blush = ({ position, size = 0.065, color = '#ff8fb1' }) => (
  <mesh position={position} scale={[1, 0.55, 0.25]}>
    <sphereGeometry args={[size, 16, 16]} />
    <meshBasicMaterial color={color} transparent opacity={0.6} depthWrite={false} />
  </mesh>
);

/** 一张小笑嘴：半个细圆环，开口朝上 */
export const Smile = ({ position, radius = 0.05, tilt = 0 }) => (
  <mesh position={position} rotation={[tilt, 0, Math.PI]}>
    <torusGeometry args={[radius, radius * 0.2, 10, 24, Math.PI]} />
    <meshBasicMaterial color="#2a1636" />
  </mesh>
);

let shadowTexture = null;

/** 软阴影贴图：中间黑、往外渐变透明的圆，用 canvas 画一次 */
const getShadowTexture = () => {
  if (!shadowTexture) {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;

    const context = canvas.getContext('2d');
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.7)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    shadowTexture = new THREE.CanvasTexture(canvas);
  }

  return shadowTexture;
};

/** 脚下的软阴影：平躺在地上的一块圆形贴图，shadowRef 交给 Avatar.jsx 每一帧跟着小人移动、跳起来时变小 */
export const GroundShadow = ({ shadowRef, size = 1.1 }) => {
  const texture = useMemo(getShadowTexture, []);

  return (
    <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]} scale={size}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} />
    </mesh>
  );
};

let glowTexture = null;

/** 柔光贴图：白色中心往外透明，给火苗、水晶、星星加一圈光晕用 */
const getGlowTexture = () => {
  if (!glowTexture) {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;

    const context = canvas.getContext('2d');
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.35)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    glowTexture = new THREE.CanvasTexture(canvas);
  }

  return glowTexture;
};

/** 一团光晕：始终正对镜头的发光贴片，叠加混合；color 是光的颜色，size 是大小，opacity 是亮度 */
export const Glow = ({ position, color, size = 0.6, opacity = 0.7, glowRef }) => {
  const texture = useMemo(getGlowTexture, []);

  return (
    <sprite ref={glowRef} position={position} scale={[size, size, 1]}>
      <spriteMaterial
        map={texture}
        color={color}
        transparent
        opacity={opacity}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </sprite>
  );
};
