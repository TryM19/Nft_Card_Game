/** 出牌演出专项回归。用基础卡目录检查公开出牌、两侧视角、辅助兼施法，以及各模型的几何与释放。 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { castsOfRound, castDuration } from '../../client/src/components/battle/cinematics/cardCinematics.js';
import { flightPoint, SKILL_MOTION, starfirePulse } from '../../client/src/components/battle/cinematics/skillMotion.js';
import { CAST_FORMS, castKit } from '../../client/src/components/battle/cinematics/castSculptures.js';
import { CARD_TYPES } from '../../training-server/test/rulesFixture.js';

const require = createRequire(new URL('../../client/package.json', import.meta.url));
const { Group } = await import(pathToFileURL(require.resolve('three/src/objects/Group.js')).href);
const catalog = { cardTypes: CARD_TYPES, elements: { 1: '火', 2: '金', 3: '木', 4: '水', 5: '土' } };
const decks = [[1, 2, 3, 1], [4, 5, 6]];

/** 造一笔公开出牌。默认打出普通攻击，仅显式指定时发动技能。 */
const move = (slot, props = {}) => ({ slot, attack: 1, defense: 0, supportSlot: null, skillUses: [0], ...props });

/** 训练和读链使用同样的 moves / acted 形状。 */
const entryOf = (moves, acted = [true, true]) => ({ round: 4, result: { acted }, moves });

const six = entryOf([[move(0), move(1), move(2)], [move(0), move(1), move(2)]]);

test('六种卡逐张交错播放，换座位只镜像目标，重复卡也有独立镜头', () => {
  const mine = castsOfRound({ entry: six, decks, catalog, seat: 0 });
  const theirs = castsOfRound({ entry: six, decks, catalog, seat: 1 });
  assert.deepEqual(mine.map((shot) => shot.form), ['flame', 'water', 'metal', 'stars', 'leaf', 'earth']);
  assert.deepEqual(mine.map((shot) => shot.key), theirs.map((shot) => shot.key));
  assert.ok(mine.every((shot, i) => shot.side !== theirs[i].side && shot.target.side !== theirs[i].target.side));
  const entry = entryOf([[move(0), move(3)], []]);
  const duplicate = castsOfRound({ entry, decks, catalog, seat: 0 });
  assert.deepEqual(duplicate.map((shot) => shot.name), ['火人', '火人']);
  assert.notEqual(duplicate[0].key, duplicate[1].key);
});

test('未结算、未行动、未亮牌和空回合都不展示隐藏出牌', () => {
  for (const entry of [{ ...six, result: null }, entryOf(six.moves, [false, false]), entryOf([null, undefined])]) {
    assert.deepEqual(castsOfRound({ entry, decks, catalog, seat: 0 }), []);
  }
  const entry = entryOf(six.moves, [false, true]);
  assert.ok(castsOfRound({ entry, decks, catalog, seat: 0 }).every((shot) => shot.side === 'them'));
});

test('普通出击命中对方防牌，辅助找到同一方的主牌，同时施法可触及两个对象', () => {
  const entry = entryOf([
    [move(1), move(2, { supportSlot: 1 }), move(0, { supportSlot: 1, skillUses: [1] })],
    [move(0), move(1, { attack: 0, defense: 3 })],
  ]);
  const shots = castsOfRound({ entry, decks, catalog, seat: 0 }).filter((shot) => shot.side === 'me');
  assert.deepEqual(shots[0].target, { kind: 'card', position: 1, side: 'them', label: '攻向防牌' });
  assert.deepEqual(shots[1].target, { kind: 'card', position: 0, side: 'me', label: '辅助同伴' });
  assert.equal(shots[2].assist, 0);
  assert.equal(shots[2].target.kind, 'avatar');
  assert.equal(shots[2].target.side, 'them');
});

test('黄土蓄能跟随己方灵伴，陌生卡按当局的技能对象和真实卡名显示', () => {
  const entry = entryOf([[move(0, { skillUses: [1] })], [move(2, { skillUses: [1] })]]);
  const extra = { name: '新灵符', elementId: 4, skills: [{ skillId: 98 }] };
  const shots = castsOfRound({ entry, decks: [[10], decks[1]], seat: 0,
    catalog: { ...catalog, cardTypes: { ...CARD_TYPES, 10: extra } }, skillEffects: { 98: [{ kind: 1 }] } });
  assert.deepEqual(shots.map((shot) => [shot.form, shot.target.kind, shot.target.side]), [
    ['sigil', 'avatar', 'me'], ['earth', 'avatar', 'them'],
  ]);
  assert.equal(shots[0].name, '新灵符');
  assert.ok(castDuration(6, false) * 6 < 10_000);
  assert.ok(castDuration(1, true) < castDuration(1, false));
});

test('六对卡名和技能名分别命中自己的原片，普通出牌不触发技能影片', () => {
  const names = ['点火', '熔炼金水', '枝叶剑', '水牢', '星火', '黄土'];
  const skills = Object.fromEntries(names.map((name, i) => [i + 1, { name }]));
  const entries = [0, 1, 2].map((slot) => move(slot, { skillUses: [1] }));
  const args = { catalog: { ...catalog, skills }, decks: [[1, 2, 3], [4, 5, 6]], seat: 0 };
  const casts = castsOfRound({ ...args, entry: entryOf([entries, entries]) });
  assert.deepEqual(casts.map((shot) => shot.film), ['ignite', 'water-prison', 'molten-metal', 'starfire', 'leaf-sword', 'loess']);
  assert.equal(casts.at(-1).target.side, 'them');
  assert.equal(casts.at(-1).target.kind, 'avatar');
  assert.ok(castsOfRound({ ...args, entry: six }).every((shot) => !shot.film && !shot.activation));
});

test('多技能逐槽按发动次数编排，旧目录和同名异卡不会借用其他影片', () => {
  const cardTypes = { 71: { name: '火人', skills: [{ skillId: 81 }, { skillId: 92 }] } };
  const skills = { 81: { name: '点火' }, 92: { name: '黄土' } };
  const args = { entry: entryOf([[move(0, { skillUses: [2, 1] })], []]), decks: [[71], []], seat: 0,
    catalog: { cardTypes, skills }, skillEffects: { 81: [{ kind: 2 }], 92: [{ kind: 12 }] } };
  const casts = castsOfRound(args);
  assert.deepEqual(casts.map((s) => [s.activation.name, s.activation.use, s.film, s.target.side]), [
    ['点火', 1, 'ignite', 'them'], ['点火', 2, 'ignite', 'them'], ['黄土', 1, undefined, 'me'],
  ]);
  assert.equal(new Set(casts.map((s) => s.key)).size, 3);
  const legacy = castsOfRound({ ...args, catalog: { cardTypes } });
  assert.ok(legacy.every((s) => !s.film));
  assert.deepEqual(legacy.map((s) => s.target.side), ['them', 'them', 'me']);
  assert.equal(castDuration(3, false, casts[2]), 4000);
});

test('每个技能单放、连放及减少动态效果模式均在三至五秒内退场', () => {
  for (const [key, spec] of Object.entries(SKILL_MOTION)) {
    const shot = { skill: true, film: key };
    const single = castDuration(1, false, shot);
    assert.equal(single, spec.durationMs, key);
    assert.ok(single >= 3000 && single <= 5000, key);
    for (const count of [1, 2, 6, 9]) {
      assert.equal(castDuration(count, false, shot), single, key);
      assert.equal(castDuration(count, true, shot), 3000, key);
    }
  }
});

test('六种棋盘技能分别有自己的 AAC，星火受术的两次明灭跟随原声重音', async () => {
  const hashes = new Set();
  for (const key of Object.keys(SKILL_MOTION)) {
    const url = new URL(`../../client/src/assets/skill-cg/board/${key}.m4a`, import.meta.url);
    const audio = await readFile(url);
    assert.ok(audio.includes(Buffer.from('mp4a')) && audio.includes(Buffer.from('mdat')), key);
    hashes.add(createHash('sha256').update(audio).digest('hex'));
  }
  assert.equal(hashes.size, Object.keys(SKILL_MOTION).length);
  assert.ok(starfirePulse(3.21 / 5.088) > .99);
  assert.ok(starfirePulse(3.56 / 5.088) < .05);
  assert.ok(Math.abs(starfirePulse(3.88 / 5.088) - .80) < .01);
});

test('六种技能每道行迹两端锁住物体，换边会镜像，中途移动受术者会改变落点', () => {
  const from = { x: -1.3, y: .17, z: 1.4 };
  const to = { x: 2.1, y: .96, z: -3.4 };
  const mirror = ({ x, y, z }) => ({ x: -x, y, z: -z });
  const close = (a, b) => assert.ok(['x', 'y', 'z'].every((axis) => Math.abs(a[axis] - b[axis]) < 1e-8));
  for (const spec of Object.values(SKILL_MOTION)) {
    for (const k of [0, .45, 1]) {
      const pos = flightPoint(from, to, k, spec.lift, spec.spread, {});
      close(mirror(pos), flightPoint(mirror(from), mirror(to), k, spec.lift, spec.spread, {}));
      if (k === 0) close(pos, from);
      if (k === 1) close(pos, to);
    }
    const moved = { ...to, x: to.x + .93 };
    close(flightPoint(from, moved, 1, spec.lift, spec.spread, {}), moved);
    close(flightPoint(from, from, .5, spec.lift, spec.spread, {}), from);
  }
});

test('六套立体造型与通用灵印可独立建模，网格坐标有限，共用几何与材质逐个释放', () => {
  for (const [form, build] of Object.entries(CAST_FORMS)) {
    const shot = { form, skill: true, target: { kind: 'avatar' }, color: '#7799ee', light: '#f2f9ff', ink: '#18345a' };
    const kit = castKit(shot);
    const head = new Group();
    const impact = new Group();
    build({ head, impact, kit, shot });
    assert.ok(head.children.length && impact.children.length);
    const geometries = new Set();

    for (const group of [head, impact]) {
      group.traverse((node) => {
        if (!node.isMesh) return;
        assert.ok(node.geometry.attributes.position.array.every(Number.isFinite), form);
        geometries.add(node.geometry);
      });
    }

    let disposed = 0;
    geometries.forEach((geometry) => geometry.addEventListener('dispose', () => { disposed += 1; }));
    kit.dispose();
    assert.equal(disposed, geometries.size);
  }
});
