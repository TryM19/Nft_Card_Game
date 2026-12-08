import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { getAddress } from 'viem';

import AvaxGodsBattleModule from '../ignition/modules/AvaxGodsBattle.js';
import CardBattleRedeployModule from '../ignition/modules/CardBattleRedeploy.js';

//* 10-30 出牌时间改 30 秒：先用 AvaxGodsBattle 模块部署一整套（相当于真链现状），再用 CardBattleRedeploy 模块
//* 在同一个卡牌合约上部署新的对战合约和规则合约，确认互相登记好、盖牌期 30 秒，而卡牌合约还没切过去（切换由脚本做）。
describe('CardBattleRedeploy Ignition 模块', async function () {
  const { ignition } = await network.create();

  it('在现有卡牌合约上部署新的对战合约、规则合约并互相登记，盖牌期 30 秒', async function () {
    const current = await ignition.deploy(AvaxGodsBattleModule);

    const { battle, rules } = await ignition.deploy(CardBattleRedeployModule, {
      parameters: { CardBattleRedeployModule: { cards: current.cards.address } },
    });

    assert.equal(await battle.read.cards(), getAddress(current.cards.address));
    assert.equal(await battle.read.rules(), getAddress(rules.address));
    assert.equal(await rules.read.cards(), getAddress(current.cards.address));
    assert.equal(await rules.read.battle(), getAddress(battle.address));
    assert.equal(await battle.read.COMMIT_WINDOW(), 30n);
    assert.equal(await battle.read.REVEAL_WINDOW(), 15n);
    assert.equal(await rules.read.configVersion(), 0n);
    assert.equal(await current.cards.read.battleContract(), getAddress(current.battle.address));
  });
});
