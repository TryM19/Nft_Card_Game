/**
 * 训练局测试（训练场第 5 步，11-06）：假的时钟（手动往前拨，到点的计时器依次执行）+ 真链 11-06 的数值。
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { encodeMove } from '../src/rules/move.js';
import { buildNpcDeck, listPresets } from '../src/training/presets.js';
import { COMMIT_WINDOW, createTrainingMatches, END_REASON, NPC_ADDRESS, STATUS } from '../src/training/matches.js';
import { CARD_TYPES, play, RULES } from './rulesFixture.js';

const DECK = [1, 2, 3, 4, 5, 6, 1, 2];

const CATALOG = {
  cardTypes: CARD_TYPES,
  cardTypeList: Object.values(CARD_TYPES),
  skills: Object.fromEntries([1, 2, 3, 4, 5, 6].map((id) => [id, { id, name: `技能 ${id}`, description: '' }])),
  elements: { 1: '火', 2: '金', 3: '木', 4: '水', 5: '土' },
};

const SNAPSHOT = {
  timeoutLimit: 3,
  catalog: CATALOG,
  rules: { address: '0x00000000000000000000000000000000000000a1', ...RULES },
};

/** 假的读链：直接返回上面的快照 */
const fakeReader = (snapshot = SNAPSHOT) => ({ getSnapshot: async () => snapshot });

/** 假的时钟：now() 毫秒；schedule / cancel 记下计时器；advance(ms) 往前拨，到点的计时器按时间先后执行 */
const createClock = () => {
  let time = 1_800_000_000_000;
  let nextHandle = 1;
  const tasks = [];

  return {
    now: () => time,
    schedule(fn, ms) {
      const handle = nextHandle;
      nextHandle += 1;
      tasks.push({ handle, at: time + Math.max(0, ms), fn });
      return handle;
    },
    cancel(handle) {
      const index = tasks.findIndex((task) => task.handle === handle);
      if (index >= 0) tasks.splice(index, 1);
    },
    advance(ms) {
      const target = time + ms;

      for (;;) {
        tasks.sort((a, b) => a.at - b.at);
        if (!tasks.length || tasks[0].at > target) break;
        const task = tasks.shift();
        time = task.at;
        task.fn();
      }

      time = target;
    },
    pending: () => tasks.length,
  };
};

/** 固定种子的随机数 */
const randomFrom = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 新建训练局的管理对象（假时钟、固定种子），返回 { clock, matches } */
const setup = (snapshot) => {
  const clock = createClock();

  const matches = createTrainingMatches({
    reader: fakeReader(snapshot),
    rand: randomFrom(42),
    now: clock.now,
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  return { clock, matches };
};

/** 期待抛出某个状态码的训练服务错误 */
const rejectsWith = async (promiseOrFn, status) => {
  const run = typeof promiseOrFn === 'function' ? promiseOrFn : () => promiseOrFn;
  await assert.rejects(async () => run(), (err) => err.status === status);
};

describe('训练局：开局', () => {
  it('开局后是第 1 回合，盖牌期 30 秒，双方 HP 100、Mana 15；读对局的样子和链上的一样', async () => {
    const { clock, matches } = setup();

    const { id, token } = await matches.create({
      deck: DECK,
      npcPreset: 'balanced',
      nickname: ' 测试玩家 ',
      avatar: 'ember',
    });

    assert.match(token, /^[0-9a-f]{48}$/);

    const { match, config, log, serverNow } = matches.view(id);
    assert.equal(match.training, true);
    assert.equal(match.status, STATUS.ACTIVE);
    assert.equal(match.round, 1);
    assert.equal(match.commitDeadline, Math.floor(clock.now() / 1000) + COMMIT_WINDOW);
    assert.deepEqual(match.committed, [false, false]);
    assert.deepEqual(match.decks[0], DECK);
    assert.equal(match.players[1], NPC_ADDRESS);
    assert.deepEqual(match.nicknames, ['测试玩家', '训练师']);
    assert.equal(match.avatars[0], 'ember');
    assert.notEqual(match.avatars[1], 'ember');
    assert.equal(match.state.players[0].hp, 100);
    assert.equal(match.state.players[1].mana, 15);
    assert.equal(match.rulesVersion, 3);
    assert.equal(match.timeoutLimit, 3);
    assert.equal(config.version, 3);
    assert.deepEqual(config.settings, RULES.settings);
    assert.deepEqual(log, []);
    assert.equal(serverNow, clock.now() / 1000);
  });

  it('没填昵称就是「玩家」；不认识的小人当没选', async () => {
    const { matches } = setup();
    const { id } = await matches.create({ deck: DECK, npcPreset: 'random', avatar: 'nope' });
    const { match } = matches.view(id);
    assert.equal(match.nicknames[0], '玩家');
    assert.equal(match.avatars[0], null);
  });

  it('卡组不对、预设不认识时报 400', async () => {
    const { matches } = setup();
    await rejectsWith(matches.create({ deck: DECK.slice(0, 7), npcPreset: 'balanced' }), 400);
    await rejectsWith(matches.create({ deck: [...DECK.slice(0, 7), 99], npcPreset: 'balanced' }), 400);
    await rejectsWith(matches.create({ deck: DECK, npcPreset: 'element-9' }), 400);
    await rejectsWith(matches.create({ deck: DECK, npcPreset: 'whatever' }), 400);
  });

  it('不能上场的卡种不能带', async () => {
    const cardTypes = { ...CARD_TYPES, 6: { ...CARD_TYPES[6], playable: false } };
    const snapshot = { ...SNAPSHOT, catalog: { ...CATALOG, cardTypes, cardTypeList: Object.values(cardTypes) } };
    const { matches } = setup(snapshot);
    await rejectsWith(matches.create({ deck: DECK, npcPreset: 'balanced' }), 400);
  });
});

describe('训练局：对手卡组的预设', () => {
  const rand = randomFrom(9);

  it('列出均衡、五个属性、和我一样、随机', () => {
    const ids = listPresets(CATALOG).map((preset) => preset.id);

    assert.deepEqual(ids, [
      'balanced',
      'element-1',
      'element-2',
      'element-3',
      'element-4',
      'element-5',
      'mirror',
      'random',
    ]);

    assert.match(listPresets(CATALOG)[1].description, /火人、星火 5 张/);
  });

  it('均衡：6 种卡都有；火：至少 5 张火属性；和我一样：一模一样；随机：8 张能上场的', () => {
    const balanced = buildNpcDeck({ presetId: 'balanced', playerDeck: DECK, catalog: CATALOG, rand });
    assert.equal(new Set(balanced).size, 6);
    const fire = buildNpcDeck({ presetId: 'element-1', playerDeck: DECK, catalog: CATALOG, rand });
    assert.ok(fire.filter((id) => CARD_TYPES[id].elementId === 1).length >= 5);
    assert.deepEqual(buildNpcDeck({ presetId: 'mirror', playerDeck: DECK, catalog: CATALOG, rand }), DECK);
    const random = buildNpcDeck({ presetId: 'random', playerDeck: DECK, catalog: CATALOG, rand });
    assert.equal(random.length, 8);
    assert.ok(random.every((id) => CARD_TYPES[id]));
  });
});

describe('训练局：盖牌和结算', () => {
  it('NPC 3 ~ 10 秒后盖牌；双方都盖了马上结算，进下一回合', async () => {
    const { clock, matches } = setup();
    const { id, token } = await matches.create({ deck: DECK, npcPreset: 'balanced' });

    clock.advance(2900);
    assert.equal(matches.view(id).match.committed[1], false);
    clock.advance(7200);
    assert.equal(matches.view(id).match.committed[1], true);

    matches.commit(id, { token, round: 1, move: encodeMove([play(0, { attack: 5 })]) });
    const { match, log } = matches.view(id);
    assert.equal(match.round, 2);
    assert.deepEqual(match.committed, [false, false]);
    assert.equal(log.length, 1);
    assert.deepEqual(log[0].moves[0], [{ slot: 0, attack: 5, defense: 0, skillUses: [], supportSlot: null }]);
    assert.ok(Array.isArray(log[0].moves[1]));
    assert.equal(log[0].result.acted[0], true);
    assert.equal(match.state.players[0].slots[0].pointsLeft, 0);
  });

  it('玩家先盖：等 NPC 盖了再结算', async () => {
    const { clock, matches } = setup();
    const { id, token } = await matches.create({ deck: DECK, npcPreset: 'balanced' });
    matches.commit(id, { token, round: 1, move: '0x' });
    assert.deepEqual(matches.view(id).match.committed, [true, false]);
    clock.advance(10_000);
    assert.equal(matches.view(id).match.round, 2);
  });

  it('钥匙不对 403；回合不对、盖牌期过了、盖过了 409；没有这局 404', async () => {
    const { clock, matches } = setup();
    const { id, token } = await matches.create({ deck: DECK, npcPreset: 'balanced' });
    await rejectsWith(() => matches.commit(id, { token: 'wrong', round: 1, move: '0x' }), 403);
    await rejectsWith(() => matches.commit(id, { token, round: 2, move: '0x' }), 409);
    matches.commit(id, { token, round: 1, move: '0x' });
    await rejectsWith(() => matches.commit(id, { token, round: 1, move: '0x' }), 409);
    await rejectsWith(() => matches.view(999), 404);

    // 第 2 回合：拨过盖牌期以后再盖 → 409（盖牌期到点时已经按超时结算了，回合也变了）
    clock.advance(10_000);
    clock.advance((COMMIT_WINDOW + 1) * 1000);
    await rejectsWith(() => matches.commit(id, { token, round: 2, move: '0x' }), 409);
  });

  it('盖牌期截止的那一秒还能盖（和合约一样：过了截止时间才不行）', async () => {
    const { clock, matches } = setup();
    const { id, token } = await matches.create({ deck: DECK, npcPreset: 'balanced' });
    const { commitDeadline } = matches.view(id).match;
    clock.advance(commitDeadline * 1000 + 999 - clock.now());
    matches.commit(id, { token, round: 1, move: '0x' });
    assert.equal(matches.view(id).match.round, 2);
  });

  it('格式不对的出牌：算盖了牌（不算超时），按没出牌结算', async () => {
    const { clock, matches } = setup();
    const { id, token } = await matches.create({ deck: DECK, npcPreset: 'balanced' });
    matches.commit(id, { token, round: 1, move: '0x1234' });
    clock.advance(10_000);
    const { match, log } = matches.view(id);
    assert.equal(log[0].moves[0], null);
    assert.equal(log[0].result.acted[0], false);
    assert.deepEqual(match.timeouts, [0, 0]);
  });
});

describe('训练局：超时、认输、打完', () => {
  it('一直不盖：每回合超时 +1，连续 3 回合判负，NPC 赢；最后一回合只记亮了的牌', async () => {
    const { clock, matches } = setup();
    const { id } = await matches.create({ deck: DECK, npcPreset: 'balanced' });
    clock.advance((COMMIT_WINDOW + 1) * 1000);
    assert.deepEqual(matches.view(id).match.timeouts, [1, 0]);
    clock.advance((COMMIT_WINDOW + 1) * 1000 * 2);

    const { match, log } = matches.view(id);
    assert.equal(match.status, STATUS.FINISHED);
    assert.equal(match.endReason, END_REASON.TIMEOUT);
    assert.equal(match.winner, NPC_ADDRESS);
    assert.equal(log.length, 3);
    assert.equal(log[2].result, null);
    assert.equal(log[2].moves[0], undefined);
    assert.equal(clock.pending(), 0); // 计时器都停了
  });

  it('超时一次以后再盖牌，超时清零', async () => {
    const { clock, matches } = setup();
    const { id, token } = await matches.create({ deck: DECK, npcPreset: 'balanced' });
    clock.advance((COMMIT_WINDOW + 1) * 1000);
    matches.commit(id, { token, round: 2, move: '0x' });
    clock.advance(10_000);
    assert.deepEqual(matches.view(id).match.timeouts, [0, 0]);
  });

  it('认输：NPC 直接赢，之后不能再盖牌', async () => {
    const { clock, matches } = setup();
    const { id, token } = await matches.create({ deck: DECK, npcPreset: 'balanced' });
    await rejectsWith(() => matches.forfeit(id, { token: 'wrong' }), 403);
    matches.forfeit(id, { token });
    const { match } = matches.view(id);
    assert.equal(match.status, STATUS.FINISHED);
    assert.equal(match.endReason, END_REASON.FORFEIT);
    assert.equal(match.winner, NPC_ADDRESS);
    await rejectsWith(() => matches.commit(id, { token, round: 1, move: '0x' }), 409);
    assert.equal(clock.pending(), 0);
  });

  it('一直出牌打到分出胜负：按规则结束，计时器都停了；打完 30 分钟后被清掉', async () => {
    const { clock, matches } = setup();
    const { id, token } = await matches.create({ deck: DECK, npcPreset: 'balanced' });

    for (let i = 0; i < 40 && matches.view(id).match.status === STATUS.ACTIVE; i += 1) {
      const { match } = matches.view(id);
      // 每回合挑一张还有原生值的牌全力进攻（Mana 不够时这手不合法，按没行动算）
      const slot = match.state.players[0].slots.findIndex((item) => item.pointsLeft > 0);
      const plays = slot >= 0 ? [play(slot, { attack: match.state.players[0].slots[slot].pointsLeft })] : [];
      matches.commit(id, { token, round: match.round, move: encodeMove(plays) });
      clock.advance(10_000);
    }

    const { match, log } = matches.view(id);
    assert.equal(match.status, STATUS.FINISHED);
    assert.equal(match.endReason, END_REASON.RULES);
    assert.ok(log.length >= 1 && log.at(-1).result.outcome !== 0);
    assert.equal(clock.pending(), 0);

    clock.advance(31 * 60 * 1000);
    assert.equal(matches.sweep(), 1);
    await rejectsWith(() => matches.view(id), 404);
  });
});

describe('训练局：接口', () => {
  let base;
  let server;
  let clock;

  before(async () => {
    const setupResult = setup();
    clock = setupResult.clock;
    const app = createApp({ config: { corsOrigins: [] }, reader: fakeReader(), matches: setupResult.matches });

    server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });

    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((resolve) => { server.close(resolve); }));

  /** 发一个 JSON 请求，返回 { status, body } */
  const request = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });

    return { status: res.status, body: await res.json() };
  };

  it('预设、开局、读对局、盖牌、认输都能用，错误按状态码返回中文说明', async () => {
    const presets = await request('GET', '/api/training/presets');
    assert.equal(presets.status, 200);
    assert.equal(presets.body.presets[0].name, '均衡');

    const created = await request('POST', '/api/training/matches', { deck: DECK, npcPreset: 'element-4' });
    assert.equal(created.status, 201);
    const { id, token } = created.body;

    const read = await request('GET', `/api/training/matches/${id}`);
    assert.equal(read.status, 200);
    assert.equal(read.body.match.round, 1);

    const wrong = await request('POST', `/api/training/matches/${id}/commit`, { token: 'x', round: 1, move: '0x' });
    assert.equal(wrong.status, 403);
    assert.match(wrong.body.error, /钥匙/);

    const committed = await request('POST', `/api/training/matches/${id}/commit`, { token, round: 1, move: '0x' });
    assert.deepEqual(committed, { status: 200, body: { ok: true } });
    clock.advance(10_000);
    assert.equal((await request('GET', `/api/training/matches/${id}`)).body.match.round, 2);

    const forfeited = await request('POST', `/api/training/matches/${id}/forfeit`, { token });
    assert.equal(forfeited.status, 200);
    assert.equal((await request('GET', `/api/training/matches/${id}`)).body.match.status, STATUS.FINISHED);

    const missing = await request('GET', '/api/training/matches/12345');
    assert.equal(missing.status, 404);
    const badDeck = await request('POST', '/api/training/matches', { deck: [1], npcPreset: 'balanced' });
    assert.equal(badDeck.status, 400);
  });
});
