/**
 * 「灵契仙山」用的画布贴图（11-09 写在 XianshanEnvironment.jsx 里，11-10 拆出来）：
 *   - getStoneTextures：台面的青石板（一圈圈扇形石板、碎石点、青苔印子、石板缝、最外一圈刻回纹的边带），颜色图 + 凹凸图
 *   - getMarbleTexture：汉白玉（暖白底、淡淡的云状深浅、几道细纹、细碎点），三层圆台、栏杆、华表都用它
 * 都画在画布上，整个页面共用一份，不用外部图片。
 */
import * as THREE from 'three';

import { seeded, tint } from '../common';

const STONE_SIZE = 2048;
const STONE_BASE = '#8F948E';
const RINGS = [0, 0.16, 0.3, 0.44, 0.58, 0.7, 0.8, 0.885]; // 每圈石板的内外半径（占台面半径的几成）
export const BAND = { inner: 0.885, outer: 0.995 }; // 最外一圈刻回纹的边带
const cache = {}; // 整个页面共用的贴图

/**
 * 在两张画布上画石板之间的缝：颜色图上是深色细线，凹凸图上是黑线（凹下去）。
 * seams 是每圈的 { inner, outer, count, offset }；center 是圆心（像素）
 */
const drawSeams = (context, seams, center, stroke, width) => {
  context.strokeStyle = stroke;
  context.lineWidth = width;

  seams.forEach(({ inner, outer, count, offset }) => {
    context.beginPath();
    context.arc(center, center, outer, 0, Math.PI * 2);
    context.stroke();

    if (count === 1) {
      return;
    }

    for (let k = 0; k < count; k += 1) {
      const angle = offset + (k / count) * Math.PI * 2;
      context.beginPath();
      context.moveTo(center + Math.cos(angle) * inner, center + Math.sin(angle) * inner);
      context.lineTo(center + Math.cos(angle) * outer, center + Math.sin(angle) * outer);
      context.stroke();
    }
  });
};

/**
 * 在边带上刻一圈回纹：每个回纹是两层套着的方框加一笔连线，沿着圆一个挨一个摆；
 * 颜色图和凹凸图各刻一遍（颜色深一点 / 凹下去）
 */
const drawMeander = (context, center, stroke, width) => {
  const inner = BAND.inner * center;
  const outer = BAND.outer * center;
  const middle = (inner + outer) / 2;
  const size = (outer - inner) * 0.58;
  const count = 72;

  context.strokeStyle = stroke;
  context.lineWidth = width;

  for (let k = 0; k < count; k += 1) {
    const angle = (k / count) * Math.PI * 2;
    context.save();
    context.translate(center + Math.cos(angle) * middle, center + Math.sin(angle) * middle);
    context.rotate(angle + Math.PI / 2);
    context.strokeRect(-size / 2, -size / 2, size, size);
    context.strokeRect(-size / 4, -size / 4, size / 2, size / 2);
    context.beginPath();
    context.moveTo(size / 4, 0);
    context.lineTo(size / 2, 0);
    context.stroke();
    context.restore();
  }

  // 边带里外各一道刻线
  [inner + width * 2, outer - width * 2].forEach((radius) => {
    context.beginPath();
    context.arc(center, center, radius, 0, Math.PI * 2);
    context.stroke();
  });
};

/**
 * 台面的石板贴图（颜色图 + 凹凸图），圆心在画布正中、半径到画布边：
 * 一圈圈扇形石板（颜色略有深浅）→ 边带 → 碎石点 → 风化和青苔的印子 → 石板缝 → 边带的回纹
 */
export const getStoneTextures = () => {
  if (cache.stone) {
    return cache.stone;
  }

  const size = STONE_SIZE;
  const center = size / 2;
  const rand = seeded(20261109);
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');
  const bump = bumpCanvas.getContext('2d');

  // 底色：颜色图是青灰石色，凹凸图是中间灰（不凸不凹）
  ctx.fillStyle = STONE_BASE;
  ctx.fillRect(0, 0, size, size);
  bump.fillStyle = '#808080';
  bump.fillRect(0, 0, size, size);

  // 一圈圈石板：每圈按周长分成若干块，每块颜色略有深浅
  const seams = [];

  for (let r = 0; r < RINGS.length - 1; r += 1) {
    const inner = RINGS[r] * center;
    const outer = RINGS[r + 1] * center;
    const count = r === 0 ? 1 : Math.max(6, Math.round((Math.PI * (inner + outer)) / (center * 0.2)));
    const offset = rand() * Math.PI * 2;
    seams.push({ inner, outer, count, offset });

    for (let k = 0; k < count; k += 1) {
      const from = offset + (k / count) * Math.PI * 2;
      const to = offset + ((k + 1) / count) * Math.PI * 2;
      ctx.beginPath();

      if (count === 1) {
        ctx.arc(center, center, outer, 0, Math.PI * 2);
      } else {
        ctx.arc(center, center, outer, from, to);
        ctx.arc(center, center, inner, to, from, true);
        ctx.closePath();
      }

      ctx.fillStyle = tint(STONE_BASE, 0.9 + rand() * 0.2);
      ctx.fill();
    }
  }

  // 边带：颜色略深的一圈
  ctx.beginPath();
  ctx.arc(center, center, BAND.outer * center, 0, Math.PI * 2);
  ctx.arc(center, center, BAND.inner * center, 0, Math.PI * 2, true);
  ctx.fillStyle = tint(STONE_BASE, 0.84);
  ctx.fill();

  // 碎石点：有亮有暗的小点
  for (let i = 0; i < 70000; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const dot = 1 + rand() * 2.2;
    ctx.fillStyle = rand() < 0.5 ? 'rgba(235, 238, 232, 0.2)' : 'rgba(40, 46, 42, 0.22)';
    ctx.fillRect(x, y, dot, dot);
  }

  // 风化和青苔的印子：大片很淡的深色、绿色斑
  for (let i = 0; i < 46; i += 1) {
    const angle = rand() * Math.PI * 2;
    const distance = center * (0.25 + rand() * 0.62);
    const x = center + Math.cos(angle) * distance;
    const y = center + Math.sin(angle) * distance;
    const radius = 40 + rand() * 140;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, rand() < 0.45 ? 'rgba(86, 112, 79, 0.16)' : 'rgba(60, 64, 60, 0.12)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  // 石板缝、边带回纹：两张图各画一遍
  drawSeams(ctx, seams, center, 'rgba(70, 76, 70, 0.85)', 4);
  drawSeams(bump, seams, center, '#2A2A2A', 7);
  drawMeander(ctx, center, 'rgba(58, 64, 58, 0.8)', 4);
  drawMeander(bump, center, '#303030', 6);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  cache.stone = { map, bump: new THREE.CanvasTexture(bumpCanvas) };
  return cache.stone;
};

/**
 * 汉白玉贴图（可以平铺）：暖白底 → 淡淡的云状深浅 → 十几道弯弯的细纹（有深有浅）→ 细碎点
 */
export const getMarbleTexture = () => {
  if (cache.marble) {
    return cache.marble;
  }

  const size = 1024;
  const rand = seeded(1110);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ECE8DF';
  ctx.fillRect(0, 0, size, size);

  // 云状深浅：大片很淡的暖灰斑
  for (let i = 0; i < 34; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const radius = 60 + rand() * 220;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, 'rgba(206, 199, 186, 0.28)');
    gradient.addColorStop(1, 'rgba(206, 199, 186, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  // 细纹：从左到右弯过去的曲线，粗细、深浅不一
  for (let i = 0; i < 16; i += 1) {
    const y = rand() * size;
    ctx.beginPath();
    ctx.moveTo(-20, y);

    ctx.bezierCurveTo(
      size * 0.3,
      y + (rand() - 0.5) * 300,
      size * 0.7,
      y + (rand() - 0.5) * 300,
      size + 20,
      y + (rand() - 0.5) * 200,
    );

    ctx.lineWidth = 0.6 + rand() * 2.4;
    ctx.strokeStyle = rand() < 0.3 ? 'rgba(150, 141, 126, 0.45)' : 'rgba(190, 182, 168, 0.4)';
    ctx.stroke();
  }

  // 细碎点
  for (let i = 0; i < 24000; i += 1) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255, 255, 255, 0.25)' : 'rgba(120, 112, 100, 0.1)';
    ctx.fillRect(rand() * size, rand() * size, 1.4, 1.4);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  cache.marble = texture;
  return texture;
};

/**
 * 在 (centerX, centerY) 画一个卷云：从外往里收的一圈螺旋（左右朝向由 direction 定：1 顺时针、-1 逆时针）
 */
const drawCurl = (context, centerX, centerY, radius, direction) => {
  context.beginPath();

  for (let step = 0; step <= 60; step += 1) {
    const t = (step / 60) * Math.PI * 3.4;
    const r = radius * (1 - t / (Math.PI * 4.2));
    const x = centerX + Math.cos(t * direction) * r;
    const y = centerY + Math.sin(t * direction) * r;

    if (step === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  }

  context.stroke();
};

/**
 * 在一张画布上画一段云纹带：上下两道边线，中间一串卷云（每段一对相背的卷云，用波浪线连起来）。
 * stroke、width 是线的颜色和粗细；颜色图和凹凸图各画一遍
 */
const drawCloudBand = (context, width, height, stroke, lineWidth) => {
  context.strokeStyle = stroke;
  context.lineWidth = lineWidth;
  context.lineCap = 'round';

  // 上下两道边线
  [10, height - 10].forEach((y) => {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  });

  // 一串卷云：每 128 像素一对，左边顺时针、右边逆时针，中间一道波浪连着
  for (let x = 0; x < width; x += 128) {
    drawCurl(context, x + 34, height / 2, 22, 1);
    drawCurl(context, x + 94, height / 2, 22, -1);
    context.beginPath();
    context.moveTo(x + 34, height / 2 + 22);
    context.bezierCurveTo(x + 56, height / 2 + 34, x + 72, height / 2 - 34, x + 94, height / 2 - 22);
    context.stroke();
  }
};

/**
 * 台子立面上的云纹浮雕带（横着可以平铺）：颜色图是汉白玉底上略深的刻线、旁边一道亮边（像浮起来），
 * 凹凸图是同样的线（凸起来）
 */
export const getCloudBandTextures = () => {
  if (cache.cloudBand) {
    return cache.cloudBand;
  }

  const width = 512;
  const height = 96;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const ctx = colorCanvas.getContext('2d');
  const bump = bumpCanvas.getContext('2d');

  ctx.fillStyle = '#E6E1D6';
  ctx.fillRect(0, 0, width, height);
  bump.fillStyle = '#606060';
  bump.fillRect(0, 0, width, height);

  // 先画一道错开一点的亮线（浮雕的受光边），再画深一点的主线
  ctx.save();
  ctx.translate(-1.5, -1.5);
  drawCloudBand(ctx, width, height, 'rgba(255, 255, 255, 0.9)', 3);
  ctx.restore();
  drawCloudBand(ctx, width, height, 'rgba(150, 141, 124, 0.85)', 5);
  drawCloudBand(bump, width, height, '#FFFFFF', 8);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  cache.cloudBand = { map, bump: bumpMap };
  return cache.cloudBand;
};
