import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { getAddress } from 'viem';

import AvaxGodsBattleModule from '../ignition/modules/AvaxGodsBattle.js';

//* 对战改造第 5 步：用部署模块部署三个合约，确认管理员和互相登记都对（真链部署用的就是这个模块）。
describe('AvaxGodsBattle Ignition 模块', async function () {
  const { ignition, viem } = await network.create();
  const [admin] = await viem.getWalletClients();

  it('管理员是部署账户，三个合约互相登记好', async function () {
    const { cards, battle, rules } = await ignition.deploy(AvaxGodsBattleModule);

    assert.equal(await cards.read.owner(), getAddress(admin.account.address));
    assert.equal(await cards.read.battleContract(), getAddress(battle.address));
    assert.equal(await battle.read.cards(), getAddress(cards.address));
    assert.equal(await battle.read.rules(), getAddress(rules.address));
    assert.equal(await rules.read.cards(), getAddress(cards.address));
    assert.equal(await rules.read.battle(), getAddress(battle.address));
    assert.equal(await cards.read.transfersEnabled(), false);
    assert.equal(await cards.read.cardTypeCount(), 0n);
    assert.equal(await rules.read.configVersion(), 0n);
  });
});
