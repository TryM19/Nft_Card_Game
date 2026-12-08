// SPDX-License-Identifier: MIT

pragma solidity ^0.8.28;

import {Ownable} from '@openzeppelin/contracts/access/Ownable.sol';
import {Ownable2Step} from '@openzeppelin/contracts/access/Ownable2Step.sol';
import {ERC1155} from '@openzeppelin/contracts/token/ERC1155/ERC1155.sol';
import {ERC1155Supply} from '@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Supply.sol';
import {SafeCast} from '@openzeppelin/contracts/utils/math/SafeCast.sol';

/// @title AvaxGodsCards
/// @notice AVAX Gods 的卡牌 NFT（ERC-1155），以及玩家注册名单。
///
/// 卡种和副本：
///   - 一个「卡种」就是一个 token id，链上只登记一次，创建后不能改、不能删，只能停用。
///   - 玩家持有的「副本」就是这个 token id 的余额。副本在 NFT 里没有自己的状态。
///   - 卡种只记「原生值」：对局里分配到攻击和防御的总量。怎么分配、用完失效等规则属于以后的对战合约，
///     每场对局开局时每张卡的原生值都按卡种满值重新算，所以 NFT 里不用记剩多少。
///
/// 管理员（合约里叫 owner）：
///   - 只有管理员能创建属性、技能、卡种，铸造卡牌，切换停用开关和转让开关。
///   - 管理员不能直接放弃身份。要先指定一位注册玩家做继任者（transferOwnership），
///     对方确认（acceptOwnership）后才交接，原管理员同时失去全部权限。
///
/// 转让与接收：
///   - 玩家之间转让默认关闭，管理员打开后才能转。
///   - 铸造和转让的接收方都必须是注册过的玩家。
///   - 没有销毁功能，任何人都不能把卡烧掉。
///
/// 合约故意不做成可升级代理：代理可以换掉合约逻辑，那样「不可篡改」就不成立了。
contract AvaxGodsCards is ERC1155, ERC1155Supply, Ownable2Step {
  string public constant name = 'AVAX Gods Cards';
  string public constant symbol = 'AGC';

  uint256 public constant MAX_NAME_BYTES = 96; // UTF-8 下大约 32 个汉字
  uint256 public constant MAX_DESCRIPTION_BYTES = 512;
  uint256 public constant MAX_CID_BYTES = 128;
  uint256 public constant MAX_SKILLS_PER_CARD = 5;
  uint256 public constant MAX_SUPPLY_LIMIT = 1_000_000; // 每个卡种发行上限的最大值
  uint8 public constant MAX_NATIVE_POINTS = 15; // 原生值的最大值（最小是 1）

  /// @dev 卡种。除了 mintable / playable 两个开关，其它字段创建后都不能改
  struct CardType {
    string name; // 卡种名称，链上唯一（逐字节比较）
    uint32 elementId; // 属性编号，对应 getElement
    uint8 nativePoints; // 原生值：对局里可以分配到攻击和防御的总量，1 ~ 15
    uint32[] skillIds; // 技能编号，对应 getSkill；技能效果以后由对战合约按编号定义
    uint256 maxSupply; // 发行上限，1 ~ 1,000,000
    string metadataCID; // IPFS 上元数据 JSON 的 CID，uri() 返回 ipfs://<CID>
    bool mintable; // 停止铸造的开关
    bool playable; // 禁止上场的开关（给以后的对战合约读）
    uint64 createdAt;
  }

  struct Skill {
    string name;
    string description;
  }

  struct Player {
    address account;
    string nickname;
    uint64 registeredAt;
  }

  /// @notice 玩家之间能否转让卡牌。部署后是 false，管理员用 setTransfersEnabled 打开
  bool public transfersEnabled;

  // 四个列表都是「只增不改」，卡种 / 属性 / 技能的编号 = 下标 + 1，编号 0 表示「没有」
  CardType[] private _cardTypes;
  string[] private _elements;
  Skill[] private _skills;
  Player[] private _players;

  // 名称哈希 -> 编号，用来保证名称唯一
  mapping(bytes32 => uint256) private _cardIdByName;
  mapping(bytes32 => uint32) private _elementIdByName;
  mapping(bytes32 => uint32) private _skillIdByName;
  // 玩家地址 -> 在 _players 里的下标 + 1，0 = 没注册
  mapping(address => uint256) private _playerIndex;

  event PlayerRegistered(address indexed player, string nickname);
  event TransfersEnabledChanged(bool enabled);
  event ElementAdded(uint32 indexed elementId, string name);
  event SkillAdded(uint32 indexed skillId, string name, string description);
  event CardTypeCreated(
    uint256 indexed cardId,
    string name,
    uint32 elementId,
    uint8 nativePoints,
    uint32[] skillIds,
    uint256 maxSupply,
    string metadataCID
  );
  event CardTypeMintableChanged(uint256 indexed cardId, bool mintable);
  event CardTypePlayableChanged(uint256 indexed cardId, bool playable);

  error InvalidName();
  error DuplicateName(string name);
  error DescriptionTooLong();
  error AlreadyRegistered(address player);
  error NotRegisteredPlayer(address account);
  error MustNameSuccessor();
  error SuccessorIsCurrentAdmin();
  error TransfersDisabled();
  error InvalidElement(uint32 elementId);
  error InvalidSkill(uint32 skillId);
  error DuplicateSkill(uint32 skillId);
  error TooManySkills();
  error InvalidNativePoints(uint8 nativePoints);
  error InvalidMaxSupply(uint256 maxSupply);
  error InvalidMetadataCID();
  error UnknownCardType(uint256 cardId);
  error NotMintable(uint256 cardId);
  error ZeroAmount();
  error ExceedsMaxSupply(uint256 cardId, uint256 maxSupply);

  /// @notice 部署时指定管理员（可以和部署账户不同，比如硬件钱包）。转让默认关闭
  /// @param admin 管理员地址，不能是零地址
  constructor(address admin) ERC1155('') Ownable(admin) {}

  // ---------------------------------------------------------------------------
  // 玩家注册
  // ---------------------------------------------------------------------------

  /// @notice 注册成为玩家（每个地址只能注册一次）。注册后才能收到卡牌，也才能被选为新管理员
  /// @param nickname 昵称，1 ~ 96 字节（UTF-8：中文每字 3 字节，表情 4 字节）。可以用中文、符号、表情，可以和别人重名，注册后不能改
  function registerPlayer(string calldata nickname) external {
    if (_playerIndex[msg.sender] != 0) revert AlreadyRegistered(msg.sender);
    _checkName(nickname);

    _players.push(Player(msg.sender, nickname, uint64(block.timestamp)));
    _playerIndex[msg.sender] = _players.length;

    emit PlayerRegistered(msg.sender, nickname);
  }

  // ---------------------------------------------------------------------------
  // 管理员：交接与转让开关
  // ---------------------------------------------------------------------------

  /// @notice 第一步：指定继任管理员，必须是注册玩家。对方调用 acceptOwnership 后才交接。
  ///         传零地址表示取消还没被确认的交接
  function transferOwnership(address newOwner) public override onlyOwner {
    if (newOwner != address(0)) {
      if (!isPlayer(newOwner)) revert NotRegisteredPlayer(newOwner);
      if (newOwner == owner()) revert SuccessorIsCurrentAdmin();
    }
    super.transferOwnership(newOwner);
  }

  /// @notice 禁止直接放弃管理员身份：必须先用 transferOwnership 指定继任者
  function renounceOwnership() public pure override {
    revert MustNameSuccessor();
  }

  /// @notice 打开 / 关闭玩家之间的转让。管理员铸造不受这个开关影响
  function setTransfersEnabled(bool enabled) external onlyOwner {
    transfersEnabled = enabled;
    emit TransfersEnabledChanged(enabled);
  }

  // ---------------------------------------------------------------------------
  // 管理员：属性、技能、卡种
  // ---------------------------------------------------------------------------

  /// @notice 新增一个属性（比如「火」），名称不能重复，返回属性编号
  function addElement(string calldata elementName) external onlyOwner returns (uint32 elementId) {
    bytes32 key = _checkName(elementName);
    if (_elementIdByName[key] != 0) revert DuplicateName(elementName);

    _elements.push(elementName);
    elementId = SafeCast.toUint32(_elements.length);
    _elementIdByName[key] = elementId;

    emit ElementAdded(elementId, elementName);
  }

  /// @notice 新增一个技能（名称 + 说明），名称不能重复，返回技能编号。技能效果以后由对战合约按编号定义
  function addSkill(string calldata skillName, string calldata description) external onlyOwner returns (uint32 skillId) {
    bytes32 key = _checkName(skillName);
    if (_skillIdByName[key] != 0) revert DuplicateName(skillName);
    if (bytes(description).length > MAX_DESCRIPTION_BYTES) revert DescriptionTooLong();

    _skills.push(Skill(skillName, description));
    skillId = SafeCast.toUint32(_skills.length);
    _skillIdByName[key] = skillId;

    emit SkillAdded(skillId, skillName, description);
  }

  /// @notice 创建卡种。创建后字段都不能改，只能用 setMintable / setPlayable 停用
  /// @param nativePoints 原生值，1 ~ 15
  /// @param skillIds 技能编号，最多 5 个，不能重复
  /// @param maxSupply 发行上限，1 ~ 1,000,000
  /// @param metadataCID IPFS 上元数据 JSON 的 CID，不带 ipfs:// 前缀
  function createCardType(
    string calldata cardName,
    uint32 elementId,
    uint8 nativePoints,
    uint32[] calldata skillIds,
    uint256 maxSupply,
    string calldata metadataCID
  ) external onlyOwner returns (uint256 cardId) {
    bytes32 key = _checkName(cardName);
    if (_cardIdByName[key] != 0) revert DuplicateName(cardName);
    if (elementId == 0 || elementId > _elements.length) revert InvalidElement(elementId);
    if (nativePoints == 0 || nativePoints > MAX_NATIVE_POINTS) revert InvalidNativePoints(nativePoints);
    _checkSkills(skillIds);
    if (maxSupply == 0 || maxSupply > MAX_SUPPLY_LIMIT) revert InvalidMaxSupply(maxSupply);
    uint256 cidLength = bytes(metadataCID).length;
    if (cidLength == 0 || cidLength > MAX_CID_BYTES) revert InvalidMetadataCID();

    CardType storage card = _cardTypes.push();
    card.name = cardName;
    card.elementId = elementId;
    card.nativePoints = nativePoints;
    card.skillIds = skillIds;
    card.maxSupply = maxSupply;
    card.metadataCID = metadataCID;
    card.mintable = true;
    card.playable = true;
    card.createdAt = uint64(block.timestamp);

    cardId = _cardTypes.length;
    _cardIdByName[key] = cardId;

    emit CardTypeCreated(cardId, cardName, elementId, nativePoints, skillIds, maxSupply, metadataCID);
    emit URI(uri(cardId), cardId); // ERC-1155 标准事件，钱包和索引服务靠它知道元数据地址
  }

  /// @notice 停止铸造 / 恢复铸造。已经发出去的卡不受影响
  function setMintable(uint256 cardId, bool mintable) external onlyOwner {
    _card(cardId).mintable = mintable;
    emit CardTypeMintableChanged(cardId, mintable);
  }

  /// @notice 禁止上场 / 恢复上场。相当于让玩家手里的这种卡不能用，慎用
  function setPlayable(uint256 cardId, bool playable) external onlyOwner {
    _card(cardId).playable = playable;
    emit CardTypePlayableChanged(cardId, playable);
  }

  // ---------------------------------------------------------------------------
  // 管理员：铸造
  // ---------------------------------------------------------------------------

  /// @notice 给注册玩家 to 铸造 amount 张 cardId 卡牌。卡种要允许铸造，数量不能为 0，不能超过发行上限
  function mint(address to, uint256 cardId, uint256 amount) external onlyOwner {
    _checkMintable(cardId, amount);
    _mint(to, cardId, amount, '');
  }

  /// @notice 一次给注册玩家 to 铸造多种卡牌，cardIds 和 amounts 一一对应
  function mintBatch(address to, uint256[] calldata cardIds, uint256[] calldata amounts) external onlyOwner {
    if (cardIds.length != amounts.length) revert ERC1155InvalidArrayLength(cardIds.length, amounts.length);
    for (uint256 i = 0; i < cardIds.length; i++) {
      _checkMintable(cardIds[i], amounts[i]);
    }
    _mintBatch(to, cardIds, amounts, '');
  }

  // ---------------------------------------------------------------------------
  // 查询：玩家
  // ---------------------------------------------------------------------------

  /// @notice 判断地址是否注册过玩家
  function isPlayer(address account) public view returns (bool) {
    return _playerIndex[account] != 0;
  }

  /// @notice 读取一个玩家的注册信息，没注册会回滚
  function getPlayer(address account) external view returns (Player memory) {
    uint256 index = _playerIndex[account];
    if (index == 0) revert NotRegisteredPlayer(account);
    return _players[index - 1];
  }

  /// @notice 注册玩家的数量
  function playerCount() external view returns (uint256) {
    return _players.length;
  }

  /// @notice 读取全部注册玩家（按注册先后），管理员选继任者时用
  function getAllPlayers() external view returns (Player[] memory) {
    return _players;
  }

  // ---------------------------------------------------------------------------
  // 查询：卡种、属性、技能
  // ---------------------------------------------------------------------------

  /// @notice 已创建的卡种数量（卡种编号是 1 ~ 这个数）
  function cardTypeCount() external view returns (uint256) {
    return _cardTypes.length;
  }

  /// @notice 判断卡种编号是否存在
  function cardTypeExists(uint256 cardId) public view returns (bool) {
    return cardId != 0 && cardId <= _cardTypes.length;
  }

  /// @notice 读取一个卡种的全部字段，不存在会回滚
  function getCardType(uint256 cardId) external view returns (CardType memory) {
    return _card(cardId);
  }

  /// @notice 读取全部卡种，数组下标 + 1 就是卡种编号
  function getAllCardTypes() external view returns (CardType[] memory) {
    return _cardTypes;
  }

  /// @notice 按名称查卡种编号
  /// @return 卡种编号，没有这个名称时返回 0
  function cardIdByName(string calldata cardName) external view returns (uint256) {
    return _cardIdByName[keccak256(bytes(cardName))];
  }

  /// @notice 给以后的对战合约用：卡种存在而且允许上场
  function isPlayable(uint256 cardId) external view returns (bool) {
    return cardTypeExists(cardId) && _cardTypes[cardId - 1].playable;
  }

  /// @notice 属性数量（属性编号是 1 ~ 这个数）
  function elementCount() external view returns (uint256) {
    return _elements.length;
  }

  /// @notice 按编号读取属性名称，不存在会回滚
  function getElement(uint32 elementId) external view returns (string memory) {
    if (elementId == 0 || elementId > _elements.length) revert InvalidElement(elementId);
    return _elements[elementId - 1];
  }

  /// @notice 读取全部属性名称，下标 + 1 就是属性编号
  function getAllElements() external view returns (string[] memory) {
    return _elements;
  }

  /// @notice 技能数量（技能编号是 1 ~ 这个数）
  function skillCount() external view returns (uint256) {
    return _skills.length;
  }

  /// @notice 按编号读取技能，不存在会回滚
  function getSkill(uint32 skillId) external view returns (Skill memory) {
    if (skillId == 0 || skillId > _skills.length) revert InvalidSkill(skillId);
    return _skills[skillId - 1];
  }

  /// @notice 读取全部技能，下标 + 1 就是技能编号
  function getAllSkills() external view returns (Skill[] memory) {
    return _skills;
  }

  /// @notice ERC-1155 元数据地址：ipfs://<CID>。CID 是内容哈希，换了内容地址就变
  function uri(uint256 cardId) public view override returns (string memory) {
    return string.concat('ipfs://', _card(cardId).metadataCID);
  }

  // ---------------------------------------------------------------------------
  // 内部
  // ---------------------------------------------------------------------------

  /// @dev 按编号取卡种的存储引用，不存在就回滚 UnknownCardType
  function _card(uint256 cardId) private view returns (CardType storage) {
    if (!cardTypeExists(cardId)) revert UnknownCardType(cardId);
    return _cardTypes[cardId - 1];
  }

  /// @dev 检查名称（卡种、属性、技能、昵称）不为空、不超过 96 字节；返回名称哈希，用来查重
  function _checkName(string calldata value) private pure returns (bytes32) {
    uint256 length = bytes(value).length;
    if (length == 0 || length > MAX_NAME_BYTES) revert InvalidName();
    return keccak256(bytes(value));
  }

  /// @dev 检查技能列表：最多 5 个、编号都存在、不能重复
  function _checkSkills(uint32[] calldata skillIds) private view {
    if (skillIds.length > MAX_SKILLS_PER_CARD) revert TooManySkills();
    for (uint256 i = 0; i < skillIds.length; i++) {
      if (skillIds[i] == 0 || skillIds[i] > _skills.length) revert InvalidSkill(skillIds[i]);
      for (uint256 j = 0; j < i; j++) {
        if (skillIds[j] == skillIds[i]) revert DuplicateSkill(skillIds[i]);
      }
    }
  }

  /// @dev 铸造前检查：卡种存在且允许铸造、数量大于 0（接收方和发行上限在 _update 里查）
  function _checkMintable(uint256 cardId, uint256 amount) private view {
    if (!_card(cardId).mintable) revert NotMintable(cardId);
    if (amount == 0) revert ZeroAmount();
  }

  /// @dev 所有铸造和转让都会经过这里，统一检查：
  ///      1. 接收方必须是注册玩家
  ///      2. 玩家之间转让要等管理员打开开关
  ///      3. 铸造后的总量不能超过发行上限（铸完再看总量，同一批里重复出现同一个卡种也能算对）
  function _update(
    address from,
    address to,
    uint256[] memory ids,
    uint256[] memory values
  ) internal override(ERC1155, ERC1155Supply) {
    if (to != address(0) && !isPlayer(to)) revert NotRegisteredPlayer(to);
    if (from != address(0) && to != address(0) && !transfersEnabled) revert TransfersDisabled();

    super._update(from, to, ids, values);

    if (from == address(0)) {
      for (uint256 i = 0; i < ids.length; i++) {
        uint256 maxSupply = _cardTypes[ids[i] - 1].maxSupply;
        if (totalSupply(ids[i]) > maxSupply) revert ExceedsMaxSupply(ids[i], maxSupply);
      }
    }
  }
}
