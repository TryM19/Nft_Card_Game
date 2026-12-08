/**
 * 「灵契仙山」的台子：参照天坛圜丘，做成浮在云上的三层汉白玉圆台。
 * 11-10（用户：建模太简陋，再细致一些）第一次细化：三层台阶、最上一层的栏杆、台子下面的山石。
 * 11-10（用户：还要再细）第二次细化：
 *   - 三层台子都装栏杆（望柱 + 扶手 + 底栏 + 宝瓶栏杆），每层在我这边、左右两边留口子
 *   - 每层台子的立面上贴一圈云纹浮雕带（textures.js 的 getCloudBandTextures）
 *   - 台阶拐角、立面下沿压暗一点（顶点颜色），台子看起来有厚度、不是一片白
 *   - 左右两边各一道大台阶：每层之间两三级，两边带矮护墙，从最上一层一直下到最下面
 *   - 每根望柱下面的立面上伸出一个螭首（龙头吐水口）
 * 青石板台面、金线、我方 / 对方弧线照旧；台面、台阶、栏杆都接影子（投 / 受）。
 * 11-13（用户：每一个场景里面的物件贴图都要精细优化）：台面换成即梦画的贴图（painted.js 的 getPaintedSlab），
 *   金线已经画在贴图里，不再另外放一圈金属环；我方 / 对方的弧线挪到贴着那道金线的里沿。
 * 11-14（同一句话，第 2 样）：三层圆台也换成即梦画的贴图——立面贴汉白玉如意祥云浮雕带（getPaintedWall），
 *   台阶面、圆角、压边和左右大台阶贴汉白玉铺地（getPaintedPaving）。形状没动，只是给每一段重新配了贴图坐标；
 *   原来另外贴在立面外面的那圈云纹带（CloudFrieze）不放了。
 * 11-14（第 3 样）：栏杆、螭首也用那张即梦汉白玉——每个零件从铺地图没有石板缝的那一片里各取一小块（painted.js 的
 *   marbled），再按高度刷明暗（望柱、宝瓶下面暗上面亮，底栏、螭首整体暗一点），不再是一片死白。形状没动。
 * 11-14（第 4 样）：台子下面的山石贴上即梦画的山岩岩壁（getPaintedCrag，绕一圈 6 张、镜像着接），不再是一块
 *   低多边形的深色石头：颜色交给贴图，顶点颜色只留上亮下暗，还接上面台子投下来的影子。形状没动（cragGeometry）。
 *   这块山石在对战镜头里看不到（被三层圆台挡住），要看得用 client/dev/scene-closeup.html。
 */
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';

import { mergeParts, part, placed, seeded } from '../common';
import {
  getPaintedCrag,
  getPaintedPaving,
  getPaintedSlab,
  getPaintedWall,
  marbled,
  PAVING_ASPECT,
  SLAB_GOLD,
  WALL_ASPECT,
} from './painted';

export const SLAB_RADIUS = 6.45; // 青石板台面的半径（外面是汉白玉压边）

// 三层台子的剖面（半径, 高度），从最下面里侧开始，沿外沿往上走到台面边上：
// 每一层是「立面 → 圆角 → 往里的台阶面」，最后接上台面（半径 SLAB_RADIUS、高度 0）。
// 第三个数是这个点的明暗（1 = 不压暗）：台阶面和上一层立面相交的拐角、立面下沿暗一点
const PROFILE = [
  [7.55, -2.0, 0.55], [8.22, -1.9, 0.62], [8.36, -1.78, 0.78], [8.36, -1.32, 1], [8.3, -1.24, 1],
  [7.64, -1.22, 0.78], [7.58, -1.18, 0.66], [7.58, -0.72, 1], [7.52, -0.64, 1],
  [6.86, -0.62, 0.78], [6.8, -0.58, 0.66], [6.8, -0.12, 1], [6.74, -0.03, 1], [SLAB_RADIUS, 0, 0.92],
];

const AROUND = 160; // 三层台子转一圈分多少段

// 剖面上贴立面浮雕带的三段（从第几个点到第几个点，都是直上直下的立面）
const WALLS = [[2, 3], [6, 7], [10, 11]];

// 剖面上贴铺地的几段（从第几个点到第几个点）：一排石板从起点（下一层立面的上沿）包过圆角、铺过台阶面，
// 石板缝落在终点（上一层立面的脚下；最上面那段是台面边上）。第一段是最下面朝下的那一截，画面里看不到
const PAVED = [[0, 2], [3, 6], [7, 10], [11, 13]];

// 一排石板的进深：从立面上沿包过圆角（0.1）、铺过台阶面（0.66）、到上一层立面脚下的小斜面（0.07），一共这么长
const PAVING_RUN = 0.832;

// 一张铺地图贴在台子上有多大（横着两块石板、竖着一排）
const PAVING_TILE = { width: PAVING_RUN * PAVING_ASPECT, height: PAVING_RUN };

// 山石贴岩壁图：绕一圈铺几张（镜像平铺要偶数张）；一张图竖着盖住山石从顶上往下多高的一截（占山石总高的几成），
// 再往下镜像着接（那一截大多埋在云海下面）；整圈图再转过去四分之一张，镜像的对称线就不会正对着镜头
const CRAG_AROUND = 6;
const CRAG_DOWN = 0.5;
const CRAG_TURN = 0.25;

// 山石从上到下的明暗（顶点颜色）：顶上一圈不压暗，最下面的尖最暗
const CRAG_SHADE = { top: 1, bottom: 0.45 };

// 每一层的栏杆：在哪个半径、站在多高的台面上、一圈多少根望柱、望柱多高；立面：半径、上下沿高度；
// 螭首（龙头吐水口）：从这一层压边下面伸出来的位置（半径、高度），每根望柱下面一个
const TIERS = [
  {
    rail: 6.63,
    y: 0,
    posts: 36,
    postHeight: 0.62,
    wall: { radius: 6.8, bottom: -0.58, top: -0.12 },
    spout: { radius: 6.8, y: -0.1 },
  },
  {
    rail: 7.36,
    y: -0.62,
    posts: 40,
    postHeight: 0.55,
    wall: { radius: 7.58, bottom: -1.18, top: -0.72 },
    spout: { radius: 7.58, y: -0.7 },
  },
  {
    rail: 8.14,
    y: -1.22,
    posts: 44,
    postHeight: 0.55,
    wall: { radius: 8.36, bottom: -1.78, top: -1.32 },
    spout: { radius: 8.36, y: -1.3 },
  },
];

// 栏杆不连的地方（角度从 +x 往 +z 量）：我这边那段（在画面里会压住我的手牌），左右两边的大台阶
const DEG = Math.PI / 180;

const OPENINGS = [
  { from: 30 * DEG, to: 150 * DEG },
  { from: 172 * DEG, to: 188 * DEG },
  { from: 352 * DEG, to: 360 * DEG },
  { from: 0, to: 8 * DEG },
];

// 大台阶：每一段的 [从哪个半径开始, 每级多深, 一共几级, 第一级顶面多高, 每级降多少, 最下面垫到多高]
const FLIGHTS = [
  { start: 6.8, run: 0.18, steps: 2, top: -0.21, rise: 0.2, floor: -0.62 },
  { start: 7.52, run: 0.18, steps: 2, top: -0.82, rise: 0.2, floor: -1.22 },
  { start: 8.3, run: 0.18, steps: 3, top: -1.42, rise: 0.2, floor: -1.95 },
];

const STAIR_WIDTH = 1.4;

/** 把攒好的顶点数据（位置、法线、贴图坐标、顶点颜色，都是一个个数排成的数组）做成一块几何体 */
const bufferOf = ({ position, normal, uv, color }) => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return geometry;
};

/**
 * 剖面上第 band 段里的一个顶点（在剖面第 row 个点上、转到第 turn 段）的贴图坐标 [横, 竖]。
 *   立面：横着按「立面的高 × 浮雕带图的宽高比」铺成偶数张（镜像平铺要偶数张），竖着从下沿 0 到上沿 1；
 *   其余：贴铺地，横着按这一段中间那一圈的周长铺成整数张，竖着按剖面上离终点还有多远算（终点正好落在石板缝上）。
 * lengths 是剖面上从第 0 个点走到每个点的长度
 */
const bandUv = (band, row, turn, lengths) => {
  const wall = WALLS.find(([from]) => from === band);

  if (wall) {
    const [from, to] = wall;
    const height = PROFILE[to][1] - PROFILE[from][1];
    const around = Math.PI * 2 * PROFILE[from][0];
    const tiles = Math.round(around / (height * WALL_ASPECT) / 2) * 2;
    return [(turn / AROUND) * tiles, row === from ? 0 : 1];
  }

  const [from, to] = PAVED.find(([start, end]) => band >= start && band < end);
  const around = Math.PI * (PROFILE[from][0] + PROFILE[to][0]);
  const tiles = Math.round(around / PAVING_TILE.width);
  return [(turn / AROUND) * tiles, 1 - (lengths[to] - lengths[row]) / PAVING_TILE.height];
};

/**
 * 三层台子的几何体，分成两块：walls（三段立面，贴浮雕带）和 stone（台阶面、圆角、压边，贴铺地）。
 * 形状和原来一样——还是按剖面绕 y 轴转一圈（LatheGeometry），位置和法线原样拿来用；
 * 只是把三角形一个个拆开，按它在剖面的哪一段分到两块里、重新配贴图坐标，再按剖面上每个点的明暗刷顶点颜色
 */
const terraceGeometries = () => {
  const points = PROFILE.map(([radius, height]) => new THREE.Vector2(radius, height));
  const lathe = new THREE.LatheGeometry(points, AROUND).toNonIndexed();
  const { position, normal, uv } = lathe.attributes;
  const last = PROFILE.length - 1;

  // 剖面上从第 0 个点走到每个点有多长（铺地按这个长度铺，石板不会被拉长）
  const lengths = [0];

  for (let j = 1; j <= last; j += 1) {
    lengths.push(lengths[j - 1] + points[j].distanceTo(points[j - 1]));
  }

  const walls = { position: [], normal: [], uv: [], color: [] };
  const stone = { position: [], normal: [], uv: [], color: [] };

  for (let start = 0; start < position.count; start += 3) {
    // LatheGeometry 自带的贴图坐标 =（转到第几段 / 总段数，剖面上第几个点 / 最后一个点的下标），从它反推出这两个数
    const corners = [0, 1, 2].map((k) => ({
      index: start + k,
      turn: Math.round(uv.getX(start + k) * AROUND),
      row: Math.round(uv.getY(start + k) * last),
    }));

    const band = Math.min(...corners.map((corner) => corner.row));
    const target = WALLS.some(([from]) => from === band) ? walls : stone;

    corners.forEach(({ index, turn, row }) => {
      const shade = PROFILE[row][2];
      target.position.push(position.getX(index), position.getY(index), position.getZ(index));
      target.normal.push(normal.getX(index), normal.getY(index), normal.getZ(index));
      target.uv.push(...bandUv(band, row, turn, lengths));
      target.color.push(shade, shade, shade);
    });
  }

  lathe.dispose();
  return { walls: bufferOf(walls), stone: bufferOf(stone) };
};

/**
 * 一块贴铺地的长方体（大台阶的踏步、护墙用）：BoxGeometry 每个面的贴图坐标本来都是 0 ~ 1（整张图挤在一个面上），
 * 这里按每个面的真实大小换算成「几张铺地图」，石板在哪个面上都和台阶面上的一样大
 */
const pavedBox = (width, height, depth) => {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  const uv = geometry.attributes.uv;

  // BoxGeometry 的 24 个顶点按面排、每面 4 个：+x、-x（横向是进深、竖向是高），+y、-y（横向是宽、竖向是进深），+z、-z（横向是宽、竖向是高）
  const spans = [[depth, height], [depth, height], [width, depth], [width, depth], [width, height], [width, height]];

  for (let i = 0; i < uv.count; i += 1) {
    const [across, up] = spans[Math.floor(i / 4)];
    uv.setXY(i, (uv.getX(i) * across) / PAVING_TILE.width, (uv.getY(i) * up) / PAVING_TILE.height);
  }

  return geometry;
};

/** 宝瓶栏杆的剖面：底座 → 收腰 → 鼓肚 → 收颈 → 顶托，height 是整根多高 */
const balusterGeometry = (height) => {
  const k = height / 0.36;

  const profile = [
    [0.001, 0], [0.045, 0], [0.045, 0.03], [0.028, 0.05], [0.05, 0.12], [0.056, 0.18],
    [0.04, 0.25], [0.022, 0.3], [0.036, 0.33], [0.036, 0.36], [0.001, 0.36],
  ];

  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y * k)), 10);
};

/** 这个角度上要不要立望柱（口子里的不立） */
const hasPost = (angle) => {
  const wrapped = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return !OPENINGS.some(({ from, to }) => wrapped >= from - 0.001 && wrapped <= to + 0.001);
};

/**
 * 一个螭首（龙头吐水口）：从立面上沿往外伸的一个方头 + 一个往外尖的吻，朝着 angle 方向（从圆心往外）。
 * rand：随机数函数（每个零件取哪一小块汉白玉）
 */
const addSpout = (parts, angle, { radius, y }, rand) => {
  const x = Math.cos(angle);
  const z = Math.sin(angle);

  parts.push(part(marbled(new THREE.BoxGeometry(0.17, 0.09, 0.11), rand, { bottom: 0.74, top: 0.9 }), {
    matrix: placed([x * (radius + 0.07), y, z * (radius + 0.07)], [0, -angle, 0]),
  }));

  parts.push(part(marbled(new THREE.ConeGeometry(0.04, 0.12, 8), rand, { bottom: 0.8, top: 0.8 }), {
    matrix: placed([x * (radius + 0.2), y - 0.005, z * (radius + 0.2)], [0, -angle, -Math.PI / 2]),
  }));
};

/**
 * 一层的汉白玉栏杆：每根望柱是方柱 + 一道箍 + 圆顶，望柱下面的立面上伸出一个螭首；
 * 相邻两根之间沿弦摆扶手（圆杆）、底栏（扁方条）和三根宝瓶栏杆。
 * 口子里不立柱、不连栏；零件都推进 parts 里，外面合成一块。
 * 每个零件都过一遍 marbled：取一小块汉白玉当纹理、按高度刷明暗（望柱和宝瓶下暗上亮，箍、底栏整体暗一点）。rand：随机数函数
 */
const addRailing = (parts, { rail, y, posts, postHeight, spout }, rand) => {
  const step = (Math.PI * 2) / posts;

  for (let k = 0; k < posts; k += 1) {
    const angle = k * step;

    if (!hasPost(angle)) {
      continue;
    }

    addSpout(parts, angle, spout, rand);
    const x = Math.cos(angle) * rail;
    const z = Math.sin(angle) * rail;

    // 望柱：方柱身、箍、圆顶
    parts.push(part(marbled(new THREE.BoxGeometry(0.11, postHeight, 0.11), rand, { bottom: 0.7, top: 1 }), {
      matrix: placed([x, y + postHeight / 2, z], [0, -angle, 0]),
    }));

    parts.push(part(marbled(new THREE.CylinderGeometry(0.078, 0.078, 0.045, 12), rand, { bottom: 0.8, top: 0.88 }), {
      matrix: placed([x, y + postHeight + 0.02, z]),
    }));

    parts.push(part(marbled(new THREE.SphereGeometry(0.075, 12, 8), rand, { bottom: 0.84, top: 1 }), {
      matrix: placed([x, y + postHeight + 0.09, z], [0, 0, 0], [1, 1.35, 1]),
    }));

    // 下一根望柱不立（进了口子）的话，这一段就不连
    const next = angle + step;

    if (!hasPost(next)) {
      continue;
    }

    const nx = Math.cos(next) * rail;
    const nz = Math.sin(next) * rail;
    const chord = Math.hypot(nx - x, nz - z) - 0.11;
    const middleX = (x + nx) / 2;
    const middleZ = (z + nz) / 2;
    const along = -(angle + step / 2) + Math.PI / 2; // 让零件的长边顺着弦
    const handrail = y + postHeight * 0.8;

    parts.push(part(marbled(new THREE.CylinderGeometry(0.03, 0.03, chord, 8), rand, { bottom: 0.95, top: 0.95 }), {
      matrix: placed([middleX, handrail, middleZ], [0, along, Math.PI / 2]),
    }));

    parts.push(part(marbled(new THREE.BoxGeometry(chord, 0.06, 0.07), rand, { bottom: 0.76, top: 0.86 }), {
      matrix: placed([middleX, y + 0.08, middleZ], [0, along, 0]),
    }));

    [0.25, 0.5, 0.75].forEach((t) => {
      parts.push(part(marbled(balusterGeometry(handrail - y - 0.14), rand, { bottom: 0.72, top: 0.96 }), {
        matrix: placed([x + (nx - x) * t, y + 0.11, z + (nz - z) * t]),
      }));
    });
  }
};

/**
 * 左右两道大台阶（合成一块）：每一段几级台阶（实心的方块，从顶面一直垫到下一层台面），
 * 两边各一道顺着台阶斜下去的矮护墙；side = 1 是右边（+x），-1 是左边（-x）
 */
const stairsGeometry = () => {
  const parts = [];

  [1, -1].forEach((side) => {
    FLIGHTS.forEach(({ start, run, steps, top, rise, floor }) => {
      for (let k = 0; k < steps; k += 1) {
        const stepTop = top - k * rise;
        const height = stepTop - floor;
        const radius = start + run * (k + 0.5);

        parts.push(part(pavedBox(run + 0.01, height, STAIR_WIDTH), {
          matrix: placed([side * radius, floor + height / 2, 0]),
        }));
      }

      // 这一段两边的矮护墙：从这一段上沿斜着下到下沿
      const length = run * steps;
      const drop = rise * steps;
      const slope = Math.atan2(drop, length);
      const middleRadius = start + length / 2;
      const middleY = top + 0.2 - drop / 2;

      [-1, 1].forEach((edge) => {
        parts.push(part(pavedBox(Math.hypot(length, drop) + 0.12, 0.26, 0.12), {
          matrix: placed([side * middleRadius, middleY, edge * (STAIR_WIDTH / 2 + 0.06)], [0, 0, -side * slope]),
        }));
      });
    });
  });

  return mergeParts(parts);
};

/** 三层的栏杆合成一块（随机数带种子：每个零件取的那一小块汉白玉每次打开都一样） */
const railingsGeometry = () => {
  const parts = [];
  const rand = seeded(20261114);
  TIERS.forEach((tier) => addRailing(parts, tier, rand));
  return mergeParts(parts);
};

/**
 * 一块倒着的尖石头（浮空的山石）：圆锥倒过来，侧面按角度和高度加起伏，顶上一圈不动（好和上面接上）；
 * 顶点颜色从上往下由浅变深，靠上的地方零星带点青苔绿
 */
export const rockGeometry = (radius, height, seed) => {
  const geometry = new THREE.ConeGeometry(radius, height, 40, 10);
  geometry.rotateX(Math.PI);

  const rand = seeded(seed);
  const position = geometry.attributes.position;
  const point = new THREE.Vector3();
  const top = new THREE.Color('#7C817A');
  const bottom = new THREE.Color('#3A3F3B');
  const moss = new THREE.Color('#5B7552');
  const colors = [];

  for (let i = 0; i < position.count; i += 1) {
    point.fromBufferAttribute(position, i);
    const up = (point.y + height / 2) / height; // 0 = 最下面的尖，1 = 顶上一圈
    const angle = Math.atan2(point.z, point.x);

    // 侧面起伏：几个整数倍角度的正弦叠在一起（整数倍保证转一圈接得上）
    if (up < 0.97) {
      const wave = Math.sin(angle * 5 + seed) * 0.5
        + Math.sin(angle * 11 + up * 7) * 0.3
        + Math.sin(angle * 23 - up * 13) * 0.2;

      const scale = 1 + wave * 0.14;
      point.x *= scale;
      point.z *= scale;
      point.y += Math.sin(angle * 7 + up * 9) * height * 0.03;
      position.setXYZ(i, point.x, point.y, point.z);
    }

    const shade = bottom.clone().lerp(top, Math.pow(up, 0.8));

    if (up > 0.75 && rand() < 0.35) {
      shade.lerp(moss, 0.55);
    }

    colors.push(shade.r, shade.g, shade.b);
  }

  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
};

/**
 * 台子下面那块山石的几何体（11-14 贴岩壁图）：形状就是 rockGeometry 那块倒着的尖石头，只换两样——
 *   - 贴图坐标：横着绕一圈铺 CRAG_AROUND 张岩壁图（整圈再转过去 CRAG_TURN 张）；竖着一张图盖住顶上 CRAG_DOWN
 *     那么高的一截，再往下镜像着接。
 *   - 顶点颜色：颜色交给贴图，这里只留上亮下暗（CRAG_SHADE），不再是灰绿的石头色。
 * 圆锥自带的贴图坐标：横向 0 ~ 1 是绕一圈；竖向 1 是锥尖（倒过来以后在最下面）、0 是顶上那一圈。
 * 顶盖（埋在台子里看不到）的顶点也一起算了，不用管它
 */
const cragGeometry = () => {
  const geometry = rockGeometry(7.7, 5.2, 7);
  const { uv, color } = geometry.attributes;

  for (let i = 0; i < uv.count; i += 1) {
    const around = uv.getX(i);
    const up = 1 - uv.getY(i); // 0 = 最下面的尖，1 = 顶上一圈
    const shade = CRAG_SHADE.bottom + (CRAG_SHADE.top - CRAG_SHADE.bottom) * up ** 0.8;

    uv.setXY(i, around * CRAG_AROUND + CRAG_TURN, 1 - (1 - up) / CRAG_DOWN);
    color.setXYZ(i, shade, shade, shade);
  }

  return geometry;
};

/**
 * 整个台子：手绘的台面（金线画在贴图里）、我方 / 对方的弧线、三层汉白玉圆台（立面贴祥云浮雕带、台阶面贴铺地，
 * 带明暗）、三层栏杆、左右大台阶、台子下面的山石。scene：场景（弧线的颜色）
 */
const Terrace = ({ scene }) => {
  const { map } = getPaintedSlab();
  const wall = getPaintedWall().map;
  const paving = getPaintedPaving().map;
  const crag = getPaintedCrag().map;
  const tiers = useMemo(terraceGeometries, []);
  const railings = useMemo(railingsGeometry, []);
  const stairs = useMemo(stairsGeometry, []);
  const rock = useMemo(cragGeometry, []);
  const markRadius = SLAB_RADIUS * SLAB_GOLD.inner - 0.07;

  // 五块几何体都是通过 mesh 属性传入的外部资源，离开场景时显式回收，不释放共用贴图缓存。
  useEffect(() => () => {
    tiers.stone.dispose();
    tiers.walls.dispose();
    railings.dispose();
    stairs.dispose();
    rock.dispose();
  }, [tiers, railings, stairs, rock]);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} receiveShadow>
        <circleGeometry args={[SLAB_RADIUS, 160]} />
        <meshStandardMaterial map={map} bumpMap={map} bumpScale={0.8} roughness={0.86} metalness={0.02} />
      </mesh>

      {/* 圆在 xy 平面里画好再放平，角度 π ~ 2π 那半边落在我这边（+z） */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <ringGeometry args={[markRadius - 0.035, markRadius + 0.035, 96, 1, Math.PI, Math.PI]} />
        <meshBasicMaterial color={scene.colors.me} transparent opacity={0.85} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <ringGeometry args={[markRadius - 0.035, markRadius + 0.035, 96, 1, 0, Math.PI]} />
        <meshBasicMaterial color={scene.colors.them} transparent opacity={0.85} />
      </mesh>

      <mesh geometry={tiers.stone} castShadow receiveShadow>
        <meshStandardMaterial
          map={paving}
          bumpMap={paving}
          bumpScale={0.6}
          vertexColors
          roughness={0.6}
          metalness={0}
        />
      </mesh>

      {/* 立面大多背着太阳，照原样贴会发灰：让浮雕带自己再亮两成（emissive），暗处的云纹才看得清 */}
      <mesh geometry={tiers.walls} castShadow receiveShadow>
        <meshStandardMaterial
          map={wall}
          bumpMap={wall}
          bumpScale={1.2}
          emissive="#FFFFFF"
          emissiveMap={wall}
          emissiveIntensity={0.2}
          vertexColors
          roughness={0.55}
          metalness={0}
        />
      </mesh>

      <mesh geometry={railings} castShadow receiveShadow>
        <meshStandardMaterial map={paving} vertexColors roughness={0.5} metalness={0} />
      </mesh>

      <mesh geometry={stairs} castShadow receiveShadow>
        <meshStandardMaterial map={paving} bumpMap={paving} bumpScale={0.6} roughness={0.6} metalness={0} />
      </mesh>

      {/* 山石整个罩在台子的影子里，照原样贴会发黑：让岩壁自己再亮三成（emissive），岩块和青苔才看得清 */}
      <mesh geometry={rock} position={[0, -2.0 - 2.6, 0]} receiveShadow>
        <meshStandardMaterial
          map={crag}
          bumpMap={crag}
          bumpScale={2.4}
          emissive="#FFFFFF"
          emissiveMap={crag}
          emissiveIntensity={0.3}
          vertexColors
          roughness={1}
        />
      </mesh>
    </group>
  );
};

export default Terrace;
