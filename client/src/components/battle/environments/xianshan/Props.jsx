/**
 * 「灵契仙山」台子上、空中的小东西（11-10，用户：还要再细）：
 *   - Censers：左右两道大台阶口两边各一只青铜香炉（三条兽足、两只立耳、腹上一道金箍、带金筋的圆顶炉盖和宝珠钮），
 *     炉盖顶上飘起一缕缕香烟（一团团往上飘、慢慢变大变淡的淡灰色烟）
 *   - Petals：36 片桃花瓣在台子四周慢慢飘落、打着转，落到云下面再从上面重新飘；11-16 起用即梦透明贴图
 * 鼎的零件按材质合成两块（青铜一块、金饰一块，一只鼎两次画完）；花瓣用一个实例网格画（几十片一次画完）。
 * 11-15（用户：每一个场景里面的物件贴图都要精细优化，第 6 样）：
 *   - 炉身、炉盖、兽足贴上即梦画的青铜（painted.js 的 getPaintedBronze）：饕餮纹浮雕带落在金箍和口沿之间，
 *     上下是云雷纹，带青绿铜锈；原来是一色的棕铜。金箍、金边、筋、钮、足底金珠、立耳照旧是金色。
 *   - 香烟换成即梦画的一缕烟（getPaintedSmoke，当透明度用），原来是画布画的一团柔边圆；每团烟歪一点角度。
 *   形状、位置、香烟怎么飘都没动。
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import petalTextureUrl from '../../../../assets/scenes/xianshan-petal.png';
import { mergeParts, part, placed, seeded } from '../common';
import { BRONZE_ASPECT, getPaintedBronze, getPaintedSmoke } from './painted';
import { loadXianshanTexture } from './textureLoading';

// 四只香炉：左右大台阶口的两边，站在最上一层台面的边上
const CENSERS = [[6.05, 1.3], [6.05, -1.3], [-6.05, 1.3], [-6.05, -1.3]];
const GOLD = '#D2AE58';

// 青铜零件的深浅（顶点颜色，乘在青铜贴图上）：炉身原色，炉盖、兽足暗一点
const BODY_SHADE = '#FFFFFF';
const LID_SHADE = '#D4D4D4';
const LEG_SHADE = '#B0B0B0';

// 青铜图怎么贴：炉身绕一圈铺几张（镜像着接，要偶数）；饕餮纹那条带（图的正中间）的中线放在多高（金箍和口沿之间）；
// 一张图竖着有多高（按炉身最粗那一圈的周长和图的宽高比算，图案不会被拉长）
const BRONZE_AROUND = 4;
const BAND_Y = 0.37;
const TILE_HEIGHT = (Math.PI * 2 * 0.28) / BRONZE_AROUND / BRONZE_ASPECT;

const SMOKE_COLOR = '#AEB8C0'; // 香烟的颜色（烟的形状来自贴图；背后是浅色的天和云，颜色深一点才看得见）
const SMOKE_TILT = 0.4; // 每团烟最多歪多少（弧度），一团团烟的形状才不一样
const SMOKE_PUFFS = 10; // 每只香炉同时飘着几团烟
const SMOKE_FROM = 0.78; // 烟从多高冒出来（炉盖顶上）
const PETALS = 36;
let petalTexture;

const getPetalTexture = () => {
  if (!petalTexture) {
    petalTexture = loadXianshanTexture(petalTextureUrl);
    petalTexture.colorSpace = THREE.SRGBColorSpace;
    petalTexture.anisotropy = 8;
  }

  return petalTexture;
};

/** 把一块零件自带的贴图坐标（0 ~ 1）按倍数放大：横着铺 across 张、竖着铺 down 张青铜图 */
const tiled = (geometry, across, down) => {
  const uv = geometry.attributes.uv;

  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, uv.getX(i) * across, uv.getY(i) * down);
  }

  return geometry;
};

/**
 * 炉身的贴图坐标：横着绕一圈铺 BRONZE_AROUND 张；竖着按高度算，
 * 让青铜图正中那条饕餮纹带的中线落在 BAND_Y（金箍和口沿之间），图案不随剖面拉长
 */
const bodyUv = (geometry) => {
  const { position, uv } = geometry.attributes;

  for (let i = 0; i < uv.count; i += 1) {
    const v = 0.5 + (position.getY(i) - BAND_Y) / TILE_HEIGHT;
    uv.setXY(i, uv.getX(i) * BRONZE_AROUND, v);
  }

  return geometry;
};

/**
 * 一只青铜香炉（11-10 截图里没盖的鼎从上往下看像木桶，改成带盖的）：
 * 鼓肚的炉身（按剖面转一圈）、腹上一道金箍、圆顶的炉盖（底下一道金边、盖面四道金色的筋）、盖顶的宝珠钮，
 * 三条兽足（足底一颗金珠）、口沿上两只立耳。
 * 11-15：按材质分成两块返回 { bronze, gold }——青铜的零件留着贴图坐标（贴青铜图，顶点颜色只管深浅），
 * 金色的零件照旧只用顶点颜色。零件的大小、位置一个数都没动
 */
const censerGeometry = () => {
  const profile = [
    [0.001, 0.12], [0.17, 0.13], [0.25, 0.2], [0.28, 0.3], [0.26, 0.38], [0.28, 0.42], [0.28, 0.45], [0.25, 0.45],
  ];

  // 青铜的零件：炉身、炉盖（兽足在下面三条腿那里加）
  const bronze = [
    part(
      bodyUv(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 28)),
      { color: BODY_SHADE },
    ),
    part(
      tiled(new THREE.SphereGeometry(0.26, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), BRONZE_AROUND, 1),
      { matrix: placed([0, 0.45, 0], [0, 0, 0], [1, 0.72, 1]), color: LID_SHADE },
    ),
  ];

  // 金色的零件：腹上的金箍、盖沿的金边、宝珠钮和钮尖（筋、足底金珠、立耳在下面加）
  const gold = [
    part(
      new THREE.TorusGeometry(0.278, 0.018, 6, 36),
      { matrix: placed([0, 0.3, 0], [Math.PI / 2, 0, 0]), color: GOLD, keepUv: false },
    ),
    part(
      new THREE.TorusGeometry(0.262, 0.014, 6, 36),
      { matrix: placed([0, 0.455, 0], [Math.PI / 2, 0, 0]), color: GOLD, keepUv: false },
    ),
    part(new THREE.SphereGeometry(0.05, 12, 8), { matrix: placed([0, 0.69, 0]), color: GOLD, keepUv: false }),
    part(new THREE.ConeGeometry(0.03, 0.08, 10), { matrix: placed([0, 0.76, 0]), color: GOLD, keepUv: false }),
  ];

  // 盖面四道金色的筋：从盖沿往上弯到盖顶的细圆管
  for (let k = 0; k < 4; k += 1) {
    const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;

    const points = [0, 0.35, 0.7, 1].map((t) => {
      const rise = Math.sin((t * Math.PI) / 2);
      const radius = 0.262 * Math.cos((t * Math.PI) / 2) + 0.01;
      return new THREE.Vector3(Math.cos(angle) * radius, 0.45 + rise * 0.19, Math.sin(angle) * radius);
    });

    gold.push(
      part(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 12, 0.01, 5, false),
        { color: GOLD, keepUv: false },
      ),
    );
  }

  // 三条兽足：往外撇一点（青铜），足底一颗金珠
  [90, 210, 330].forEach((degrees) => {
    const angle = THREE.MathUtils.degToRad(degrees);
    const x = Math.cos(angle) * 0.18;
    const z = Math.sin(angle) * 0.18;

    bronze.push(part(tiled(new THREE.CylinderGeometry(0.036, 0.05, 0.17, 8), 1, 0.5), {
      matrix: placed([x, 0.08, z], [Math.sin(angle) * 0.18, 0, -Math.cos(angle) * 0.18]),
      color: LEG_SHADE,
    }));

    gold.push(
      part(
        new THREE.SphereGeometry(0.04, 8, 6),
        { matrix: placed([x * 1.12, 0.02, z * 1.12]), color: GOLD, keepUv: false },
      ),
    );
  });

  // 两只立耳：半个圆环立在口沿上
  [-1, 1].forEach((side) => {
    gold.push(part(new THREE.TorusGeometry(0.07, 0.02, 6, 14, Math.PI), {
      matrix: placed([side * 0.22, 0.45, 0]),
      color: GOLD,
      keepUv: false,
    }));
  });

  return { bronze: mergeParts(bronze), gold: mergeParts(gold) };
};

/**
 * 一只鼎和它飘出来的香烟：每团烟按自己的进度往上飘、左右摆、越来越大、先浓后淡，飘完从鼎口重来。
 * geometry：censerGeometry 给的 { bronze, gold } 两块
 */
const Censer = ({ position, geometry, seed }) => {
  const puffs = useRef([]);
  const bronze = getPaintedBronze().map;
  const smokeShape = getPaintedSmoke().map;

  const offsets = useMemo(() => {
    const rand = seeded(seed);
    return Array.from({ length: SMOKE_PUFFS }, (_, i) => ({ start: i / SMOKE_PUFFS, sway: rand() * Math.PI * 2 }));
  }, [seed]);

  // 每一帧：算每团烟走到哪了（0 ~ 1 循环）→ 位置、大小、透明度
  useFrame((state) => {
    const t = state.clock.elapsedTime;

    offsets.forEach((offset, i) => {
      const sprite = puffs.current[i];

      if (!sprite) {
        return;
      }

      const life = (t * 0.12 + offset.start) % 1;

      sprite.position.set(
        Math.sin(t * 0.6 + offset.sway) * 0.14 * life,
        SMOKE_FROM + life * 2.2,
        Math.cos(t * 0.5 + offset.sway) * 0.12 * life,
      );

      const size = 0.18 + life * 1.0;
      sprite.scale.set(size, size, 1);
      sprite.material.opacity = Math.sin(life * Math.PI) * 0.5;
    });
  });

  return (
    <group position={position}>
      {/* 那张青铜画得偏暗：金属感压低一点、再让它自己亮两成五（emissive），饕餮纹和铜锈才看得清 */}
      <mesh geometry={geometry.bronze} castShadow>
        <meshStandardMaterial
          map={bronze}
          bumpMap={bronze}
          bumpScale={1.5}
          emissive="#FFFFFF"
          emissiveMap={bronze}
          emissiveIntensity={0.25}
          vertexColors
          metalness={0.3}
          roughness={0.55}
        />
      </mesh>

      <mesh geometry={geometry.gold} castShadow>
        <meshStandardMaterial vertexColors metalness={0.7} roughness={0.38} />
      </mesh>

      {offsets.map((offset, i) => (
        <sprite key={offset.start} ref={(node) => { puffs.current[i] = node; }}>
          <spriteMaterial
            alphaMap={smokeShape}
            alphaMap-colorSpace={THREE.NoColorSpace}
            color={SMOKE_COLOR}
            rotation={Math.sin(offset.sway) * SMOKE_TILT}
            transparent
            depthWrite={false}
            opacity={0}
          />
        </sprite>
      ))}
    </group>
  );
};

/** 四只鼎（鼎的几何体做一次共用） */
export const Censers = () => {
  const geometry = useMemo(censerGeometry, []);

  // 四只鼎共用两块几何体，父组件统一回收，避免子 mesh 重复释放共享资源。
  useEffect(() => () => {
    geometry.bronze.dispose();
    geometry.gold.dispose();
  }, [geometry]);

  return (
    <group>
      {CENSERS.map(([x, z], i) => (
        <Censer key={`${x},${z}`} position={[x, 0, z]} geometry={geometry} seed={i + 5} />
      ))}
    </group>
  );
};

/** PNG 自带桃花瓣轮廓与透明边缘；薄片平面只提供 UV 和原有粒子大小 */
const petalGeometry = () => new THREE.PlaneGeometry(0.15, 0.15);

/**
 * 飘落的桃花瓣：每片有自己的起点、下落速度、摆动和打转；落到云下面（y < -3）或者飘出去太远，就回到上面重新落。
 * 只在台子外面一圈飘（离圆心 7 以外），不在牌和小人前面晃
 */
export const Petals = () => {
  const mesh = useRef();
  const geometry = useMemo(petalGeometry, []);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // 几何体通过实例网格的构造参数传入，需要单独释放；透明贴图继续由页面缓存复用。
  useEffect(() => () => geometry.dispose(), [geometry]);

  const petals = useMemo(() => {
    const rand = seeded(2026);

    return Array.from({ length: PETALS }, () => {
      const angle = rand() * Math.PI * 2;
      const radius = 7.5 + rand() * 7;

      return {
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        height: rand() * 7,
        speed: 0.22 + rand() * 0.18,
        sway: rand() * Math.PI * 2,
        spin: 0.8 + rand() * 1.6,
      };
    });
  }, []);

  // 每一帧：算每片花瓣的高度（循环落下）、左右摆、打转，写进实例矩阵
  useFrame((state) => {
    const t = state.clock.elapsedTime;

    petals.forEach((petal, i) => {
      const y = 4 - ((t * petal.speed + petal.height) % 7);

      dummy.position.set(
        petal.x + Math.sin(t * 0.7 + petal.sway) * 0.5,
        y,
        petal.z + Math.cos(t * 0.5 + petal.sway) * 0.4,
      );

      dummy.rotation.set(t * petal.spin, t * petal.spin * 0.7 + petal.sway, petal.sway);
      dummy.scale.setScalar(1.6);
      dummy.updateMatrix();
      mesh.current.setMatrixAt(i, dummy.matrix);
    });

    mesh.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, PETALS]} frustumCulled={false}>
      <meshStandardMaterial
        map={getPetalTexture()}
        roughness={0.6}
        side={THREE.DoubleSide}
        transparent
        alphaTest={0.02}
        depthWrite={false}
      />
    </instancedMesh>
  );
};
