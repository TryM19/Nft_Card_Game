import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { getAddress } from 'viem';

import AvaxGodsCardsModule from '../ignition/modules/AvaxGodsCards.js';

//* 端到端：用部署模块部署，再按管理后台和玩家以后的调用顺序走一遍，
//* 确认模块参数、注册、铸造、转让开关、管理员交接都对。
describe('AvaxGodsCards Ignition 模块', async function () {
  const { ignition, viem } = await network.create();
  const [admin, player, other] = await viem.getWalletClients();
  const cid = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';

  it('默认把管理员给部署账户，转让默认关闭', async function () {
    const { cards } = await ignition.deploy(AvaxGodsCardsModule);

    assert.equal(await cards.read.owner(), getAddress(admin.account.address));
    assert.equal(await cards.read.transfersEnabled(), false);
  });

  it('可以用参数把管理员交给别的地址', async function () {
    const { cards } = await ignition.deploy(AvaxGodsCardsModule, {
      parameters: { AvaxGodsCardsModule: { admin: other.account.address } },
    });

    assert.equal(await cards.read.owner(), getAddress(other.account.address));
  });

  it('注册 → 建卡种 → 铸造 → 打开转让后互转', async function () {
    const { cards } = await ignition.deploy(AvaxGodsCardsModule);

    await cards.write.registerPlayer(['玩家一'], { account: player.account });
    await cards.write.registerPlayer(['玩家二'], { account: other.account });

    await cards.write.addElement(['火']);
    await cards.write.addSkill(['烈焰', '攻击时额外造成伤害']);

    await viem.assertions.emitWithArgs(
      cards.write.createCardType(['火凤凰', 1, 10, [1], 1000n, cid]),
      cards,
      'URI',
      [`ipfs://${cid}`, 1n],
    );

    await cards.write.mint([player.account.address, 1n, 2n]);
    assert.equal(await cards.read.balanceOf([player.account.address, 1n]), 2n);

    await viem.assertions.revertWithCustomErrorWithArgs(
      cards.write.mint([player.account.address, 1n, 1n], { account: player.account }),
      cards,
      'OwnableUnauthorizedAccount',
      [getAddress(player.account.address)],
    );

    // 玩家一把 1 张卡转给玩家二（先在转让关闭时试，打开后再试一次）
    const transfer = () => cards.write.safeTransferFrom(
      [player.account.address, other.account.address, 1n, 1n, '0x'],
      { account: player.account },
    );

    await viem.assertions.revertWithCustomError(transfer(), cards, 'TransfersDisabled');

    await cards.write.setTransfersEnabled([true]);
    await transfer();
    assert.equal(await cards.read.balanceOf([other.account.address, 1n]), 1n);

    const card = await cards.read.getCardType([1n]);
    assert.equal(card.name, '火凤凰');
    assert.equal(card.nativePoints, 10);
    assert.equal(card.maxSupply, 1000n);
    assert.equal(await cards.read.uri([1n]), `ipfs://${cid}`);
  });

  it('管理员只能交给注册玩家，对方确认后交接', async function () {
    const { cards } = await ignition.deploy(AvaxGodsCardsModule);

    await viem.assertions.revertWithCustomErrorWithArgs(
      cards.write.transferOwnership([player.account.address]),
      cards,
      'NotRegisteredPlayer',
      [getAddress(player.account.address)],
    );

    // renounceOwnership 在合约里是 pure（永远回滚），viem 把它归到 read
    await viem.assertions.revertWithCustomError(cards.read.renounceOwnership(), cards, 'MustNameSuccessor');

    await cards.write.registerPlayer(['继任者'], { account: player.account });
    await cards.write.transferOwnership([player.account.address]);
    await cards.write.acceptOwnership({ account: player.account });

    assert.equal(await cards.read.owner(), getAddress(player.account.address));
    assert.deepEqual((await cards.read.getAllPlayers()).map((p) => p.nickname), ['继任者']);
  });
});
