/** 即梦三视图的侧面一律朝左。定装图中的小狻猊与水獭朝左，石兽与星狐朝右。 */
const QUARTER = Math.PI / 4;
const HYSTERESIS = 4 * Math.PI / 180;
const PORTRAIT_SIDE = { ember: -1, bubble: -1, pebble: 1, starfox: 1 };
const SECTORS = [
  { view: 'front', yaw: 0 },
  { view: 'portrait', yaw: QUARTER },
  { view: 'profile', yaw: 2 * QUARTER },
  { view: 'back', yaw: Math.PI },
  { view: 'profile', yaw: -2 * QUARTER },
  { view: 'portrait', yaw: -QUARTER },
];

/** 把绕过正后方的角度算成最近的有符号差值。 */
export const angleDifference = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** 以棋盘地面为基准求角色相对镜头的转角，俯视角不会把侧向行走误判为背向。 */
export const relativeGroundYaw = (heading, cameraRight) => (
  angleDifference(Math.atan2(heading.x, heading.z), Math.atan2(-cameraRight.z, cameraRight.x))
);

/** 展台采用定装图原本的三分之四朝向。 */
export const portraitYaw = (kind) => (Object.hasOwn(PORTRAIT_SIDE, kind) ? PORTRAIT_SIDE[kind] : -1) * QUARTER;

/** 最近的原画视图。边界附近保留上一面，停步和网络位置微调时不会来回跳图。 */
export const companionSector = (yaw, previous) => {
  let nearest = SECTORS[0];
  let distance = Math.abs(angleDifference(yaw, nearest.yaw));
  for (let i = 1; i < SECTORS.length; i += 1) {
    const candidate = SECTORS[i];
    const next = Math.abs(angleDifference(yaw, candidate.yaw));
    if (next < distance) {
      nearest = candidate;
      distance = next;
    }
  }
  if (previous && Math.abs(angleDifference(yaw, previous.yaw)) <= distance + 2 * HYSTERESIS) return previous;
  return nearest;
};

/** 同一侧画稿用于左右行进，正面和背面始终保持原画的松枝与尾尖位置。 */
export const viewScaleX = (kind, sector) => {
  if (sector.view === 'profile') return sector.yaw > 0 ? -1 : 1;
  if (sector.view === 'portrait') return sector.yaw * portraitYaw(kind) < 0 ? -1 : 1;
  return 1;
};
