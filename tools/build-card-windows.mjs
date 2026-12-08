/**
 * 从即梦竖版原图导出 348 × 212 仙山拱窗用图。默认只更新 art-src 的审核横图。
 * 审核通过后运行 node tools/build-card-windows.mjs --game，可生成游戏竖图并复制已核准的横图。
 * 取景坐标基于 270 × 360 的等比缩略图，去掉窗外部分后按二倍分辨率输出。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const source = fileURLToPath(new URL('../art-src/', import.meta.url));
const output = path.join(source, 'card-windows');
const width = 696;
const height = 424;
const unit = 1728 / 270;

// 每项指定上沿、取景高度、水平中心、原画两侧边界，以及扩展山雾的 RGB 色调。
const subjects = [
  { slug: 'fire-person', top: 43, span: 250, cx: 134, sides: [0, 270], tint: [0.88, 0.82, 0.80] },
  { slug: 'molten-metal', top: 73, span: 242, cx: 133, sides: [0, 270], tint: [0.87, 0.84, 0.77] },
  { slug: 'leaf-sword', top: 76, span: 207, cx: 141, sides: [0, 270], landscape: true,
    rows: [90.5, 271], tint: [0.80, 1.05, 0.87] },
  { slug: 'water-prison', top: 60, span: 268, cx: 132, sides: [0, 270], tint: [0.71, 0.91, 1.08] },
  { slug: 'spark', top: 54, span: 211, cx: 135, sides: [17, 252], tint: [0.84, 0.86, 0.94] },
  { slug: 'earth', top: 65, span: 229, cx: 135, sides: [0, 270], landscape: true, tint: [1.13, 1.00, 0.81] },
];

/** 用项目既有的 FFmpeg 解码、缩放或编码图片，失败时保留诊断。 */
function ffmpeg(args, input) {
  const result = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { input, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return result.stdout;
}

/** 读取指定取景区域的缩放像素，像素顺序为 RGBA。 */
function readImage(slug, filter) {
  const file = path.join(source, `card-${slug}-v1.png`);
  return ffmpeg(['-i', file, '-vf', filter, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-']);
}

/** 在原图左右竖边渐隐，避免透明贴图与补景之间出现直线接缝。 */
function smoothStep(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** 仅在风景的有效边沿外取一小段相邻纹理，避免镜像到剑柄、幼芽等主体。 */
function extendLandscape(position, lower, upper, reach) {
  if (position < lower) return lower + reach * (1 - Math.exp((position - lower) / reach));
  if (position > upper) return upper - reach * (1 - Math.exp((upper - position) / reach));
  return position;
}

/** 将带透明度的颜色逐级汇聚，再从大到小插值回填，让留白过渡到邻近山色。 */
function extendEdges(width, height, weighted) {
  if (width === 1 && height === 1) {
    return weighted.slice(0, 3).map(value => value / weighted[3]);
  }
  const cw = Math.ceil(width / 2);
  const ch = Math.ceil(height / 2);
  const coarse = new Float32Array(cw * ch * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = ((y >> 1) * cw + (x >> 1)) * 4;
      for (let c = 0; c < 4; c++) coarse[dst + c] += weighted[src + c] * 0.25;
    }
  }
  const low = extendEdges(cw, ch, coarse);
  const high = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const v = Math.max(0, Math.min(ch - 1, y / 2 - 0.25));
    const top = Math.floor(v);
    const bottom = Math.min(top + 1, ch - 1);
    for (let x = 0; x < width; x++) {
      const u = Math.max(0, Math.min(cw - 1, x / 2 - 0.25));
      const left = Math.floor(u);
      const right = Math.min(left + 1, cw - 1);
      const p = y * width + x;
      const a = weighted[p * 4 + 3];
      for (let c = 0; c < 3; c++) {
        const upper = low[(top * cw + left) * 3 + c] * (1 - u + left) + low[(top * cw + right) * 3 + c] * (u - left);
        const lower = low[(bottom * cw + left) * 3 + c] * (1 - u + left)
          + low[(bottom * cw + right) * 3 + c] * (u - left);
        high[p * 3 + c] = weighted[p * 4 + c] + (upper * (1 - v + top) + lower * (v - top)) * (1 - a);
      }
    }
  }
  return high;
}

/** 用本图边缘颜色延展远景，仅向缺失区域叠入低对比远山纹理。 */
function compose(subject, mountains) {
  const scale = height / subject.span;
  const fgWidth = Math.round(270 * scale);
  const cropTop = Math.round(subject.top * unit);
  const cropHeight = Math.round(subject.span * unit);
  const filter = `crop=iw:${cropHeight}:0:${cropTop},scale=${fgWidth}:${height}:flags=lanczos`;
  const fg = readImage(subject.slug, filter);
  const startX = Math.round(width / 2 - subject.cx * scale);
  const weighted = new Float32Array(width * height * 4);
  const distance = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const local = x - startX;
      const outside = Math.max(0, -local, local - fgWidth + 1);
      const nearSword = subject.rows && ((local < 0 && y > height * 0.72) || (local > fgWidth && y < height * 0.32));
      const reach = nearSword ? 4 : 27;
      const sampleX = subject.landscape ? Math.round(extendLandscape(local, 1, fgWidth - 2, scale * reach)) : local;
      const slopeY = subject.landscape ? Math.min(height - 1, y + outside * 0.09) : y;
      const sampleY = Math.round(subject.rows ? extendLandscape(slopeY, (subject.rows[0] - subject.top) * scale,
        (subject.rows[1] - subject.top) * scale, scale * 2) : slopeY);
      const f = (sampleY * fgWidth + sampleX) * 4;
      const sourceX = local / scale;
      const edge = Math.min(sourceX - subject.sides[0], subject.sides[1] - sourceX);
      const fade = subject.landscape ? 1 : smoothStep(edge / 12);
      const alpha = sampleX >= 0 && sampleX < fgWidth ? (fg[f + 3] / 255) * fade : 0;
      weighted[p * 4 + 3] = alpha;
      if (alpha) for (let c = 0; c < 3; c++) weighted[p * 4 + c] = fg[f + c] * alpha;
      distance[p] = alpha > 0.6 ? 0 : Math.min(x > 0 ? distance[p - 1] + 1 : width,
        y > 0 ? distance[p - width] + 1 : height);
    }
  }
  const extended = extendEdges(width, height, weighted);
  const rgb = Buffer.alloc(width * height * 3);
  for (let p = width * height - 1; p >= 0; p--) {
    if (p % width < width - 1) distance[p] = Math.min(distance[p], distance[p + 1] + 1);
    if (p + width < distance.length) distance[p] = Math.min(distance[p], distance[p + width] + 1);
    const fog = mountains[p * 4] * 0.23 + mountains[p * 4 + 1] * 0.57 + mountains[p * 4 + 2] * 0.20;
    const overlay = 0.25 * smoothStep(distance[p] / 54) * (1 - weighted[p * 4 + 3]);
    for (let c = 0; c < 3; c++) {
      const color = extended[p * 3 + c] * (1 - overlay) + fog * subject.tint[c] * overlay;
      rgb[p * 3 + c] = Math.round(Math.max(0, Math.min(255, color)));
    }
  }
  if (subject.landscape) {
    // 对扩展区域渐进柔焦，消除外侧拉长的条纹；原画内的剑尖、剑柄与幼芽保留清晰边缘。
    const blur = ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-i', '-',
      '-vf', 'gblur=sigma=10', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], rgb);
    for (let p = 0; p < width * height; p++) {
      const x = p % width - startX;
      const row = Math.floor(p / width) / scale + subject.top;
      const dy = subject.rows ? Math.max(subject.rows[0] - row, row - subject.rows[1], 0) * scale : 0;
      const softness = smoothStep(Math.max(-x, x - fgWidth + 1, dy) / (scale * 14));
      for (let c = 0; c < 3; c++) {
        const index = p * 3 + c;
        rgb[index] = Math.round(rgb[index] * (1 - softness) + blur[index] * softness);
      }
    }
  }
  return rgb;
}

/** 为审核页重建拱窗取景。 */
function buildWindows() {
  mkdirSync(output, { recursive: true });
  const mountains = readImage('spark', `crop=1390:560:170:1589,scale=${width}:${height}:flags=lanczos,gblur=sigma=3`);
  for (const subject of subjects) {
    const pixels = compose(subject, mountains);
    const encoded = ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-i', '-',
      '-frames:v', '1', '-c:v', 'libwebp', '-quality', '90', '-compression_level', '6', '-f', 'webp', '-'], pixels);
    writeFileSync(path.join(output, `card-${subject.slug}-battle.webp`), encoded);
  }
}

/** 保留竖图透明度，按原字节取审核横图；所有源文件读完后再更新游戏资源。 */
function buildGameArt() {
  const gameDir = fileURLToPath(new URL('../client/src/assets/cards/', import.meta.url));
  const files = new Map();
  for (const { slug } of subjects) {
    const base = `card-${slug}`;
    const portrait = ffmpeg([
      '-i', path.join(source, `${base}-v1.png`),
      '-vf', 'scale=864:1152:flags=lanczos,format=bgra',
      '-frames:v', '1', '-c:v', 'libwebp', '-quality', '90', '-compression_level', '6', '-f', 'webp', '-',
    ]);
    files.set(`${base}-portrait.webp`, portrait);
    const windowFile = `${base}-battle.webp`;
    files.set(windowFile, readFileSync(path.join(output, windowFile)));
  }

  mkdirSync(gameDir, { recursive: true });
  for (const [name, bytes] of files) {
    writeFileSync(path.join(gameDir, name), bytes);
  }
}

if (process.argv.includes('--game')) {
  buildGameArt();
} else {
  buildWindows();
}
