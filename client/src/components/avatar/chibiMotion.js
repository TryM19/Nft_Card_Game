/**
 * 仙山四款伙伴的整体姿态。火鬃、水珠、松枝和彗尾的局部动作来自各自 GLB。
 * createChibiMotion 为每只伙伴保存姿势，sampleChibiMotion 每帧在原对象上写入结果。长度单位与棋盘一致，角度为弧度。
 */

const REST = { forward: 0, side: 0, y: 0, rx: 0, rz: 0, spin: 0, sy: 1, sxz: 1, open: 1, flash: 0 };
const CHANNELS = Object.keys(REST);
const TAU = Math.PI * 2;

/** 限制为 0～1，起点和终点速度为零。 */
const smooth = (x) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};

/** 两个相邻关键姿势之间的一次有重音的动作，前半蓄力、后半收回。 */
const beat = (t, start, peak, end) => (
  t < peak ? smooth((t - start) / (peak - start)) : 1 - smooth((t - peak) / (end - peak))
);

/** 焰灵像雀跃的小火苗。待机时先轻探一下再弹高，走动则作短促的连续蹦跳。 */
const ember = (p, { action, t, a, progress }) => {
  if (action === 'idle') {
    const cycle = t % 4.6;
    const prep = beat(cycle, 2.2, 2.43, 2.62);
    const flick = beat(cycle, 2.45, 2.72, 3.10);
    p.y = 0.023 + Math.sin(t * 3.3) * 0.018 + 0.12 * flick;
    p.rz = Math.sin(t * 1.9) * 0.04 - 0.11 * flick;
    p.spin = 0.18 * beat(cycle, 1.41, 1.90, 2.71);
    p.sy -= 0.10 * prep - 0.08 * flick;
  } else if (action === 'walk') {
    const step = t * 8.6;
    const hop = Math.abs(Math.sin(step));
    p.y = 0.16 * hop;
    p.rz = 0.13 * Math.sin(step);
    p.rx = 0.10 - hop * 0.055;
    p.sy = 0.88 + hop * 0.23;
  } else if (action === 'attack') {
    const wind = beat(progress, 0, 0.29, 0.47);
    const dart = beat(progress, 0.28, 0.59, 1);
    p.forward = -0.14 * wind + 0.42 * dart;
    p.y = 0.22 * dart;
    p.rx = -0.12 * wind + 0.25 * dart;
    p.sy += 0.15 * dart - 0.16 * wind;
  } else if (action === 'win') {
    const cycle = a % 2.85;
    const hop = beat(cycle, 0.12, 0.48, 0.92) + 0.47 * beat(cycle, 1.00, 1.20, 1.52);
    p.y = 0.37 * hop;
    p.spin = TAU * smooth((cycle - 0.15) / 0.75);
    p.rz = 0.16 * hop;
    p.sy += 0.08 * hop - 0.10 * beat(cycle, 0.79, 0.95, 1.10);
  }
};

/** 捧珠的小水獭在原地随呼吸起伏，走路时把重量缓缓移到下一只脚。 */
const bubble = (p, { action, t, a, progress }) => {
  if (action === 'idle' || action === 'walk') {
    const walking = action === 'walk';
    const wave = t * (walking ? 7.05 : 1.68);
    p.y = (walking ? 0.042 : 0.006) * Math.abs(Math.sin(wave));
    p.side = (walking ? 0.033 : 0.010) * Math.sin(wave);
    p.rz = (walking ? 0.054 : 0.018) * Math.sin(wave);
    p.rx = (walking ? 0.045 : 0.01) + 0.018 * Math.cos(wave);
    p.sy += (walking ? 0.033 : 0.015) * Math.cos(wave);
  } else if (action === 'attack') {
    const coil = beat(progress, 0, 0.31, 0.50);
    const surge = beat(progress, 0.30, 0.62, 1);
    p.sy += -0.19 * coil + 0.15 * surge;
    p.forward = -0.08 * coil + 0.34 * surge;
    p.y = 0.06 + 0.22 * surge;
    p.rz = 0.11 * coil - 0.15 * surge;
    p.rx = 0.27 * surge;
  } else if (action === 'win') {
    const wave = a * 3.9;
    p.y = 0.19 + 0.14 * Math.sin(wave);
    p.side = 0.14 * Math.sin(wave * 0.5);
    p.spin = 0.35 * Math.cos(wave * 0.5);
    p.rz = 0.20 * Math.sin(wave * 0.5);
    p.sy += 0.09 * Math.cos(wave);
  }
};

/** 石灵的反应带重量。踏步时左右换重心，出拳从腰部扭转，庆祝时下沉、挺胸再落稳。 */
const pebble = (p, { action, t, a, progress }) => {
  if (action === 'idle') {
    const watch = beat(t % 6.1, 1.8, 2.65, 4.2);
    p.spin = -0.22 * watch;
    p.rx = -0.05 * watch;
    p.sy += 0.016 * Math.sin(t * 1.9);
  } else if (action === 'walk') {
    const march = Math.sin(t * 6.8);
    p.side = 0.052 * march;
    p.rz = -0.11 * march;
    p.y = 0.042 * Math.abs(march);
    p.spin = 0.075 * march;
  } else if (action === 'attack') {
    const brace = beat(progress, 0, 0.39, 0.58);
    const punch = beat(progress, 0.39, 0.57, 1);
    p.spin = -0.39 * brace + 0.36 * punch;
    p.forward = -0.065 * brace + 0.22 * punch;
    p.rx = -0.08 * brace + 0.14 * punch;
    p.sy -= 0.065 * brace;
  } else if (action === 'win') {
    const cycle = a % 2.85;
    const salute = beat(cycle, 0.40, 0.70, 1.92);
    p.rx = -0.16 * salute;
    p.sy += 0.045 * salute - 0.09 * beat(cycle, 0.03, 0.33, 0.59);
    p.spin = 0.16 * Math.sin(cycle * TAU / 2.85);
    p.y = 0.065 * salute;
  }
};

/** 星狐先侧听，再轻巧跟上。四足步频与腿部一致，蹬地扑击和追尾转身均有短暂停顿。 */
const starfox = (p, { action, t, a, progress }) => {
  if (action === 'idle') {
    const notice = beat(t % 5.4, 1.5, 1.85, 3.50);
    p.spin = -0.16 * notice;
    p.rz = -0.07 * notice;
    p.rx = -0.055 * notice;
    p.sy += 0.017 * Math.sin(t * 2.5);
  } else if (action === 'walk') {
    const stride = t * 10;
    p.y = 0.045 * Math.abs(Math.sin(stride));
    p.rx = Math.sin(2 * stride) * 0.042;
    p.rz = Math.cos(stride) * 0.032;
  } else if (action === 'attack') {
    const crouch = beat(progress, 0, 0.28, 0.47);
    const leap = beat(progress, 0.28, 0.62, 0.95);
    p.y = 0.24 * leap;
    p.forward = -0.14 * crouch + 0.38 * beat(progress, 0.31, 0.70, 1);
    p.rx = 0.11 * crouch - 0.20 * leap + 0.24 * beat(progress, 0.61, 0.78, 1);
    p.sy -= 0.12 * crouch;
  } else if (action === 'win') {
    const cycle = a % 3.25;
    const turn = smooth((cycle - 0.71) / 0.88);
    const hop = beat(cycle, 0.67, 1.04, 1.56);
    p.spin = 0.37 * beat(cycle, 0.08, 0.44, 0.90) - TAU * turn;
    p.y = 0.25 * hop;
    p.rz = -0.14 * hop;
    p.sy -= 0.08 * beat(cycle, 1.40, 1.65, 1.94);
  }
};

// 拾牌俯身、受击后退和落败垂身的程度按体型设定，控制影子和脚掌接地。
const CHARACTERS = {
  ember: { act: ember, reach: 0.36, recoil: 0.24, elastic: 0.16, slump: 0.22 },
  bubble: { act: bubble, reach: 0.23, recoil: 0.24, elastic: 0.22, slump: 0.31 },
  pebble: { act: pebble, reach: 0.21, recoil: 0.11, elastic: 0.06, slump: 0.13 },
  starfox: { act: starfox, reach: 0.24, recoil: 0.21, elastic: 0.10, slump: 0.08 },
};

/** 保留上一个动作的实际姿态作为过渡起点，重播同一动作时也不会瞬移。 */
export const createChibiMotion = () => ({
  pose: { ...REST }, from: { ...REST }, action: null, key: null, changed: 0,
});

/** 按重心和弹性分配拾牌、受击、落败，其他动作由每个角色独立演绎。 */
const sampleAction = (p, profile, motion) => {
  const { action, a, progress } = motion;

  if (action === 'pick') {
    const reach = beat(progress, 0, 0.54, 1);
    p.rx = profile.reach * reach;
    p.forward = 0.12 * reach;
    p.sy -= profile.elastic * 0.72 * reach;
  } else if (action === 'hit') {
    const recoil = beat(progress, 0, 0.17, 0.85);
    p.forward = -profile.recoil * recoil;
    p.rx = -0.23 * recoil;
    p.rz = 0.085 * Math.sin(progress * TAU) * (1 - progress);
    p.sy -= profile.elastic * recoil;
    p.flash = (1 - smooth(progress)) ** 2;
    p.open = 1 - recoil * 0.72;
  } else if (action === 'lose') {
    const lower = smooth(a / 0.76);
    p.sy -= lower * profile.slump;
    p.rx = lower * profile.slump;
    p.open = 1 - lower * 0.72;
  } else {
    profile.act(p, motion);
  }

  p.sxz = 1 / Math.sqrt(p.sy);
};

/** 采样当前姿态并从上一动作平滑接入。四足长转身转回待机时沿最短角度回正。 */
export const sampleChibiMotion = (rig, kind, motion) => {
  const { pose, from } = rig;
  const { t, action, key } = motion;
  if (action !== rig.action || key !== rig.key) {
    Object.assign(from, pose);
    rig.action = action;
    rig.key = key;
    rig.changed = t;
  }

  Object.assign(pose, REST);
  const profile = Object.hasOwn(CHARACTERS, kind) ? CHARACTERS[kind] : CHARACTERS.ember;
  sampleAction(pose, profile, motion);
  const blend = smooth((t - rig.changed) / (action === 'hit' ? 0.045 : 0.14));
  if (blend >= 1) return pose;

  for (const channel of CHANNELS) {
    let distance = pose[channel] - from[channel];
    if (channel === 'spin') distance = Math.atan2(Math.sin(distance), Math.cos(distance));
    pose[channel] = from[channel] + distance * blend;
  }

  return pose;
};
