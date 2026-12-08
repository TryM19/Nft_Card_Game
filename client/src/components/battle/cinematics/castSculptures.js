/** 六种出牌演出的立体造型。几何按单次镜头共享，材质有深色轮廓，在仙山亮地面上也能看清。 */
import * as THREE from 'three';

import { haloTexture, lacquer } from './castMaterials.js';

const TAU = 2 * Math.PI;

/** 建一个双面材质并记住原透明度；淡出由镜头统一控制。 */
const paint = (color, strength = 1) => {
  const material = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: strength, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  material.userData.strength = strength;
  return material;
};

/** 建立镜头公用的几何与颜色，按引用去重释放。 */
export const castKit = (shot) => {
  const materials = {
    dark: lacquer(shot.ink, shot, 1), body: lacquer(shot.color, shot, 0.94), light: paint(shot.light),
    glass: lacquer(shot.color, shot, 0.76, true), mist: paint(shot.light, 0.42), white: paint('#fff4cf'),
    trail: paint(shot.color, 0.86),
  };
  const halo = haloTexture();
  materials.aura = new THREE.SpriteMaterial({ map: halo, color: shot.color, transparent: true,
    opacity: 0.47, depthWrite: false, toneMapped: false });
  materials.aura.userData.strength = 0.47;
  materials.floor = new THREE.MeshBasicMaterial({ map: halo, color: shot.color, transparent: true,
    opacity: 0.64, depthWrite: false, toneMapped: false });
  materials.floor.userData.strength = 0.64;
  const shapes = {
    bead: new THREE.SphereGeometry(1, 12, 8), shard: new THREE.OctahedronGeometry(1),
    rock: new THREE.DodecahedronGeometry(1), hoop: new THREE.TorusGeometry(1, 0.035, 5, 56),
    rim: new THREE.TorusGeometry(1, 0.075, 6, 56), rod: new THREE.CylinderGeometry(1, 1, 1, 7),
  };
  const geometries = new Set(Object.values(shapes));

  /** 将新造型放在指定父物体下，可选位置和各轴缩放。 */
  const mesh = (parent, geometry, material, position = [0, 0, 0], scale = [1, 1, 1]) => {
    geometries.add(geometry);
    const node = new THREE.Mesh(geometry, material);
    node.position.fromArray(position);
    node.scale.fromArray(scale);
    node.raycast = () => {};
    parent.add(node);
    return node;
  };

  /** 把空间控制点弯成有厚度的线，用于剑痕、流水和地脉。 */
  const stroke = (parent, points, radius, material) => {
    const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
    const geometry = new THREE.TubeGeometry(curve, Math.max(12, points.length * 3), radius, 5, false);
    return mesh(parent, geometry, material);
  };

  /** 画一个平贴地面的圈，避免与棋盘深度重合。 */
  const ring = (parent, radius, height, material, thick = false) => {
    const node = mesh(parent, thick ? shapes.rim : shapes.hoop, material, [0, height, 0]);
    node.rotation.x = Math.PI / 2;
    node.scale.setScalar(radius);
    return node;
  };

  /** 每个镜头有自己的几何和材质，卸载时全部释放。 */
  const dispose = () => {
    geometries.forEach((geometry) => geometry.dispose());
    Object.values(materials).forEach((material) => material.dispose());
    halo.dispose();
  };

  return { mesh, stroke, ring, shapes, materials, dispose };
};

/** 一片从宽根收至弯曲尖端的双面叶片。前后起伏的中脊在两个面上分别着色。 */
const bladeGeometry = (bend, width, height) => {
  const positions = [];
  const sections = 16;

  /** 叶缘和叶脊的局部坐标；正负边缘以同一片弯曲的脊线为轴。 */
  const point = (t, edge) => {
    const broad = Math.pow(Math.sin(Math.PI * t), 0.73);
    return [bend * t * t + width * broad * edge, height * t, edge === 0 ? width * broad * 0.48 : 0];
  };

  for (let i = 0; i < sections; i += 1) {
    const a = i / sections;
    const b = (i + 1) / sections;

    for (const edge of [-1, 1]) {
      for (const vertex of [point(a, 0), point(a, edge), point(b, edge), point(a, 0), point(b, edge), point(b, 0)]) {
        positions.push(...vertex);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
};

/** 火人由一圈弯焰、白热内焰和双眼组成。落地后留下先内后外的火冠。 */
const flame = ({ head, impact, kit }) => {
  const { mesh, shapes, materials: m } = kit;
  const tongue = bladeGeometry(0.23, 0.22, 1.22);
  mesh(head, shapes.bead, m.body, [0, 0.25, 0], [0.32, 0.46, 0.29]);

  for (let i = 0; i < 8; i += 1) {
    const angle = i * TAU / 8;
    const x = Math.cos(angle);
    const z = Math.sin(angle);
    const lick = mesh(head, tongue, i % 2 ? m.light : m.body, [x * 0.21, 0.09, z * 0.21]);
    lick.rotation.set(0, -angle, x * 0.21);
    const plume = mesh(impact, tongue, i % 2 ? m.body : m.light, [x * 0.53, 0, z * 0.53]);
    plume.rotation.y = -angle;
    plume.scale.setScalar(0.72 + 0.27 * (i % 3));
  }

  for (const x of [-0.11, 0.11]) mesh(head, shapes.bead, m.dark, [x, 0.34, 0.26], [0.052, 0.064, 0.038]);
};

/** 熔炼金水从旋转的炉环淌下，落处留下金液、翻飞的飞溅和一道热边。 */
const metal = ({ head, impact, kit }) => {
  const { mesh, stroke, ring, shapes, materials: m } = kit;
  mesh(head, shapes.bead, m.light, [0, 0, 0], [0.26, 0.42, 0.24]);
  ring(head, 0.39, 0.02, m.body, true).rotation.x = 0.65;
  ring(head, 0.34, 0.05, m.light).rotation.z = 0.7;
  mesh(impact, shapes.bead, m.body, [0, 0.045, 0], [0.97, 0.06, 0.70]);
  ring(impact, 0.67, 0.11, m.light);

  for (let i = 0; i < 7; i += 1) {
    const angle = i * TAU / 7;
    const x = Math.cos(angle);
    const z = Math.sin(angle);
    stroke(impact, [[0, 0.06, 0], [0.45 * x, 0.19, 0.45 * z], [0.70 * x, 0.63, 0.70 * z]], 0.036, m.light);
    mesh(impact, shapes.bead, m.body, [0.78 * x, 0.72, 0.78 * z], [0.064, 0.12, 0.064]);
  }
};

/** 枝叶剑有分面玉刃、叶形剑格和缠金剑柄，命中时两道剑气交错。 */
const leaf = ({ head, impact, kit }) => {
  const { mesh, stroke, shapes, materials: m } = kit;
  const blade = bladeGeometry(0.07, 0.19, 1.52);
  mesh(head, blade, m.body);
  stroke(head, [[0, 0, 0.04], [0.012, 0.77, 0.095], [0.07, 1.52, 0.01]], 0.018, m.light);
  mesh(head, shapes.rod, m.dark, [0, -0.16, 0], [0.065, 0.39, 0.065]);
  mesh(head, shapes.shard, m.light, [0, -0.39, 0], [0.084, 0.10, 0.084]);

  for (const sign of [-1, 1]) {
    const guard = mesh(head, blade, m.light, [sign * 0.02, -0.04, 0], [0.55, 0.36, 0.55]);
    guard.rotation.z = sign * 1.12;
    const slash = [[-0.98, 0.12, 0.2], [-0.33, 0.40, 0.08], [0.34, 0.81, 0], [0.93, 1.40, -0.14]];
    stroke(impact, slash.map(([x, y, z]) => [sign * x, y, z]), 0.031, sign > 0 ? m.body : m.light);
  }
};

/** 水珠牵出弧形水柱。水牢发动时水柱越过目标头顶合拢，普通出牌只涌起低浪。 */
const water = ({ head, impact, kit, shot }) => {
  const { mesh, stroke, ring, shapes, materials: m } = kit;
  mesh(head, shapes.bead, m.glass, [0, 0, 0], [0.39, 0.39, 0.39]);
  ring(head, 0.37, 0, m.light).rotation.z = 0.9;
  const height = shot.skill && shot.target.kind === 'avatar' ? 2.0 : 0.65;
  ring(impact, 0.83, 0.06, m.body);
  ring(impact, 0.88, 0.085, m.mist);

  for (let i = 0; i < 8; i += 1) {
    const angle = i * TAU / 8;
    const points = [];

    for (let j = 0; j <= 12; j += 1) {
      const t = j / 12;
      const radius = 0.84 * Math.cos(t * Math.PI * 0.49);
      points.push([radius * Math.cos(angle + t * 1.35), height * t, radius * Math.sin(angle + t * 1.35)]);
    }

    stroke(impact, points, i % 2 ? 0.019 : 0.053, i % 2 ? m.light : m.body);
    const [x, y, z] = points[5 + (i % 4)];
    mesh(impact, shapes.bead, m.glass, [x * 1.15, y, z * 1.15], [0.068, 0.097, 0.068]);
  }

  mesh(impact, shapes.bead, m.glass, [0, height * 0.35, 0], [0.69, height * 0.49, 0.69]);
};

/** 星火分作五颗长尾流星，命中地面出现五角星芒与四散的火种。 */
const stars = ({ head, impact, kit }) => {
  const { mesh, stroke, shapes, materials: m } = kit;
  mesh(head, shapes.shard, m.white, [0, 0, 0], [0.19, 0.36, 0.19]);

  for (let i = 0; i < 5; i += 1) {
    const a = i * TAU / 5;
    const x = Math.cos(a);
    const z = Math.sin(a);
    const meteor = mesh(head, shapes.shard, m.light, [x * 0.46, 0.12 * (i % 3), z * 0.46], [0.09, 0.25, 0.09]);
    stroke(head, [[meteor.position.x, meteor.position.y, meteor.position.z], [0.64 * x, 0.67, 0.63 * z], [x, 1.22, z]], 0.023, m.body);
    const b = a + TAU * 2 / 5;
    stroke(impact, [[x * 0.89, 0.11, z * 0.89], [Math.cos(b) * 0.89, 0.11, Math.sin(b) * 0.89]], 0.019, m.light);
    mesh(impact, shapes.shard, m.light, [0.89 * x, 0.22, 0.89 * z], [0.085, 0.32, 0.085]);
  }
};

/** 黄土在己方地面垒出岩阶和幼芽，双灵种表示种下的延迟恢复。 */
const earth = ({ head, impact, kit, shot }) => {
  const { mesh, stroke, shapes, materials: m } = kit;
  mesh(head, shapes.rock, m.body, [0, 0, 0], [0.29, 0.29, 0.29]);
  kit.ring(head, 0.35, 0, m.light).rotation.z = 0.6;
  const sprout = bladeGeometry(0.28, 0.11, 0.60);

  for (let i = 0; i < 7; i += 1) {
    const a = i * TAU / 7;
    const x = Math.cos(a);
    const z = Math.sin(a);
    const stone = mesh(impact, shapes.rock, i % 2 ? m.dark : m.body, [x * 0.62, 0.14, z * 0.62], [0.41, 0.27 + 0.11 * (i % 3), 0.33]);
    stone.rotation.y = a;
    stroke(impact, [[x * 0.12, 0.04, z * 0.12], [x * 0.71, 0.07, z * 0.65], [x * 1.43, 0.05, z * 1.14]], 0.024, m.light);
    const leafNode = mesh(impact, sprout, m.light, [x * 0.44, 0.33, z * 0.44]);
    leafNode.rotation.y = -a;
  }

  if (shot.skill) {
    for (const x of [-0.25, 0.25]) mesh(impact, shapes.bead, x < 0 ? m.body : m.light, [x, 0.86, 0], [0.12, 0.19, 0.12]);
  }
};

/** 后续卡种沿用自己的属性色和卷首插画，在棋盘上投出灵印。 */
const sigil = ({ head, impact, kit }) => {
  kit.mesh(head, kit.shapes.shard, kit.materials.light, [0, 0, 0], [0.20, 0.55, 0.20]);
  kit.ring(impact, 0.83, 0.16, kit.materials.body, true);
  kit.ring(impact, 0.63, 0.38, kit.materials.light);
};

export const CAST_FORMS = { flame, metal, leaf, water, stars, earth, sigil };
