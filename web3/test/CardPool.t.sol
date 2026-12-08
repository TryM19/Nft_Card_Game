// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from 'forge-std/Test.sol';

import {AvaxGodsCardsV2} from '../contracts/AvaxGodsCardsV2.sol';
import {CardPool} from '../contracts/CardPool.sol';

contract CardPoolTest is Test {
  AvaxGodsCardsV2 cards;
  CardPool pool;

  address admin = makeAddr('admin');
  address alice = makeAddr('alice'); // 注册玩家
  address bob = makeAddr('bob'); // 注册玩家
  address carol = makeAddr('carol'); // 没注册

  uint256 fire; // 卡种 1：火人
  uint256 water; // 卡种 2：水灵

  string constant CID = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';

  // 每个测试前：部署卡牌合约和卡池，alice、bob 注册成玩家，管理员建两个卡种、往卡池里各投放 20 张、打开转让
  function setUp() public {
    cards = new AvaxGodsCardsV2(admin);
    pool = new CardPool(cards);

    vm.prank(alice);
    cards.registerPlayer(unicode'爱丽丝');
    vm.prank(bob);
    cards.registerPlayer('Bob');

    vm.startPrank(admin);
    cards.addElement(unicode'火');
    cards.addSkill(unicode'点火', unicode'让对手着火');
    fire = cards.createCardType(_input(unicode'火人'));
    water = cards.createCardType(_input(unicode'水灵'));
    cards.mint(address(pool), fire, 20);
    cards.mint(address(pool), water, 20);
    cards.setTransfersEnabled(true);
    vm.stopPrank();
  }

  // 默认的卡种参数：属性 火、原生值 10、技能 点火（3 次）、发行上限 100
  function _input(string memory cardName) internal pure returns (AvaxGodsCardsV2.CardTypeInput memory input) {
    input.name = cardName;
    input.elementId = 1;
    input.nativePoints = 10;
    input.skills = new AvaxGodsCardsV2.CardSkill[](1);
    input.skills[0] = AvaxGodsCardsV2.CardSkill(1, 3, 0, 2, 0);
    input.maxSupply = 100;
    input.metadataCID = CID;
  }

  // ---------------------------------------------------------------------------
  // 部署
  // ---------------------------------------------------------------------------

  // 部署后：记下卡牌合约，上限是 8，卡池自己注册成了玩家（昵称「卡池」）
  function test_DeployDefaults() public view {
    assertEq(address(pool.cards()), address(cards));
    assertEq(pool.claimLimit(), 8);
    assertEq(pool.DEFAULT_CLAIM_LIMIT(), 8);
    assertTrue(cards.isPlayer(address(pool)));
    assertEq(cards.getPlayer(address(pool)).nickname, unicode'卡池');
  }

  // 卡牌合约地址必须是合约
  function test_ConstructorRejectsNonContract() public {
    vm.expectRevert(abi.encodeWithSelector(CardPool.InvalidCardsContract.selector, carol));
    new CardPool(AvaxGodsCardsV2(carol));
  }

  // 管理员铸造给卡池就是投放，库存跟着变
  function test_AdminMintIsDrop() public {
    assertEq(cards.balanceOf(address(pool), fire), 20);

    vm.prank(admin);
    cards.mint(address(pool), fire, 5);

    assertEq(cards.balanceOf(address(pool), fire), 25);
  }

  // ---------------------------------------------------------------------------
  // 领取
  // ---------------------------------------------------------------------------

  // 领取成功：卡从卡池转到玩家手里，记账，发事件
  function test_Claim() public {
    vm.expectEmit(address(pool));
    emit CardPool.Claimed(alice, fire, 3);
    vm.prank(alice);
    pool.claim(fire, 3);

    assertEq(cards.balanceOf(alice, fire), 3);
    assertEq(cards.balanceOf(address(pool), fire), 17);
    assertEq(pool.claimedOf(alice, fire), 3);
    assertEq(pool.totalClaimed(fire), 3);
    assertEq(pool.claimedOf(alice, water), 0);
  }

  // 每人每个卡种累计最多 8 张：分几次领满 8 张可以，再领 1 张回滚；别的卡种、别的玩家不受影响
  function test_ClaimLimitIsCumulativePerCardType() public {
    vm.startPrank(alice);
    pool.claim(fire, 5);
    pool.claim(fire, 3);
    vm.expectRevert(abi.encodeWithSelector(CardPool.ExceedsClaimLimit.selector, fire, 8, 8));
    pool.claim(fire, 1);
    pool.claim(water, 8);
    vm.stopPrank();

    vm.prank(bob);
    pool.claim(fire, 8);

    assertEq(cards.balanceOf(alice, fire), 8);
    assertEq(cards.balanceOf(alice, water), 8);
    assertEq(cards.balanceOf(bob, fire), 8);
    assertEq(pool.totalClaimed(fire), 16);
  }

  // 一次领超过上限也回滚
  function test_ClaimMoreThanLimitAtOnceReverts() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(CardPool.ExceedsClaimLimit.selector, fire, 0, 8));
    pool.claim(fire, 9);
  }

  // 管理员另外铸造给玩家的卡不算进领取的张数
  function test_AdminMintToPlayerDoesNotCount() public {
    vm.prank(admin);
    cards.mint(alice, fire, 10);

    vm.prank(alice);
    pool.claim(fire, 8);

    assertEq(cards.balanceOf(alice, fire), 18);
    assertEq(pool.claimedOf(alice, fire), 8);
  }

  // 没注册的地址不能领
  function test_ClaimRequiresRegisteredPlayer() public {
    vm.prank(carol);
    vm.expectRevert(abi.encodeWithSelector(CardPool.NotRegisteredPlayer.selector, carol));
    pool.claim(fire, 1);
  }

  // 卡牌合约的转让开关关着时不能领
  function test_ClaimRequiresTransfersEnabled() public {
    vm.prank(admin);
    cards.setTransfersEnabled(false);

    vm.prank(alice);
    vm.expectRevert(CardPool.TransfersDisabled.selector);
    pool.claim(fire, 1);
  }

  // 张数不能是 0
  function test_ClaimZeroReverts() public {
    vm.prank(alice);
    vm.expectRevert(CardPool.ZeroAmount.selector);
    pool.claim(fire, 0);
  }

  // 卡池里不够就不能领；没投放过的卡种、不存在的卡种库存都是 0
  function test_ClaimNotEnoughInPool() public {
    vm.prank(admin);
    pool.setClaimLimit(100);

    vm.startPrank(alice);
    vm.expectRevert(abi.encodeWithSelector(CardPool.NotEnoughInPool.selector, fire, 20));
    pool.claim(fire, 21);
    vm.expectRevert(abi.encodeWithSelector(CardPool.NotEnoughInPool.selector, 99, 0));
    pool.claim(99, 1);
    vm.stopPrank();
  }

  // 玩家转给卡池的卡也算进库存，别人能领
  function test_PlayerTransferToPoolAddsStock() public {
    vm.prank(admin);
    cards.mint(alice, fire, 2);

    vm.prank(alice);
    cards.safeTransferFrom(alice, address(pool), fire, 2, '');

    assertEq(cards.balanceOf(address(pool), fire), 22);
  }

  // ---------------------------------------------------------------------------
  // 管理员：领取上限
  // ---------------------------------------------------------------------------

  // 管理员能改上限、发事件；改成 0 就暂停领取；改小了已经领的不收回
  function test_SetClaimLimit() public {
    vm.prank(alice);
    pool.claim(fire, 5);

    vm.expectEmit(address(pool));
    emit CardPool.ClaimLimitChanged(3);
    vm.prank(admin);
    pool.setClaimLimit(3);

    assertEq(pool.claimLimit(), 3);
    assertEq(cards.balanceOf(alice, fire), 5);

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(CardPool.ExceedsClaimLimit.selector, fire, 5, 3));
    pool.claim(fire, 1);

    vm.prank(admin);
    pool.setClaimLimit(0);

    vm.prank(bob);
    vm.expectRevert(abi.encodeWithSelector(CardPool.ExceedsClaimLimit.selector, fire, 0, 0));
    pool.claim(fire, 1);
  }

  // 只有卡牌合约的管理员能改上限
  function test_OnlyAdminCanSetClaimLimit() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(CardPool.NotAdmin.selector, alice));
    pool.setClaimLimit(10);
  }

  // 卡牌合约交接管理员以后，卡池的管理员跟着换
  function test_AdminFollowsCardsOwner() public {
    vm.prank(admin);
    cards.transferOwnership(alice);
    vm.prank(alice);
    cards.acceptOwnership();

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(CardPool.NotAdmin.selector, admin));
    pool.setClaimLimit(10);

    vm.prank(alice);
    pool.setClaimLimit(10);
    assertEq(pool.claimLimit(), 10);
  }

  // ---------------------------------------------------------------------------
  // 查询、收卡
  // ---------------------------------------------------------------------------

  // getPool 一次读完每个卡种的库存、一共被领走几张、这个玩家领了几张；传零地址时「领了几张」都是 0
  function test_GetPool() public {
    vm.prank(alice);
    pool.claim(fire, 2);
    vm.prank(bob);
    pool.claim(water, 4);

    CardPool.PoolEntry[] memory entries = pool.getPool(alice);
    assertEq(entries.length, 2);
    assertEq(entries[0].cardId, fire);
    assertEq(entries[0].available, 18);
    assertEq(entries[0].totalClaimed, 2);
    assertEq(entries[0].claimed, 2);
    assertEq(entries[1].cardId, water);
    assertEq(entries[1].available, 16);
    assertEq(entries[1].totalClaimed, 4);
    assertEq(entries[1].claimed, 0);

    entries = pool.getPool(address(0));
    assertEq(entries[0].claimed, 0);
    assertEq(entries[1].available, 16);
  }

  // 只收卡牌合约的卡：别的合约回调收卡会回滚
  function test_RejectsOtherTokens() public {
    vm.prank(carol);
    vm.expectRevert(abi.encodeWithSelector(CardPool.UnknownToken.selector, carol));
    pool.onERC1155Received(carol, carol, 1, 1, '');

    vm.prank(carol);
    vm.expectRevert(abi.encodeWithSelector(CardPool.UnknownToken.selector, carol));
    pool.onERC1155BatchReceived(carol, carol, new uint256[](0), new uint256[](0), '');
  }
}
