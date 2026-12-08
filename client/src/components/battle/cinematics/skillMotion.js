/** 六种技能的棋盘动作。高度、宽度使用棋盘世界单位，时间是同一次演出的比例。 */
export const SKILL_MOTION = {
  ignite: { column: 0, word: '点燃', durationMs: 3200, launch: .18, land: .55, count: 1, gap: 0, lift: .34, spread: 0, size: .42, aim: .28 },
  'molten-metal': { column: 1, word: '灼伤', durationMs: 3800, launch: .15, land: .48, count: 3, gap: .067, lift: .43, spread: .08, size: .23, aim: .12 },
  'leaf-sword': { column: 2, word: '剑击', durationMs: 3400, launch: .26, land: .50, count: 1, gap: 0, lift: .16, spread: 0, size: 1.08, aim: .52 },
  'water-prison': { column: 3, word: '水牢禁锢', durationMs: 4200, launch: .12, land: .46, count: 2, gap: .08, lift: .48, spread: .29, size: .28, aim: .12 },
  starfire: { column: 4, word: '星火灼烧', durationMs: 4400, launch: .12, land: .466, count: 3, gap: .068, lift: 1.07, spread: .48, size: .32, aim: .45 },
  loess: { column: 5, word: '地脉蓄养', durationMs: 3600, launch: .16, land: .52, count: 2, gap: .10, lift: .16, spread: .22, size: .23, aim: .05 },
};

/** 将一段局部时序钳在首尾两拍之间。 */
export const phase = (time, from, to) => Math.min(1, Math.max(0, (time - from) / (to - from)));

/** 即梦星火原声在 3.21 秒和 3.88 秒出现两次低频重音，按全段比例同步到受术灵伴身上。 */
export function starfirePulse(progress) {
  const first = Math.sin(Math.PI * phase(progress, .566, .696)) ** 2;
  const second = Math.sin(Math.PI * phase(progress, .704, .822)) ** 2;
  return Math.max(first, .80 * second);
}

/** 起落两端精确命中传入的物体，弧线宽度跟随双方真实距离，换边时自动镜像。 */
export function flightPoint(from, to, u, lift, spread, out) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  const arc = u === 1 ? 0 : Math.sin(Math.PI * u);
  const bow = arc * Math.min(1, length / 1.5);
  const lateral = length ? (spread * bow) / length : 0;
  out.x = from.x + dx * u - dz * lateral;
  out.y = from.y + (to.y - from.y) * u + lift * bow;
  out.z = from.z + dz * u + dx * lateral;
  return out;
}
