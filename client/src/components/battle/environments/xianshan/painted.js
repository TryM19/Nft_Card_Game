/**
 * 「灵契仙山」的手绘贴图（2026-11-13 起，UI 重构：场景里每样东西的贴图换成即梦画的精细贴图）：
 *   - getPaintedSlab：台面。一张正上方俯视的圆形石台（1536 × 1536，圆正好贴着图的四边）：
 *     最外一圈汉白玉回纹边带、一道金线、往里是莲瓣和祥云浮雕，正中一大片素净的青石圆盘（五行阵画在它上面）
 *   - getPaintedWall（11-14）：三层圆台的立面。一条正面平视的汉白玉如意祥云浮雕带（2268 × 972）：
 *     上下各一道素面石边，中间一排深浮雕的大朵祥云。图的左右两边对不上，所以横着一正一反地接着铺（镜像平铺）
 *   - getPaintedPaving（11-14）：台阶面、压边、大台阶用的汉白玉铺地。正上方俯视的一排两块石板（1244 × 540）：
 *     左、右、上三条边正好裁在石板缝的中线上，下边裁在石板中间。横着照原样接着铺（接缝落在石板缝里），竖着镜像
 *   - getPaintedCrag（11-14）：台子下面那块山石的岩壁。一张正面平视的山岩（1920 × 1080）：一块块凸起的岩块、
 *     竖向的裂隙、岩缝里的青苔和藤蔓，上亮下暗。图的四边都对不上，横竖都一正一反地接着铺（镜像平铺）
 *   - getPaintedJade（11-14）：华表顶上五行玉珠的玉纹。一张白玉（1024 × 576）：青灰色的云雾纹和细筋脉；
 *     五颗玉珠各自的颜色由材质去染。贴在球上横着绕一圈铺两张、镜像着接
 *   - marbled（11-14）：把栏杆、望柱、华表这些小零件做成汉白玉（取一小块石纹 + 按高度刷明暗），见函数注释
 *   - getPaintedBronze（11-15）：铜鼎的青铜。一张商周青铜器表面（1024 × 576）：正中一条饕餮纹浮雕带，
 *     上下是细密的云雷纹，暗金铜底上斑驳的青绿铜锈。横竖都镜像平铺
 *   - getPaintedSmoke（11-15）：香烟的烟形。黑底上一缕白色的烟（512 × 512，四周压成纯黑），
 *     当透明度用（越白越不透明），颜色由材质给
 *   - getPaintedMagicCircleBase（11-16）：五行阵的承载圆面，用米青白玉底纹；五行图和点击区域仍由 magicCircle.jsx 控制
 * 图片放在 assets/scenes/，每张的来源写在那里的「来源.md」。贴图整个页面共用一份。
 * 原来用画布画的贴图还在 textures.js 里，没删（要撤回时把引用改回去就行）。
 */
import * as THREE from 'three';

import bronzeUrl from '../../../../assets/scenes/xianshan-bronze.jpg';
import cragUrl from '../../../../assets/scenes/xianshan-crag.jpg';
import jadeUrl from '../../../../assets/scenes/xianshan-jade.jpg';
import magicCircleBaseUrl from '../../../../assets/scenes/xianshan-magic-circle-base.png';
import pavingUrl from '../../../../assets/scenes/xianshan-paving.jpg';
import slabUrl from '../../../../assets/scenes/xianshan-slab.jpg';
import smokeUrl from '../../../../assets/scenes/xianshan-smoke.jpg';
import wallUrl from '../../../../assets/scenes/xianshan-wall.jpg';
import { loadXianshanTexture } from './textureLoading';

const cache = {}; // 整个页面共用的贴图

// 台面图上那道金线在哪（占台面半径的几成）：里沿、外沿。3D 里我方 / 对方的弧线贴着它的里沿画
export const SLAB_GOLD = { inner: 0.833, outer: 0.859 };

// 立面浮雕带那张图的宽高比：一张图贴在立面上有多宽 = 立面的高 × 这个数
export const WALL_ASPECT = 2268 / 972;

// 铺地那张图的宽高比：一张图（一排两块石板）横着有多宽 = 这排石板的进深 × 这个数
export const PAVING_ASPECT = 1244 / 540;

// 青铜那张图的宽高比：一张图贴在鼎上竖着有多高 = 横着有多宽 ÷ 这个数
export const BRONZE_ASPECT = 1024 / 576;

// 铺地图上右边那块石板中间的一片（离石板缝远，只有石纹；横、竖各占整张图的哪一段）：
// 栏杆、望柱、螭首这些小零件从这里面各取一小块当汉白玉的纹理
const MARBLE_PATCH = { u: [0.55, 0.95], v: [0.08, 0.86] };

/**
 * 把一个小零件「做成汉白玉」（11-14，栏杆、螭首用；要和 getPaintedPaving 的贴图一起用）：
 *   - 贴图坐标挪到铺地图那片石板里随机的一小块上，每个零件取的地方不一样，石纹各不相同；
 *   - 按高度刷上明暗（顶点颜色）：最下面是 bottom、最上面是 top，像角落里积的阴影。
 * rand：给 0 ~ 1 随机数的函数；size：这一小块占那片石板的几成。直接改传进来的几何体并返回它
 */
export const marbled = (geometry, rand, { size = 0.3, bottom = 0.82, top = 1 } = {}) => {
  const { position, uv } = geometry.attributes;
  const [uMin, uMax] = MARBLE_PATCH.u;
  const [vMin, vMax] = MARBLE_PATCH.v;
  const width = (uMax - uMin) * size;
  const height = (vMax - vMin) * size;
  const left = uMin + rand() * (uMax - uMin - width);
  const low = vMin + rand() * (vMax - vMin - height);

  // 零件自带的贴图坐标是 0 ~ 1，缩进那一小块里
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, left + uv.getX(i) * width, low + uv.getY(i) * height);
  }

  // 按高度刷明暗（零件还没摆到位，y 就是它自己的上下）
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const span = Math.max(max.y - min.y, 0.000001);
  const colors = new Float32Array(position.count * 3);

  for (let i = 0; i < position.count; i += 1) {
    const shade = bottom + (top - bottom) * ((position.getY(i) - min.y) / span);
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
};

/**
 * 台面的贴图：颜色用那张画；凹凸也用它（深色的刻线、石缝看起来凹下去一点，会跟着太阳的方向变）
 */
export const getPaintedSlab = () => {
  if (cache.slab) {
    return cache.slab;
  }

  const map = loadXianshanTexture(slabUrl);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  cache.slab = { map };
  return cache.slab;
};

/** 五行阵承载圆面的贴图：轻微裁掉方图白边，让图里的圆盘外缘贴合法阵圆形几何体 */
export const getPaintedMagicCircleBase = () => {
  if (cache.magicCircleBase) {
    return cache.magicCircleBase;
  }

  const map = loadXianshanTexture(magicCircleBaseUrl);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.repeat.set(0.97, 0.97);
  map.offset.set(0.015, 0.015);
  cache.magicCircleBase = { map };
  return cache.magicCircleBase;
};

/**
 * 立面浮雕带的贴图：颜色用那张画，凹凸也用它（浮雕凹处的阴影看起来凹下去）。
 * 横着镜像平铺（一张正的接一张反的，接缝处两边一模一样）；一圈要铺偶数张，转回起点才接得上
 */
export const getPaintedWall = () => {
  if (cache.wall) {
    return cache.wall;
  }

  const map = loadXianshanTexture(wallUrl);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = THREE.MirroredRepeatWrapping;
  cache.wall = { map };
  return cache.wall;
};

/**
 * 汉白玉铺地的贴图：颜色用那张画，凹凸也用它（石板缝、裂纹看起来凹下去）。
 * 横着照原样接着铺：左右两边裁在石板缝中线上，接起来还是一道缝；
 * 竖着一正一反地接（镜像）：上边是石板缝、下边是石板中间，反着接才不会在石板中间冒出一道缝
 */
export const getPaintedPaving = () => {
  if (cache.paving) {
    return cache.paving;
  }

  const map = loadXianshanTexture(pavingUrl);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.MirroredRepeatWrapping;
  cache.paving = { map };
  return cache.paving;
};

/**
 * 山石岩壁的贴图：颜色用那张画，凹凸也用它（岩块之间的裂隙看起来凹下去）。
 * 横竖都镜像平铺（一张正的接一张反的）；绕山石一圈要铺偶数张，转回起点才接得上
 */
export const getPaintedCrag = () => {
  if (cache.crag) {
    return cache.crag;
  }

  const map = loadXianshanTexture(cragUrl);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = THREE.MirroredRepeatWrapping;
  map.wrapT = THREE.MirroredRepeatWrapping;
  cache.crag = { map };
  return cache.crag;
};

/**
 * 玉石的贴图（华表顶上的五行玉珠用）：一张白玉，玉珠各自的颜色由材质去染。
 * 贴在球上：横着绕一圈铺两张、镜像着接（一圈下来没有接缝），竖着从一极到另一极铺一张
 */
export const getPaintedJade = () => {
  if (cache.jade) {
    return cache.jade;
  }

  const map = loadXianshanTexture(jadeUrl);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = THREE.MirroredRepeatWrapping;
  map.repeat.set(2, 1);
  cache.jade = { map };
  return cache.jade;
};

/**
 * 青铜的贴图（铜鼎的炉身、炉盖、兽足用）：颜色用那张画，凹凸也用它（饕餮纹、云雷纹看起来凸出来）。
 * 横竖都镜像平铺；绕炉身一圈要铺偶数张，转回起点才接得上
 */
export const getPaintedBronze = () => {
  if (cache.bronze) {
    return cache.bronze;
  }

  const map = loadXianshanTexture(bronzeUrl);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = THREE.MirroredRepeatWrapping;
  map.wrapT = THREE.MirroredRepeatWrapping;
  cache.bronze = { map };
  return cache.bronze;
};

/**
 * 香烟的烟形（当透明度贴图用）：黑底白烟，越白的地方越不透明；四周已经压成纯黑，贴在方形的精灵上看不出边。
 * 它是透明度数据，保持默认 NoColorSpace；R3F 8 会在绑定纹理时自动转成 sRGB，
 * 所以 Props.jsx 在 alphaMap 之后显式覆盖 NoColorSpace，避免灰度值被当作颜色解码。
 */
export const getPaintedSmoke = () => {
  if (cache.smoke) {
    return cache.smoke;
  }

  const map = loadXianshanTexture(smokeUrl);
  cache.smoke = { map };
  return cache.smoke;
};
