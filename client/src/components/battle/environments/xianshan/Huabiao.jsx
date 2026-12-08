/**
 * 「灵契仙山」远处那半圈台沿上的五根元素华表（11-10，用户：建模太简陋，再细致一些）：
 * 从左到右按相生的顺序 水 木 火 土 金，火在正对面。每根华表：
 *   - 须弥座：两层八角石墩 + 一圈莲花瓣
 *   - 八角柱身，外面盘着两道往上绕的云带（螺旋的圆管）
 *   - 柱身上部横插一块云板（中间长条 + 两头卷云）
 *   - 柱顶的承露盘、莲花托，托着五行色的玉珠；玉珠外面一道慢慢转的金环
 * 汉白玉的部分合成一块几何体（一根华表一次画完），玉珠、金环另外画。
 * 11-14（用户：每一个场景里面的物件贴图都要精细优化，第 5 样）：
 *   - 汉白玉的部分换成即梦画的汉白玉：每个零件取一小块石纹、按高度刷明暗（painted.js 的 marbled），不再一片死白；
 *   - 五行玉珠贴上即梦画的玉纹（getPaintedJade），颜色还是各自的五行色，看得出云雾纹和筋脉。
 *   形状、位置都没动。
 * 11-14 晚（用户：五个华表表面的五行卡牌删掉）：柱身朝镜头那面原来嵌着一块墨底金边、写五行字的小石碑，不放了；
 *   哪根是哪一行，看顶上玉珠的颜色。
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import { mergeParts, part, placed, seeded } from '../common';
import { getPaintedJade, getPaintedPaving, marbled } from './painted';

// 从左到右的五根华表（角度从 -z 方向量起，左负右正）和它们离圆心的距离
const PILLARS = [
  { element: '水', angle: -72 },
  { element: '木', angle: -36 },
  { element: '火', angle: 0 },
  { element: '土', angle: 36 },
  { element: '金', angle: 72 },
];

const PILLAR_RING = 6.05;
const SHAFT = { bottom: 0.3, height: 1.3, radius: 0.17 }; // 柱身从多高开始、多高、多粗
const TOP = SHAFT.bottom + SHAFT.height; // 柱身顶上的高度

// 各个汉白玉零件的明暗（交给 painted.js 的 marbled）：bottom 是零件最下面多暗、top 是最上面多亮（1 = 不压暗）；
// size 是从那片汉白玉里取多大一块石纹（柱身长，取大一点石纹才看得出来）
const STONE = {
  plinth: { bottom: 0.7, top: 0.88 },
  waist: { bottom: 0.76, top: 0.94 },
  petal: { bottom: 0.8, top: 1 },
  shaft: { size: 0.9, bottom: 0.72, top: 1 },
  coil: { bottom: 0.82, top: 1 },
  board: { bottom: 0.84, top: 0.98 },
  curl: { bottom: 0.9, top: 0.9 },
  curlCore: { bottom: 1, top: 1 },
  dish: { bottom: 0.78, top: 0.96 },
  rim: { bottom: 0.96, top: 0.96 },
  stand: { bottom: 0.8, top: 0.98 },
};

// 相邻两颗玉珠绕自己的轴多转多少（弧度）：五颗用的是同一张玉纹，转开了朝镜头的那一面才各不相同
const ORB_TURN = 1.3;

/** 一道绕着柱身往上盘的云带：螺旋线做成的细圆管，turns 是绕几圈、phase 是从哪个角度开始 */
const coilGeometry = (turns, phase, radius, tube) => {
  const points = [];
  const steps = 80;

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = phase + t * turns * Math.PI * 2;

    points.push(
      new THREE.Vector3(
        Math.cos(angle) * radius,
        SHAFT.bottom + 0.08 + t * (SHAFT.height - 0.32),
        Math.sin(angle) * radius,
      ),
    );
  }

  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 160, tube, 6, false);
};

/**
 * 一根华表的汉白玉部分（合成一块）：须弥座、莲花瓣、八角柱身、两道云带、云板、承露盘、莲花托。
 * 11-14：每个零件先过一遍 marbled（取一小块即梦汉白玉当石纹、按 STONE 里的数刷明暗），再摆到位；
 * 零件的大小和位置一个数都没动。随机数带种子，每次打开取的石纹都一样
 */
const huabiaoGeometry = () => {
  const parts = [];
  const rand = seeded(20261115);

  /** 加一个汉白玉零件：先做成汉白玉（取石纹、按 shade 刷明暗），再按 matrix 摆到位（不给就不挪） */
  const add = (geometry, shade, matrix) => {
    parts.push(part(marbled(geometry, rand, shade), { matrix }));
  };

  // 须弥座：下大上小两层八角墩
  add(new THREE.CylinderGeometry(0.4, 0.46, 0.14, 8), STONE.plinth, placed([0, 0.07, 0]));
  add(new THREE.CylinderGeometry(0.31, 0.36, 0.12, 8), STONE.waist, placed([0, 0.2, 0]));

  // 一圈莲花瓣：压扁的小球，朝外斜着
  for (let k = 0; k < 12; k += 1) {
    const angle = (k / 12) * Math.PI * 2;
    const spot = [Math.cos(angle) * 0.27, 0.29, Math.sin(angle) * 0.27];

    add(new THREE.SphereGeometry(0.07, 8, 6), STONE.petal, placed(spot, [0, -angle, 0.5], [1.2, 0.55, 0.8]));
  }

  // 八角柱身
  add(
    new THREE.CylinderGeometry(SHAFT.radius * 0.92, SHAFT.radius, SHAFT.height, 8),
    STONE.shaft,
    placed([0, SHAFT.bottom + SHAFT.height / 2, 0]),
  );

  // 两道盘着往上的云带
  add(coilGeometry(2.4, 0, SHAFT.radius + 0.03, 0.034), STONE.coil);
  add(coilGeometry(2.4, Math.PI, SHAFT.radius + 0.025, 0.022), STONE.coil);

  // 云板：中间一条扁方板 + 两头各一个卷云（扁圆柱，前面再叠一个小一点的，像卷起来的一圈）
  const boardY = TOP - 0.28;
  const flat = [Math.PI / 2, 0, 0];
  add(new THREE.BoxGeometry(0.62, 0.12, 0.06), STONE.board, placed([0, boardY, 0]));

  [-1, 1].forEach((side) => {
    add(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16), STONE.curl, placed([side * 0.36, boardY + 0.03, 0], flat));

    add(
      new THREE.CylinderGeometry(0.055, 0.055, 0.08, 14),
      STONE.curlCore,
      placed([side * 0.36, boardY + 0.04, 0.01], flat),
    );
  });

  // 承露盘（扁圆盘 + 一圈边）和莲花托
  add(new THREE.CylinderGeometry(0.29, 0.25, 0.07, 20), STONE.dish, placed([0, TOP + 0.035, 0]));
  add(new THREE.TorusGeometry(0.28, 0.022, 6, 28), STONE.rim, placed([0, TOP + 0.075, 0], flat));
  add(new THREE.CylinderGeometry(0.15, 0.08, 0.12, 12), STONE.stand, placed([0, TOP + 0.13, 0]));

  for (let k = 0; k < 8; k += 1) {
    const angle = (k / 8) * Math.PI * 2;
    const spot = [Math.cos(angle) * 0.13, TOP + 0.17, Math.sin(angle) * 0.13];

    add(new THREE.SphereGeometry(0.05, 8, 6), STONE.petal, placed(spot, [0, -angle, 0.7], [1.1, 0.5, 0.7]));
  }

  return mergeParts(parts);
};

/**
 * 一根华表：汉白玉主体、五行色的玉珠、慢慢转的金环。
 * turn：这颗玉珠绕自己的轴多转多少（弧度），五颗的玉纹才各不相同
 */
const Huabiao = ({ element, angle, turn, scene, geometry }) => {
  const ring = useRef();
  const radians = THREE.MathUtils.degToRad(angle);
  const color = scene.elements[element];
  const marble = getPaintedPaving().map;
  const jade = getPaintedJade().map;

  // 每一帧：玉珠外面的金环慢慢转
  useFrame((state, delta) => {
    ring.current.rotation.z += Math.min(delta, 0.05) * 0.5;
  });

  return (
    <group position={[Math.sin(radians) * PILLAR_RING, 0, -Math.cos(radians) * PILLAR_RING]}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial map={marble} vertexColors roughness={0.45} metalness={0} />
      </mesh>

      {/* 玉珠：球的两极放平朝左右（玉纹在两极会挤成一点，朝上就被镜头看到了），再绕这根轴转 turn */}
      <mesh position={[0, TOP + 0.36, 0]} rotation={[turn, 0, Math.PI / 2]} castShadow>
        <sphereGeometry args={[0.19, 32, 16]} />
        <meshPhysicalMaterial
          map={jade}
          color={color}
          roughness={0.18}
          clearcoat={1}
          clearcoatRoughness={0.12}
          emissive={color}
          emissiveMap={jade}
          emissiveIntensity={0.2}
        />
      </mesh>

      <mesh ref={ring} position={[0, TOP + 0.36, 0]} rotation={[1.2, 0, 0]}>
        <torusGeometry args={[0.29, 0.012, 6, 48]} />
        <meshStandardMaterial color={scene.colors.gold} metalness={0.9} roughness={0.25} />
      </mesh>
    </group>
  );
};

/** 五根元素华表（汉白玉主体的几何体做一次，五根共用） */
const ElementPillars = ({ scene }) => {
  const geometry = useMemo(huabiaoGeometry, []);

  // 五根华表共用的主体通过属性传入，由父组件在全部卸载后统一释放。
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <group>
      {PILLARS.map(({ element, angle }, index) => (
        <Huabiao
          key={element}
          element={element}
          angle={angle}
          turn={index * ORB_TURN}
          scene={scene}
          geometry={geometry}
        />
      ))}
    </group>
  );
};

export default ElementPillars;
