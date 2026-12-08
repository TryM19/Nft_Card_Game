// 基础卡牌第 2 步（11-04）：把 card-art/src 下的卡面 SVG 用本机的 Edge（无界面模式）截成 PNG，放进 card-art/png。
// 资源服务只收 PNG / JPG / WebP / GIF 的卡面，所以 SVG 只是源文件，传到 IPFS 的是这里生成的 PNG。
// 卡面 520 × 670（游戏里按 260:335 显示）；3D 卡面只露出中间一条（大约第 175 ~ 495 行），主体要画在这一段。
// 用法：在 web3/ 下运行 node card-art/render.mjs（Edge 不在默认位置时设环境变量 EDGE_PATH）
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const EDGE = process.env.EDGE_PATH ?? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const WIDTH = 520;
const HEIGHT = 670;
const WAIT_MS = 30_000; // 等一张 PNG 写完最多等多久

const here = fileURLToPath(new URL('.', import.meta.url));
const srcDir = join(here, 'src');
const outDir = join(here, 'png');
const run = promisify(execFile);

/**
 * 等 Edge 把 PNG 写完：文件出现、大小连着两次一样才算写完；超过 WAIT_MS 还没有就报错。
 * Windows 上 msedge.exe 有时把活交给后台进程就先退出了，所以不能只等它退出
 */
const waitForFile = async (path) => {
  let lastSize = -1;

  for (let waited = 0; waited < WAIT_MS; waited += 250) {
    if (existsSync(path)) {
      const size = statSync(path).size;
      if (size > 0 && size === lastSize) return;
      lastSize = size;
    }

    await sleep(250);
  }

  throw new Error(`Edge 没有生成 ${path}`);
};

/**
 * 用 Edge 把一个 SVG 截成同样大小的 PNG（先删掉旧的 PNG，免得把旧图当成新图）。
 * profile 是这一张专用的临时浏览器资料夹（不碰平时用的 Edge 资料）：
 * 上一个 Edge 的后台进程还没退干净时，用同一个资料夹会把请求交给它、自己直接退出，截不出图，所以每张一个
 */
const render = async (svgPath, pngPath, profile) => {
  rmSync(pngPath, { force: true });

  await run(EDGE, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${WIDTH},${HEIGHT}`,
    `--user-data-dir=${profile}`,
    `--screenshot=${pngPath}`,
    pathToFileURL(svgPath).href,
  ]);

  await waitForFile(pngPath);
};

/** 删掉临时浏览器资料夹。Edge 的后台进程还占着里面的文件时删不掉，每半秒重试，20 秒还不行就留在系统临时目录里、提示一句 */
const removeProfile = async (profile) => {
  for (let tries = 0; tries < 40; tries++) {
    try {
      rmSync(profile, { recursive: true, force: true });
      return;
    } catch {
      await sleep(500);
    }
  }

  console.warn('临时浏览器资料夹没删掉（Edge 还占着），以后可以手动删：', profile);
};

/** 主流程：src 下每个 .svg 截一张同名的 PNG，打印生成的文件；全部截完再删临时资料夹 */
const main = async () => {
  if (!existsSync(EDGE)) throw new Error(`没找到 Edge：${EDGE}（可以设环境变量 EDGE_PATH）`);
  mkdirSync(outDir, { recursive: true });

  const profiles = [];

  try {
    const names = readdirSync(srcDir).filter((file) => file.endsWith('.svg'));

    for (const name of names) {
      const profile = mkdtempSync(join(tmpdir(), 'card-art-'));
      profiles.push(profile);

      const pngPath = join(outDir, name.replace(/\.svg$/, '.png'));
      await render(join(srcDir, name), pngPath, profile);
      console.log('已生成', pngPath);
    }
  } finally {
    for (const profile of profiles) {
      await removeProfile(profile);
    }
  }
};

await main();
