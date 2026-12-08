// SPDX-License-Identifier: MIT

pragma solidity ^0.8.28;

import {Ownable} from '@openzeppelin/contracts/access/Ownable.sol';
import {Ownable2Step} from '@openzeppelin/contracts/access/Ownable2Step.sol';
import {ERC1155} from '@openzeppelin/contracts/token/ERC1155/ERC1155.sol';
import {ERC1155Supply} from '@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Supply.sol';
import {SafeCast} from '@openzeppelin/contracts/utils/math/SafeCast.sol';

/// @notice 对战合约要实现的锁卡查询：玩家在对局中携带的卡，被锁住的张数
interface IBattleLock {
  /// @notice player 的 cardId 卡牌现在被对局锁住了几张（不在对局中就是 0）
  function lockedBalance(address player, uint256 cardId) external view returns (uint256);
}

/// @title AvaxGodsCardsV2
/// @notice AVAX Gods 的卡牌 NFT（ERC-1155）第二版，以及玩家注册名单。
///         对战改造（2026-10-25 起，见 docs/对战改造-进度.md）重新部署，替换 AvaxGodsCards。
///
/// 和第一版的区别：
///   - 卡种多记对战要用的、创建后不能改的数值：额外出牌消耗、Mana 回复公式（编号 + 参数），
///     以及每个技能的使用次数、每回合上限、Mana 消耗、回 Mana 点数。
///   - 管理员登记对战合约。对局中被对战合约锁住的卡，玩家之间不能转出。
///   - 去掉了 mintBatch（2026-10-22 用户定：一次只铸造一种卡）。
///
/// 和第一版一样的部分：
///   - 一个「卡种」就是一个 token id，链上只登记一次，创建后不能改、不能删，只能停用。
///     玩家持有的「副本」就是这个 token id 的余额，副本在 NFT 里没有自己的状态。
///     原生值、技能次数每场对局开局时按卡种满值重新算，所以 NFT 里不用记剩多少。
///   - 只有管理员（owner）能创建属性、技能、卡种，铸造卡牌，切换开关，登记对战合约。
///     管理员不能直接放弃身份，要先指定一位注册玩家做继任者，对方确认后才交接。
///   - 玩家之间转让默认关闭；铸造和转让的接收方都必须是注册玩家；没有销毁功能。
///   - 合约故意不做成可升级代理：代理可以换掉合约逻辑，那样「不可篡改」就不成立了。
contract AvaxGodsCardsV2 is ERC1155, ERC1155Supply, Ownable2Step {
  string public constant name = 'AVAX Gods Cards';
  string public constant symbol = 'AGC';

  uint256 public constant MAX_NAME_BYTES = 96; // UTF-8 下大约 32 个汉字
  uint256 public constant MAX_DESCRIPTION_BYTES = 512;
  uint256 public constant MAX_CID_BYTES = 128;
  uint256 public constant MAX_SKILLS_PER_CARD = 5;
  uint256 public constant MAX_SUPPLY_LIMIT = 1_000_000; // 每个卡种发行上限的最大值
  uint8 public constant MAX_NATIVE_POINTS = 15; // 原生值的最大值（最小是 1）
  uint256 public constant MAX_FORMULA_PARAMS = 4; // Mana 回复公式最多几个参数

  /// @dev 卡种上的一个技能。技能的名称和说明在技能列表里（getSkill），效果的具体数值由规则合约定；
  ///      这里是这张卡创建时写死的部分，每场对局开局时恢复满值
  struct CardSkill {
    uint32 skillId; // 技能编号，对应 getSkill
    uint8 uses; // 每场对局能用几次，至少 1
    uint8 perRoundLimit; // 一回合最多用几次，0 = 不单独限制（只受剩余次数限制），不能超过 uses
    uint8 manaCost; // 每用一次扣多少 Mana，可以是 0
    uint8 manaRestore; // 在全防御的回合主动使用时，每用一次多回几点 Mana；0 = 这个技能不回 Mana
  }

  /// @dev 卡种。除了 mintable / playable 两个开关，其它字段创建后都不能改
  struct CardType {
    string name; // 卡种名称，链上唯一（逐字节比较）
    uint32 elementId; // 属性编号，对应 getElement
    uint8 nativePoints; // 原生值：对局里可以分配到攻击和防御的总量，1 ~ 15
    uint8 extraPlayCost; // 额外出牌消耗：每次出这张牌在统一消耗之外多扣的 Mana，默认 0
    uint8 manaFormulaId; // Mana 回复公式编号，0 = 默认公式（固定值 + 回 Mana 技能的点数），其它编号由规则合约解释
    int32[] manaFormulaParams; // 回复公式的参数，默认公式没有参数
    CardSkill[] skills; // 技能，最多 5 个，技能编号不能重复
    uint256 maxSupply; // 发行上限，1 ~ 1,000,000
    string metadataCID; // IPFS 上元数据 JSON 的 CID，uri() 返回 ipfs://<CID>
    bool mintable; // 停止铸造的开关
    bool playable; // 禁止上场的开关（对战合约读）
    uint64 createdAt;
  }

  /// @dev 创建卡种时传的参数（字段太多，打包成一个结构体，免得函数参数过多）
  struct CardTypeInput {
    string name;
    uint32 elementId;
    uint8 nativePoints;
    uint8 extraPlayCost;
    uint8 manaFormulaId;
    int32[] manaFormulaParams;
    CardSkill[] skills;
    uint256 maxSupply;
    string metadataCID; // 不带 ipfs:// 前缀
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

  /// @notice 对战合约地址（管理员登记）。零地址表示没有对战合约，也就没有锁卡
  address public battleContract;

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
  event BattleContractChanged(address indexed battleContract);
  event ElementAdded(uint32 indexed elementId, string name);
  event SkillAdded(uint32 indexed skillId, string name, string description);
  event CardTypeCreated(uint256 indexed cardId, CardTypeInput card);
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
  error InvalidBattleContract(address battleContract);
  error CardsLockedInBattle(address player, uint256 cardId, uint256 locked);
  error InvalidElement(uint32 elementId);
  error InvalidSkill(uint32 skillId);
  error DuplicateSkill(uint32 skillId);
  error TooManySkills();
  error InvalidSkillUses(uint32 skillId);
  error InvalidPerRoundLimit(uint32 skillId);
  error InvalidManaFormula();
  error InvalidNativePoints(uint8 nativePoints);
  error InvalidMaxSupply(uint256 maxSupply);
  error InvalidMetadataCID();
  error UnknownCardType(uint256 cardId);
  error NotMintable(uint256 cardId);
  error ZeroAmount();
  error ExceedsMaxSupply(uint256 cardId, uint256 maxSupply);

  /// @notice 部署时指定管理员（可以和部署账户不同，比如硬件钱包）。转让默认关闭，没有对战合约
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
  // 管理员：交接、转让开关、对战合约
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

  /// @notice 登记对战合约（换新版对战合约时也用这个）。传零地址表示取消，取消后没有锁卡。
  ///         换掉对战合约时，旧合约里进行中的对局就不再锁卡了，所以要在没有进行中的对局时换
  function setBattleContract(address newBattleContract) external onlyOwner {
    if (newBattleContract != address(0) && newBattleContract.code.length == 0) {
      revert InvalidBattleContract(newBattleContract);
    }
    battleContract = newBattleContract;
    emit BattleContractChanged(newBattleContract);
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

  /// @notice 新增一个技能（名称 + 说明），名称不能重复，返回技能编号。技能效果的数值由规则合约按编号定义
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
  /// @param input 卡种的全部字段：
  ///   - nativePoints 原生值 1 ~ 15；extraPlayCost 额外出牌消耗，默认 0
  ///   - manaFormulaId 回复公式编号，0 = 默认公式（这时不能带参数）；manaFormulaParams 最多 4 个参数
  ///   - skills 最多 5 个、技能编号不能重复；每个技能的使用次数至少 1，每回合上限不能超过使用次数
  ///   - maxSupply 发行上限 1 ~ 1,000,000；metadataCID 是 IPFS 上元数据 JSON 的 CID，不带 ipfs:// 前缀
  function createCardType(CardTypeInput calldata input) external onlyOwner returns (uint256 cardId) {
    bytes32 key = _checkName(input.name);
    if (_cardIdByName[key] != 0) revert DuplicateName(input.name);
    if (input.elementId == 0 || input.elementId > _elements.length) revert InvalidElement(input.elementId);
    if (input.nativePoints == 0 || input.nativePoints > MAX_NATIVE_POINTS) revert InvalidNativePoints(input.nativePoints);
    if (input.manaFormulaParams.length > MAX_FORMULA_PARAMS) revert InvalidManaFormula();
    if (input.manaFormulaId == 0 && input.manaFormulaParams.length != 0) revert InvalidManaFormula();
    _checkSkills(input.skills);
    if (input.maxSupply == 0 || input.maxSupply > MAX_SUPPLY_LIMIT) revert InvalidMaxSupply(input.maxSupply);
    uint256 cidLength = bytes(input.metadataCID).length;
    if (cidLength == 0 || cidLength > MAX_CID_BYTES) revert InvalidMetadataCID();

    CardType storage card = _cardTypes.push();
    card.name = input.name;
    card.elementId = input.elementId;
    card.nativePoints = input.nativePoints;
    card.extraPlayCost = input.extraPlayCost;
    card.manaFormulaId = input.manaFormulaId;
    card.manaFormulaParams = input.manaFormulaParams;
    for (uint256 i = 0; i < input.skills.length; i++) {
      card.skills.push(input.skills[i]);
    }
    card.maxSupply = input.maxSupply;
    card.metadataCID = input.metadataCID;
    card.mintable = true;
    card.playable = true;
    card.createdAt = uint64(block.timestamp);

    cardId = _cardTypes.length;
    _cardIdByName[key] = cardId;

    emit CardTypeCreated(cardId, input);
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
    if (!_card(cardId).mintable) revert NotMintable(cardId);
    if (amount == 0) revert ZeroAmount();
    _mint(to, cardId, amount, '');
  }

  // ---------------------------------------------------------------------------
  // 查询：玩家、锁卡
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

  /// @notice account 的 cardId 卡牌被对局锁住了几张。没登记对战合约时是 0
  function lockedBalance(address account, uint256 cardId) public view returns (uint256) {
    if (battleContract == address(0)) return 0;
    return IBattleLock(battleContract).lockedBalance(account, cardId);
  }

  /// @notice account 的 cardId 卡牌现在能转出几张（余额减去被锁住的，不会小于 0）。不管转让开关有没有打开
  function transferableBalance(address account, uint256 cardId) external view returns (uint256) {
    uint256 balance = balanceOf(account, cardId);
    uint256 locked = lockedBalance(account, cardId);
    return balance > locked ? balance - locked : 0;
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

  /// @notice 给对战合约用：卡种存在而且允许上场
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

  /// @dev 检查卡种上的技能：最多 5 个、编号都存在、不能重复；使用次数至少 1，每回合上限不能超过使用次数
  function _checkSkills(CardSkill[] calldata skills) private view {
    if (skills.length > MAX_SKILLS_PER_CARD) revert TooManySkills();
    for (uint256 i = 0; i < skills.length; i++) {
      uint32 skillId = skills[i].skillId;
      if (skillId == 0 || skillId > _skills.length) revert InvalidSkill(skillId);
      for (uint256 j = 0; j < i; j++) {
        if (skills[j].skillId == skillId) revert DuplicateSkill(skillId);
      }
      if (skills[i].uses == 0) revert InvalidSkillUses(skillId);
      if (skills[i].perRoundLimit > skills[i].uses) revert InvalidPerRoundLimit(skillId);
    }
  }

  /// @dev 所有铸造和转让都会经过这里，统一检查：
  ///      1. 接收方必须是注册玩家
  ///      2. 玩家之间转让要等管理员打开开关
  ///      3. 铸造后的总量不能超过发行上限（铸完再看总量，同一批里重复出现同一个卡种也能算对）
  ///      4. 玩家之间转让后，转出方剩下的张数不能少于被对局锁住的张数（转完再看，批量里重复的卡种也能算对）
  function _update(
    address from,
    address to,
    uint256[] memory ids,
    uint256[] memory values
  ) internal override(ERC1155, ERC1155Supply) {
    if (to != address(0) && !isPlayer(to)) revert NotRegisteredPlayer(to);
    bool isTransfer = from != address(0) && to != address(0);
    if (isTransfer && !transfersEnabled) revert TransfersDisabled();

    super._update(from, to, ids, values);

    if (from == address(0)) {
      for (uint256 i = 0; i < ids.length; i++) {
        uint256 maxSupply = _cardTypes[ids[i] - 1].maxSupply;
        if (totalSupply(ids[i]) > maxSupply) revert ExceedsMaxSupply(ids[i], maxSupply);
      }
    }

    if (isTransfer && battleContract != address(0)) {
      for (uint256 i = 0; i < ids.length; i++) {
        uint256 locked = IBattleLock(battleContract).lockedBalance(from, ids[i]);
        if (balanceOf(from, ids[i]) < locked) revert CardsLockedInBattle(from, ids[i], locked);
      }
    }
  }
}
