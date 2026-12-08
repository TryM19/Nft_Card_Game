/**
 * 读链测试（训练场第 1 步，11-06）：用假链（test/fakeChain.js）检查快照整理得对不对、规则合约版本的检查、缓存。
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createChainReader } from '../src/chain/reader.js';
import { BATTLE, CARDS, createFakeChain, RULES } from './fakeChain.js';

/** 用一条假链创建读链对象 */
const readerFor = (fake, cacheMs = 60_000) => createChainReader({ cardsAddress: CARDS, cacheMs, client: fake });

describe('读链：快照', () => {
  it('卡种、技能、属性整理成按编号查的样子', async () => {
    const snapshot = await readerFor(createFakeChain()).loadSnapshot();
    const { catalog } = snapshot;

    assert.equal(catalog.cardTypeList.length, 3);

    assert.deepEqual(catalog.cardTypes[1], {
      id: 1,
      name: '火人',
      elementId: 1,
      nativePoints: 5,
      extraPlayCost: 0,
      manaFormulaId: 0,
      skills: [{ skillId: 1, uses: 3, perRoundLimit: 0, manaCost: 2, manaRestore: 0 }],
      metadataCID: 'cid-火人',
      mintable: true,
      playable: true,
    });

    assert.equal(catalog.cardTypes[3].playable, false);
    assert.deepEqual(catalog.skills[2], { id: 2, name: '枝叶剑', description: '直接扣血' });
    assert.equal(catalog.elements[4], '水');
    assert.equal(snapshot.battleAddress, BATTLE);
    assert.equal(snapshot.timeoutLimit, 3);
  });

  it('规则数值：设置、出牌加成、技能效果、组合、克制表、相生表都按配置版本读出来', async () => {
    const fake = createFakeChain();
    const { rules } = await readerFor(fake).loadSnapshot();

    assert.equal(rules.address, RULES);
    assert.equal(rules.rulesVersion, 3);
    assert.equal(rules.configVersion, 8);
    assert.deepEqual(rules.settings, { startHp: 100, supportMax: 10, supportTotalMax: 13 });
    assert.deepEqual(rules.bonuses[2], { hp: 1, mana: -1, attack: 0, defense: 2 });
    assert.deepEqual(rules.bonuses[3], { hp: 0, mana: 0, attack: 0, defense: 0 });
    assert.deepEqual(rules.skillEffects[1], [{ kind: 2, value: 2, duration: 2 }]);
    assert.deepEqual(rules.skillEffects[3], []);
    // 只留有效果的技能组合（1-3 取消了）
    assert.deepEqual(rules.skillCombos, { '1-2': [{ kind: 7, value: 1, duration: 1 }] });

    // 两张表只留有值的格子
    assert.deepEqual(rules.counter, {
      '4-1': { attackBonus: 20, defenseCut: 15 },
      '1-2': { attackBonus: 20, defenseCut: 15 },
    });

    assert.deepEqual(rules.generation, { '3-1': 10, '1-5': 10 });
    assert.deepEqual(rules.elementCombos, { '1-3': [{ kind: 1, value: 2, duration: 0 }] });
  });

  it('v2 的规则合约也认', async () => {
    const fake = createFakeChain();
    fake.data.rulesVersion = 2;
    const { rules } = await readerFor(fake).loadSnapshot();
    assert.equal(rules.rulesVersion, 2);
  });

  it('规则合约是 v1（没有 RULES_VERSION）时报 503，写明版本', async () => {
    const fake = createFakeChain();
    fake.data.rulesVersion = null;
    await assert.rejects(readerFor(fake).loadSnapshot(), (err) => err.status === 503 && /v1/.test(err.message));
  });

  it('不认识的新版本（v4）也报 503', async () => {
    const fake = createFakeChain();
    fake.data.rulesVersion = 4;
    await assert.rejects(readerFor(fake).loadSnapshot(), (err) => err.status === 503 && /v4/.test(err.message));
  });

  it('卡牌合约没登记对战合约时报 503', async () => {
    const fake = createFakeChain();
    fake.data.battleContract = '0x0000000000000000000000000000000000000000';
    await assert.rejects(readerFor(fake).loadSnapshot(), (err) => err.status === 503);
  });
});

describe('读链：缓存', () => {
  it('缓存时间内只读一次，同时来的请求共用一次读', async () => {
    const fake = createFakeChain();
    const reader = readerFor(fake);
    const [a, b] = await Promise.all([reader.getSnapshot(), reader.getSnapshot()]);
    const c = await reader.getSnapshot();

    assert.equal(a, b);
    assert.equal(a, c);
    assert.equal(fake.calls.getAllCardTypes, 1);
  });

  it('过了缓存时间重新读', async () => {
    const fake = createFakeChain();
    const reader = readerFor(fake, 20);
    await reader.getSnapshot();
    await new Promise((resolve) => { setTimeout(resolve, 40); });
    fake.data.configVersion = 9n;
    const snapshot = await reader.getSnapshot();

    assert.equal(fake.calls.getAllCardTypes, 2);
    assert.equal(snapshot.rules.configVersion, 9);
  });

  it('读失败的不缓存，下次重读', async () => {
    const fake = createFakeChain();
    const reader = readerFor(fake);
    fake.data.rulesVersion = 4;
    await assert.rejects(reader.getSnapshot());
    fake.data.rulesVersion = 3;
    const snapshot = await reader.getSnapshot();
    assert.equal(snapshot.rules.rulesVersion, 3);
  });
});
