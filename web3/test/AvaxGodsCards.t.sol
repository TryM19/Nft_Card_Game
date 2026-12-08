// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from 'forge-std/Test.sol';
import {Ownable} from '@openzeppelin/contracts/access/Ownable.sol';
import {IERC1155Errors} from '@openzeppelin/contracts/interfaces/draft-IERC6093.sol';

import {AvaxGodsCards} from '../contracts/AvaxGodsCards.sol';

contract AvaxGodsCardsTest is Test {
  AvaxGodsCards cards;

  address admin = makeAddr('admin');
  address alice = makeAddr('alice'); // 注册玩家
  address bob = makeAddr('bob'); // 注册玩家
  address carol = makeAddr('carol'); // 没注册

  string constant CID = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';

  // 每个测试前：部署合约，alice、bob 注册成玩家，管理员加两个属性（火、水）和两个技能（烈焰、护盾）
  function setUp() public {
    cards = new AvaxGodsCards(admin);

    vm.prank(alice);
    cards.registerPlayer(unicode'爱丽丝');
    vm.prank(bob);
    cards.registerPlayer('Bob');

    vm.startPrank(admin);
    cards.addElement(unicode'火');
    cards.addElement(unicode'水');
    cards.addSkill(unicode'烈焰', unicode'攻击时额外造成伤害');
    cards.addSkill(unicode'护盾', unicode'防御时减少伤害');
    vm.stopPrank();
  }

  // 用默认参数创建一张卡种（属性 火、原生值 10、技能 烈焰），返回编号
  function _create(string memory cardName, uint256 maxSupply) internal returns (uint256) {
    vm.prank(admin);
    return cards.createCardType(cardName, 1, 10, _skills(1), maxSupply, CID);
  }

  // 生成技能编号数组 [1, 2, ..., count]
  function _skills(uint256 count) internal pure returns (uint32[] memory skillIds) {
    skillIds = new uint32[](count);
    for (uint256 i = 0; i < count; i++) skillIds[i] = uint32(i + 1);
  }

  // 拼出「不是管理员」的回滚数据，给 vm.expectRevert 用
  function _notAdmin(address account) internal pure returns (bytes memory) {
    return abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, account);
  }

  // 生成只有一个元素的 uint256 数组，给 mintBatch 用
  function _one(uint256 value) internal pure returns (uint256[] memory list) {
    list = new uint256[](1);
    list[0] = value;
  }

  // ---------------------------------------------------------------------------
  // 部署
  // ---------------------------------------------------------------------------

  // 部署后管理员是传入的地址，玩家之间转让默认关闭
  function test_DeployDefaults() public view {
    assertEq(cards.owner(), admin);
    assertFalse(cards.transfersEnabled());
    assertEq(cards.MAX_SKILLS_PER_CARD(), 5);
    assertEq(cards.MAX_SUPPLY_LIMIT(), 1_000_000);
    assertEq(cards.MAX_NATIVE_POINTS(), 15);
  }

  // 管理员地址不能是零地址
  function test_ConstructorRejectsZeroAdmin() public {
    vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
    new AvaxGodsCards(address(0));
  }

  // 合约声明支持 ERC-1155 和 ERC-1155 元数据扩展接口
  function test_SupportsErc1155() public view {
    assertTrue(cards.supportsInterface(0xd9b67a26)); // IERC1155
    assertTrue(cards.supportsInterface(0x0e89341c)); // IERC1155MetadataURI
  }

  // ---------------------------------------------------------------------------
  // 玩家注册
  // ---------------------------------------------------------------------------

  // 注册后能查到昵称和注册时间，名单按注册先后排列
  function test_RegisterPlayer() public {
    assertTrue(cards.isPlayer(alice));
    assertFalse(cards.isPlayer(carol));
    assertEq(cards.playerCount(), 2);

    vm.expectEmit(address(cards));
    emit AvaxGodsCards.PlayerRegistered(carol, 'Carol');
    vm.prank(carol);
    cards.registerPlayer('Carol');

    AvaxGodsCards.Player memory player = cards.getPlayer(carol);
    assertEq(player.account, carol);
    assertEq(player.nickname, 'Carol');
    assertEq(player.registeredAt, block.timestamp);
    assertEq(cards.getAllPlayers()[2].account, carol);
  }

  // 同一个地址不能注册两次；昵称可以和别人重名
  function test_RegisterOnlyOnceButNicknameCanRepeat() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.AlreadyRegistered.selector, alice));
    cards.registerPlayer('Again');

    vm.prank(carol);
    cards.registerPlayer('Bob');
    assertTrue(cards.isPlayer(carol));
  }

  // 昵称可以用中文、特殊符号和表情；96 字节以内都行（32 个汉字正好 96 字节）
  function test_NicknameAllowsChineseSymbolsAndEmoji() public {
    string memory fancy = unicode'龙王·★无敌★ #1 @AVAX 🐉';
    vm.prank(carol);
    cards.registerPlayer(fancy);
    assertEq(cards.getPlayer(carol).nickname, fancy);

    address dave = makeAddr('dave');
    string memory longest = unicode'一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二'; // 32 个汉字
    assertEq(bytes(longest).length, 96);
    vm.prank(dave);
    cards.registerPlayer(longest);
    assertEq(cards.getPlayer(dave).nickname, longest);

    address erin = makeAddr('erin');
    vm.prank(erin);
    vm.expectRevert(AvaxGodsCards.InvalidName.selector);
    cards.registerPlayer(string.concat(longest, unicode'三')); // 33 个汉字 = 99 字节
  }

  // 昵称为空或超过 96 字节会被拒绝；查没注册的地址会回滚
  function test_RegisterRejectsBadNicknameAndUnknownLookup() public {
    vm.startPrank(carol);
    vm.expectRevert(AvaxGodsCards.InvalidName.selector);
    cards.registerPlayer('');
    vm.expectRevert(AvaxGodsCards.InvalidName.selector);
    cards.registerPlayer(string(new bytes(97)));
    vm.stopPrank();

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.NotRegisteredPlayer.selector, carol));
    cards.getPlayer(carol);
  }

  // ---------------------------------------------------------------------------
  // 管理员交接
  // ---------------------------------------------------------------------------

  // 指定注册玩家做继任者，对方确认后交接：新管理员有权限，原管理员没有了
  function test_AdminHandoverToRegisteredPlayer() public {
    vm.prank(admin);
    cards.transferOwnership(alice);
    assertEq(cards.pendingOwner(), alice);
    assertEq(cards.owner(), admin); // 对方确认前还是原管理员

    vm.prank(alice);
    cards.acceptOwnership();
    assertEq(cards.owner(), alice);
    assertEq(cards.pendingOwner(), address(0));

    vm.prank(admin);
    vm.expectRevert(_notAdmin(admin));
    cards.addElement(unicode'雷');

    vm.prank(alice);
    cards.addElement(unicode'雷');
    assertEq(cards.elementCount(), 3);
  }

  // 继任者必须是注册玩家，也不能是现任管理员自己
  function test_SuccessorMustBeAnotherRegisteredPlayer() public {
    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.NotRegisteredPlayer.selector, carol));
    cards.transferOwnership(carol);

    vm.prank(admin);
    cards.registerPlayer(unicode'管理员');
    vm.prank(admin);
    vm.expectRevert(AvaxGodsCards.SuccessorIsCurrentAdmin.selector);
    cards.transferOwnership(admin);
  }

  // 不能直接放弃管理员身份
  function test_RenounceIsDisabled() public {
    vm.prank(admin);
    vm.expectRevert(AvaxGodsCards.MustNameSuccessor.selector);
    cards.renounceOwnership();
    assertEq(cards.owner(), admin);
  }

  // 传零地址取消还没确认的交接；被指定的人之外，谁也不能确认
  function test_CancelHandoverAndOnlyPendingCanAccept() public {
    vm.prank(admin);
    cards.transferOwnership(alice);

    vm.prank(bob);
    vm.expectRevert(_notAdmin(bob));
    cards.acceptOwnership();

    vm.prank(admin);
    cards.transferOwnership(address(0));
    assertEq(cards.pendingOwner(), address(0));

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.acceptOwnership();
  }

  // 只有管理员能发起交接
  function test_OnlyAdminCanStartHandover() public {
    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.transferOwnership(bob);
  }

  // ---------------------------------------------------------------------------
  // 属性和技能
  // ---------------------------------------------------------------------------

  // 属性和技能能按编号读到，也能整列读出
  function test_ElementsAndSkillsAreListed() public view {
    assertEq(cards.elementCount(), 2);
    assertEq(cards.getElement(2), unicode'水');
    assertEq(cards.getAllElements()[0], unicode'火');
    assertEq(cards.skillCount(), 2);
    assertEq(cards.getSkill(1).name, unicode'烈焰');
    assertEq(cards.getAllSkills()[1].description, unicode'防御时减少伤害');
  }

  // 普通玩家不能加属性、技能
  function test_OnlyAdminCanAddElementOrSkill() public {
    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.addElement(unicode'雷');

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.addSkill(unicode'闪电', '');
  }

  // 属性、技能名称不能重复；名称为空、超长，技能说明超长都会被拒绝
  function test_ElementAndSkillValidation() public {
    vm.startPrank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.DuplicateName.selector, unicode'火'));
    cards.addElement(unicode'火');

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.DuplicateName.selector, unicode'护盾'));
    cards.addSkill(unicode'护盾', '');

    vm.expectRevert(AvaxGodsCards.InvalidName.selector);
    cards.addElement('');

    vm.expectRevert(AvaxGodsCards.InvalidName.selector);
    cards.addElement(string(new bytes(97)));

    vm.expectRevert(AvaxGodsCards.DescriptionTooLong.selector);
    cards.addSkill(unicode'长说明', string(new bytes(513)));

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidElement.selector, uint32(3)));
    cards.getElement(3);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidSkill.selector, uint32(0)));
    cards.getSkill(0);
    vm.stopPrank();
  }

  // ---------------------------------------------------------------------------
  // 创建卡种
  // ---------------------------------------------------------------------------

  // 创建卡种后各字段按传入的值保存，uri 是 ipfs://<CID>
  function test_CreateCardTypeStoresFixedData() public {
    uint256 id = _create(unicode'火凤凰', 500);

    assertEq(id, 1);
    assertEq(cards.cardTypeCount(), 1);
    assertEq(cards.cardIdByName(unicode'火凤凰'), 1);
    assertEq(cards.cardIdByName(unicode'不存在'), 0);

    AvaxGodsCards.CardType memory card = cards.getCardType(1);
    assertEq(card.name, unicode'火凤凰');
    assertEq(card.elementId, 1);
    assertEq(card.nativePoints, 10);
    assertEq(card.skillIds.length, 1);
    assertEq(card.skillIds[0], 1);
    assertEq(card.maxSupply, 500);
    assertEq(card.metadataCID, CID);
    assertTrue(card.mintable);
    assertTrue(card.playable);
    assertEq(card.createdAt, block.timestamp);

    assertEq(cards.uri(1), string.concat('ipfs://', CID));
    assertEq(cards.getAllCardTypes().length, 1);
  }

  // 创建卡种会发 CardTypeCreated 和 ERC-1155 的 URI 事件
  function test_CreateCardTypeEmitsEvents() public {
    uint32[] memory skillIds = _skills(2);

    vm.expectEmit(address(cards));
    emit AvaxGodsCards.CardTypeCreated(1, unicode'水灵', 2, 12, skillIds, 100, CID);
    vm.expectEmit(address(cards));
    emit IERC1155MetadataURIEvents.URI(string.concat('ipfs://', CID), 1);

    vm.prank(admin);
    cards.createCardType(unicode'水灵', 2, 12, skillIds, 100, CID);
  }

  // 普通玩家不能创建卡种
  function test_OnlyAdminCanCreateCardType() public {
    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.createCardType(unicode'偷偷建的卡', 1, 10, _skills(0), 100, CID);
  }

  // 卡种名称不能重复；按字节比较，大小写不同就不算重名
  function test_CardNamesAreUniqueByBytes() public {
    _create('Fire', 100);

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.DuplicateName.selector, 'Fire'));
    cards.createCardType('Fire', 2, 10, _skills(0), 100, CID);

    assertEq(_create('fire', 100), 2);
  }

  // 属性编号、原生值、技能列表、发行上限、元数据 CID 不合法时都会被拒绝，而且不会建出任何卡种
  function test_CreateCardTypeValidatesInput() public {
    uint32[] memory none = _skills(0);
    vm.startPrank(admin);

    vm.expectRevert(AvaxGodsCards.InvalidName.selector);
    cards.createCardType('', 1, 10, none, 100, CID);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidElement.selector, uint32(0)));
    cards.createCardType('A', 0, 10, none, 100, CID);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidElement.selector, uint32(3)));
    cards.createCardType('A', 3, 10, none, 100, CID);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidNativePoints.selector, uint8(0)));
    cards.createCardType('A', 1, 0, none, 100, CID);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidNativePoints.selector, uint8(16)));
    cards.createCardType('A', 1, 16, none, 100, CID);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidSkill.selector, uint32(3)));
    cards.createCardType('A', 1, 10, _skills(3), 100, CID);

    uint32[] memory repeated = new uint32[](2);
    repeated[0] = 2;
    repeated[1] = 2;
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.DuplicateSkill.selector, uint32(2)));
    cards.createCardType('A', 1, 10, repeated, 100, CID);

    vm.expectRevert(AvaxGodsCards.TooManySkills.selector);
    cards.createCardType('A', 1, 10, new uint32[](6), 100, CID);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidMaxSupply.selector, 0));
    cards.createCardType('A', 1, 10, none, 0, CID);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidMaxSupply.selector, 1_000_001));
    cards.createCardType('A', 1, 10, none, 1_000_001, CID);

    vm.expectRevert(AvaxGodsCards.InvalidMetadataCID.selector);
    cards.createCardType('A', 1, 10, none, 100, '');

    vm.expectRevert(AvaxGodsCards.InvalidMetadataCID.selector);
    cards.createCardType('A', 1, 10, none, 100, string(new bytes(129)));

    vm.stopPrank();
    assertEq(cards.cardTypeCount(), 0);
  }

  // 边界值可以通过：原生值 15、5 个技能、发行上限 1,000,000
  function test_CreateCardTypeAcceptsLimits() public {
    vm.startPrank(admin);
    for (uint256 i = 3; i <= 5; i++) cards.addSkill(string.concat('skill', vm.toString(i)), '');
    uint256 id = cards.createCardType(unicode'满配', 1, 15, _skills(5), 1_000_000, CID);
    vm.stopPrank();

    assertEq(cards.getCardType(id).nativePoints, 15);
    assertEq(cards.getCardType(id).skillIds.length, 5);
    assertEq(cards.getCardType(id).maxSupply, 1_000_000);
  }

  // 随机输入：原生值 1 ~ 15 能建卡种，0 和 16 以上都被拒绝
  function testFuzz_NativePointsRange(uint8 points) public {
    vm.prank(admin);
    if (points == 0 || points > 15) {
      vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.InvalidNativePoints.selector, points));
      cards.createCardType(unicode'随机', 1, points, _skills(0), 100, CID);
    } else {
      uint256 id = cards.createCardType(unicode'随机', 1, points, _skills(0), 100, CID);
      assertEq(cards.getCardType(id).nativePoints, points);
    }
  }

  // 查询不存在的卡种会回滚；编号 0 永远不存在
  function test_UnknownCardTypeReverts() public {
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.UnknownCardType.selector, 1));
    cards.getCardType(1);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.UnknownCardType.selector, 0));
    cards.uri(0);

    assertFalse(cards.cardTypeExists(0));
    assertFalse(cards.isPlayable(1));
  }

  // ---------------------------------------------------------------------------
  // 停用开关
  // ---------------------------------------------------------------------------

  // 停止铸造后不能再铸造，恢复后又可以
  function test_DisableAndReEnableMinting() public {
    uint256 id = _create(unicode'火凤凰', 100);

    vm.expectEmit(address(cards));
    emit AvaxGodsCards.CardTypeMintableChanged(id, false);
    vm.prank(admin);
    cards.setMintable(id, false);
    assertFalse(cards.getCardType(id).mintable);

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.NotMintable.selector, id));
    cards.mint(alice, id, 1);

    vm.prank(admin);
    cards.setMintable(id, true);
    vm.prank(admin);
    cards.mint(alice, id, 1);
    assertEq(cards.balanceOf(alice, id), 1);
  }

  // 禁止上场 / 恢复上场会改变 isPlayable，并发事件
  function test_DisableAndReEnablePlaying() public {
    uint256 id = _create(unicode'火凤凰', 100);
    assertTrue(cards.isPlayable(id));

    vm.expectEmit(address(cards));
    emit AvaxGodsCards.CardTypePlayableChanged(id, false);
    vm.prank(admin);
    cards.setPlayable(id, false);
    assertFalse(cards.isPlayable(id));

    vm.prank(admin);
    cards.setPlayable(id, true);
    assertTrue(cards.isPlayable(id));
  }

  // 普通玩家不能切换停用开关
  function test_OnlyAdminCanToggleCardSwitches() public {
    uint256 id = _create(unicode'火凤凰', 100);

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.setMintable(id, false);

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.setPlayable(id, false);
  }

  // ---------------------------------------------------------------------------
  // 铸造
  // ---------------------------------------------------------------------------

  // 管理员可以给同一个玩家铸造同一卡种的多张副本
  function test_AdminMintsMultipleCopiesToPlayer() public {
    uint256 phoenix = _create(unicode'火凤凰', 100);
    uint256 spirit = _create(unicode'水灵', 100);

    vm.startPrank(admin);
    cards.mint(alice, phoenix, 3);
    cards.mint(alice, spirit, 1);
    vm.stopPrank();

    assertEq(cards.balanceOf(alice, phoenix), 3);
    assertEq(cards.balanceOf(alice, spirit), 1);
    assertEq(cards.totalSupply(phoenix), 3);
  }

  // 只能铸造给注册玩家；零地址在 OpenZeppelin 的 _mint 里就被拦下
  function test_MintOnlyToRegisteredPlayers() public {
    uint256 id = _create(unicode'火凤凰', 100);

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.NotRegisteredPlayer.selector, carol));
    cards.mint(carol, id, 1);

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(IERC1155Errors.ERC1155InvalidReceiver.selector, address(0)));
    cards.mint(address(0), id, 1);
  }

  // 普通玩家调用 mint、mintBatch 都会被拒绝
  function test_PlayerCannotMint() public {
    uint256 id = _create(unicode'火凤凰', 100);

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.mint(alice, id, 1);

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.mintBatch(alice, _one(id), _one(1));
  }

  // 数量为 0、卡种不存在都会被拒绝
  function test_MintRejectsZeroAmountAndUnknownCard() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.startPrank(admin);

    vm.expectRevert(AvaxGodsCards.ZeroAmount.selector);
    cards.mint(alice, id, 0);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.UnknownCardType.selector, 2));
    cards.mint(alice, 2, 1);

    vm.stopPrank();
  }

  // 铸满发行上限后不能再铸造
  function test_MaxSupplyIsEnforced() public {
    uint256 id = _create(unicode'限量卡', 3);

    vm.startPrank(admin);
    cards.mint(alice, id, 2);
    cards.mint(bob, id, 1);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.ExceedsMaxSupply.selector, id, 3));
    cards.mint(alice, id, 1);
    vm.stopPrank();

    assertEq(cards.totalSupply(id), 3);
  }

  // 同一批里重复写同一卡种，也按合计数量检查发行上限
  function test_MaxSupplyCountsRepeatedIdsInOneBatch() public {
    uint256 id = _create(unicode'限量卡', 3);

    uint256[] memory ids = new uint256[](2);
    uint256[] memory amounts = new uint256[](2);
    ids[0] = id;
    ids[1] = id;
    amounts[0] = 2;
    amounts[1] = 2;

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.ExceedsMaxSupply.selector, id, 3));
    cards.mintBatch(alice, ids, amounts);
  }

  // 批量铸造多种卡牌；两个数组长度不一致会被拒绝
  function test_MintBatch() public {
    uint256 phoenix = _create(unicode'火凤凰', 100);
    uint256 spirit = _create(unicode'水灵', 100);

    uint256[] memory ids = new uint256[](2);
    uint256[] memory amounts = new uint256[](2);
    ids[0] = phoenix;
    ids[1] = spirit;
    amounts[0] = 2;
    amounts[1] = 5;

    vm.prank(admin);
    cards.mintBatch(alice, ids, amounts);
    assertEq(cards.balanceOf(alice, phoenix), 2);
    assertEq(cards.balanceOf(alice, spirit), 5);

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(IERC1155Errors.ERC1155InvalidArrayLength.selector, 2, 1));
    cards.mintBatch(alice, ids, _one(1));
  }

  // 随机输入：不超过发行上限的任意数量都能铸造
  function testFuzz_MintUpToMaxSupply(uint256 amount) public {
    amount = bound(amount, 1, 1_000_000);
    uint256 id = _create(unicode'火凤凰', 1_000_000);

    vm.prank(admin);
    cards.mint(alice, id, amount);
    assertEq(cards.balanceOf(alice, id), amount);
  }

  // ---------------------------------------------------------------------------
  // 转让
  // ---------------------------------------------------------------------------

  // 转让默认关闭：玩家之间不能转卡
  function test_TransfersDisabledByDefault() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.prank(admin);
    cards.mint(alice, id, 2);

    vm.prank(alice);
    vm.expectRevert(AvaxGodsCards.TransfersDisabled.selector);
    cards.safeTransferFrom(alice, bob, id, 1, '');

    vm.prank(alice);
    vm.expectRevert(AvaxGodsCards.TransfersDisabled.selector);
    cards.safeBatchTransferFrom(alice, bob, _one(id), _one(1), '');
  }

  // 管理员打开转让后玩家可以互转；再关上又不能转
  function test_AdminTogglesTransfers() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.prank(admin);
    cards.mint(alice, id, 2);

    vm.expectEmit(address(cards));
    emit AvaxGodsCards.TransfersEnabledChanged(true);
    vm.prank(admin);
    cards.setTransfersEnabled(true);

    vm.prank(alice);
    cards.safeTransferFrom(alice, bob, id, 1, '');
    assertEq(cards.balanceOf(alice, id), 1);
    assertEq(cards.balanceOf(bob, id), 1);

    vm.prank(admin);
    cards.setTransfersEnabled(false);
    vm.prank(bob);
    vm.expectRevert(AvaxGodsCards.TransfersDisabled.selector);
    cards.safeTransferFrom(bob, alice, id, 1, '');
  }

  // 转让打开时，接收方也必须是注册玩家
  function test_TransferOnlyToRegisteredPlayers() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.startPrank(admin);
    cards.mint(alice, id, 1);
    cards.setTransfersEnabled(true);
    vm.stopPrank();

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCards.NotRegisteredPlayer.selector, carol));
    cards.safeTransferFrom(alice, carol, id, 1, '');
  }

  // 停止铸造不影响已经发出去的卡：转让打开时照常可以转
  function test_StopMintingKeepsExistingCardsTransferable() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.startPrank(admin);
    cards.mint(alice, id, 2);
    cards.setMintable(id, false);
    cards.setTransfersEnabled(true);
    vm.stopPrank();

    vm.prank(alice);
    cards.safeTransferFrom(alice, bob, id, 1, '');
    assertEq(cards.balanceOf(bob, id), 1);
  }

  // 只有管理员能切换转让开关
  function test_OnlyAdminCanToggleTransfers() public {
    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.setTransfersEnabled(true);
  }
}

/// @dev 只为在测试里写 emit URI(...)：ERC-1155 的 URI 事件定义在接口里
interface IERC1155MetadataURIEvents {
  event URI(string value, uint256 indexed id);
}
