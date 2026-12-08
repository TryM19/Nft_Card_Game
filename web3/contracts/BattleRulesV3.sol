// SPDX-License-Identifier: MIT

pragma solidity ^0.8.28;

import {AvaxGodsCardsV2} from './AvaxGodsCardsV2.sol';
import {IBattleRules} from './CardBattle.sol';

/// @title BattleRulesV3
/// @notice 规则合约第三版：基础卡牌（规则见 docs/基础卡牌-进度.md）。在 v2（BattleRulesV2.sol，五行玩法）上只加了三种效果，
///         v2 的规则、表、查询、事件和出牌格式都不变（getMatchState 的结构也不变），前端、后台读 v2 的地方不用改结构。
///         和 v1、v2 一样：对战合约只管流程，每局的数值状态存在这里，每回合由对战合约调 resolveRound 结算。
///
/// 和 v2 的区别（用户 11-04 定）：
///   - 直接扣血：对方 HP − 数值，当回合生效，不看防御（熔炼金水、枝叶剑用）
///   - 几回合后治疗、几回合后回 Mana：第 N 回合用，第 N + 几回合 才给自己加（黄土用：下下回合回 HP 和 Mana）。
///     到了那一回合，不管自己有没有出牌、是不是被「不能行动」都生效；那时身上有重伤，治疗不生效（回 Mana 照常）
///   - 为了上一条，治疗、回 Mana 改成不管这回合有没有行动都加（v2 只在行动了才加；原来的效果只有行动了才会产生
///     治疗、回 Mana，所以对它们没有区别）
///
/// 下面是 v2 和 v1 的区别（用户 11-02 定，v3 全部照旧）：
///   - 相克：进攻的牌（分了攻击）的属性克制对方防御的牌（分了防御）的属性 → 进攻的牌攻击 × (1 + 攻击加成)，
///     被克制的那张防御牌防御 × (1 − 防御减弱)（五行相克：木克土、土克水、水克火、火克金、金克木，
///     各攻击 +20%、防御 −15%，管理员在克制表里填）
///   - 一张牌一回合只做一个动作：原生值不能同时分给攻击和防御，分完就定了这张牌这回合是攻击还是防御
///   - 相生：出牌时可以把一张牌标成「辅助」，辅助本回合出的、被它「生」的另一张牌（木生火、火生土、土生金、金生水、水生木）。
///     辅助的点数 x 要分在主牌的同一个动作里，主牌乘增益倍率 1 + x × 每点加成（每点 0.1，相生表里填）：
///     主牌进攻时攻击 = (攻击点 + x) × 增益倍率；主牌防御时防御 = 防御点 × 增益倍率（点数不加）。
///     一张辅助一次最多分 10 点（最高 2 倍），一张主牌收到的辅助点数加起来最多 13 点（最高 2.3 倍）。
///     这三个数后台只能往小调，倍率不会超过 2 倍 / 2.3 倍
///   - 倍率只乘原生值分的点数，不乘技能、出牌加成；乘出来的小数直接用：HP、攻击、防御、伤害按万分之一记（VALUE_SCALE）
///   - 开局 HP、辅助上限改成管理员可改（默认 100、10、13）
///   - 技能组合之外加属性组合：同一回合两张不同属性的牌都用了技能 → 触发这两个属性的组合效果
///   - 新效果：加攻击、加防御（给自己，持续几回合）、回 Mana（给自己，当场生效）
///
/// 写死的公共数值（和 v1 一样）：开局 Mana 15（没有上限）；出牌统一消耗 3；全防御的牌回 3；没行动的回合 +1 Mana；
/// 每回合最多出 3 张；打满 30 回合进入终局判定。
///
/// 管理员可改的表：出牌加成、技能效果、技能组合（v1 就有）；规则设置、克制表、相生表、属性组合（v2 新加）。
/// 每次修改都把 configVersion 加 1 并留下历史记录；每局开局时记下当时的 configVersion，结算时按那个版本查表，
/// 所以改表只影响之后开局的对局。
///
/// 一回合的结算顺序（在 v1 的基础上改；v3 改的地方标了 v3）：
///   1. 检查双方亮的牌（含「一张牌只能攻或防」和辅助的检查；不合法、被「不能行动」、没出牌 → 本回合算没行动），
///      合法的扣 Mana、原生值和技能次数
///   2. 技能、技能组合、属性组合的效果同时生效：减益挂到对方身上（含本回合；「不能行动」从下一回合起），
///      加攻击 / 加防御挂到自己身上（含本回合），几回合后治疗 / 回 Mana 挂到自己身上（v3），
///      治疗、回 Mana、直接扣血（v3）先记下
///   3. 算身上本回合有效的效果：持续掉血、扣 Mana 立即扣；削弱、加攻防、重伤用于后面的计算；
///      到了回合的几回合后治疗 / 回 Mana 记进治疗、回 Mana（v3）；对方本回合的直接扣血当场扣（v3）
///   4. 出牌加成（每张牌都加，辅助牌也加；重伤时 HP 的增加不生效）；每张牌的攻防：
///      进攻的牌攻击 = (攻击点 + 辅助点数) × 增益倍率 × 克制攻击倍率，防御的牌防御 = 防御点 × 增益倍率 × 被克制防御倍率
///      （没有辅助的牌增益倍率是 1；辅助牌自己不进攻、不防御）；最后加治疗（重伤时不生效）、回 Mana，
///      v3 起不管这回合有没有行动都加
///   5. 伤害 = 我方总攻击 − 对方总防御，不低于 0（加攻击 / 加防御只在本回合有攻击 / 防御时才加，削弱照常减）
///   6. 回 Mana：防御的牌回 3 + 回 Mana 技能的点数（有没有辅助都回）；辅助牌不回；没行动的回合 +1
///   7. 去掉到期的效果；判胜负（HP 归零；双方都归零算平局；牌全部打完或打满 30 回合按终局判定：比剩余 HP）
contract BattleRulesV3 is IBattleRules {
  uint8 public constant RULES_VERSION = 3; // 前端、后台按它区分规则合约的版本（v1 没有这个函数；v3 的出牌格式和 v2 一样）
  int256 public constant VALUE_SCALE = 10_000; // HP、攻击、防御、伤害按万分之一记：链上的 10000 = 页面上的 1
  int256 public constant START_MANA = 15;
  int256 public constant BASE_PLAY_COST = 3; // 出牌统一消耗（再加卡牌的额外出牌消耗）
  int256 public constant DEFENSE_RESTORE = 3; // 全防御的牌回的 Mana（再加回 Mana 技能的点数）
  int256 public constant IDLE_RESTORE = 1; // 没行动的回合回的 Mana
  uint256 public constant MAX_PLAYS_PER_ROUND = 3;
  uint32 public constant MAX_ROUNDS = 30;
  uint256 public constant MAX_EFFECTS_PER_ENTRY = 3; // 一个技能 / 一个组合最多几个效果
  int32 public constant MAX_EFFECT_VALUE = 10_000; // 效果数值上限（技能一回合最多用 255 次，乘起来也不会溢出）
  uint256 public constant MAX_MOVE_BYTES = 2048; // 亮牌内容的最大字节数，防止有人故意传超大内容让对手多付手续费
  uint256 public constant MAX_SKILLS_PER_CARD = 5;

  uint32 public constant DEFAULT_START_HP = 100; // 规则设置的默认值（管理员没改过时用）
  uint8 public constant DEFAULT_SUPPORT_MAX = 10;
  uint8 public constant DEFAULT_SUPPORT_TOTAL_MAX = 13;
  uint32 public constant MAX_START_HP = 10_000; // 规则设置能填的范围
  uint8 public constant MAX_SUPPORT_LIMIT = 10; // 一张辅助最多分的点数，最大只能设到 10（用户 11-02 定：只能往小调，倍率最高 2 倍）
  uint8 public constant MAX_SUPPORT_TOTAL_LIMIT = 13; // 辅助点数加起来的上限，最大只能设到 13（倍率最高 2.3 倍）
  uint16 public constant MAX_GENERATION_PERCENT = 10; // 相生每点最多加 0.1（同上，只能往小调）
  uint16 public constant MAX_ATTACK_BONUS = 900; // 克制让攻击最多加 900%（最多 10 倍）
  uint16 public constant MAX_DEFENSE_CUT = 100; // 被克制的防御最多减 100%（减到 0）

  uint256 private constant PERCENT = 100; // 倍率按百分比记：100 = 1 倍；两个百分比相乘正好是万分之一

  uint8 private constant OUTCOME_ONGOING = 0;
  uint8 private constant OUTCOME_PLAYER0_WINS = 1;
  uint8 private constant OUTCOME_PLAYER1_WINS = 2;
  uint8 private constant OUTCOME_DRAW = 3;

  /// @dev 效果种类。治疗、回 Mana 作用于自己、当场生效；直接扣血作用于对方、当场生效；
  ///      加攻击、加防御作用于自己，从本回合起持续 duration 个回合；几回合后治疗 / 回 Mana 作用于自己，只在第 本回合 + duration 回合生效；
  ///      其余作用于对方，从本回合起持续 duration 个回合（「不能行动」从下一回合起）
  enum EffectKind {
    None,
    Heal, // 治疗：自己 HP + value（被重伤时无效）
    Burn, // 持续掉血：每回合 HP − value
    GrievousWound, // 重伤：期间卡牌对 HP 的治疗（Heal、出牌加成的 HP、几回合后治疗）不生效
    WeakenAttack, // 削弱攻击：总攻击 − value
    WeakenDefense, // 削弱防御：总防御 − value
    Stun, // 不能行动：从下一回合起，持续 duration 回合不能出牌（命中的那一回合照常）
    DrainMana, // 扣 Mana：每回合 Mana − value（不会低于 0）
    BoostAttack, // 加攻击（v2）：自己的总攻击 + value，本回合有攻击时才加
    BoostDefense, // 加防御（v2）：自己的总防御 + value，本回合有防御时才加
    GainMana, // 回 Mana（v2）：自己 Mana + value，当场生效
    DirectDamage, // 直接扣血（v3）：对方 HP − value，当场生效，不看防御
    DelayedHeal, // 几回合后治疗（v3）：第 本回合 + duration 回合，自己 HP + value（那时被重伤就无效）
    DelayedGainMana // 几回合后回 Mana（v3）：第 本回合 + duration 回合，自己 Mana + value
  }

  /// @dev 卡种的出牌加成，每次出这张牌都加（可以是负数）。是整数，不乘倍率
  struct CardBonus {
    int32 hp;
    int32 mana;
    int32 attack;
    int32 defense;
  }

  /// @dev 一个效果。治疗、回 Mana、直接扣血的 duration 必须是 0；几回合后治疗 / 回 Mana 的 duration 是几回合后生效（至少 1，
  ///      2 = 下下回合）；其余至少 1（含生效的那个回合）
  struct SkillEffect {
    EffectKind kind;
    int32 value;
    uint8 duration;
  }

  /// @dev 管理员可改的规则设置（v2）
  struct RuleSettings {
    uint32 startHp; // 开局 HP（整数，1 ~ 10000）
    uint8 supportMax; // 一张辅助一次最多分几点（1 ~ 10）
    uint8 supportTotalMax; // 一张主牌收到的辅助点数加起来最多几点（supportMax ~ 13）
  }

  /// @dev 克制表里的一格（批量设置用）：attacker 属性的牌进攻、defender 属性的牌防御
  struct CounterValue {
    uint32 attacker;
    uint32 defender;
    uint16 attackBonus; // 进攻的牌攻击加几成（百分比，20 = × 1.2；0 = 不加）
    uint16 defenseCut; // 被克制的防御牌防御减几成（百分比，15 = × 0.85；0 = 不减）；两个都是 0 = 删掉这一格
  }

  /// @dev 相生表里的一格（批量设置用）：supporter 属性的牌能辅助 target 属性的牌
  struct GenerationValue {
    uint32 supporter;
    uint32 target;
    uint16 perPoint; // 每个辅助点数让增益倍率加几成（百分比，10 = 每点 0.1，最多 10）；0 = 删掉，不再相生
  }

  struct BonusEntry {
    uint64 version;
    CardBonus bonus;
  }

  struct EffectsEntry {
    uint64 version;
    SkillEffect[] effects;
  }

  struct SettingsEntry {
    uint64 version;
    RuleSettings settings;
  }

  struct PercentEntry {
    uint64 version;
    uint16 percent;
  }

  struct CounterEntry {
    uint64 version;
    uint16 attackBonus;
    uint16 defenseCut;
  }

  struct ComboPair {
    uint32 skillA; // 较小的技能编号
    uint32 skillB; // 较大的技能编号
  }

  /// @dev 一张携带的牌在对局里的状态
  struct CardSlot {
    uint256 cardId;
    uint8 pointsLeft; // 剩下的原生值，0 = 本场失效
    uint8[] usesLeft; // 每个技能剩下的使用次数，顺序和卡种的技能一样
  }

  /// @dev 挂在玩家身上的效果，从 firstRound 到 lastRound 回合（都含）有效
  struct ActiveEffect {
    EffectKind kind;
    int32 value;
    uint32 firstRound; // 「不能行动」是命中的下一回合，几回合后生效的是命中的回合 + 几回合（v3），其余就是命中的回合
    uint32 lastRound; // 几回合后生效的和 firstRound 一样（只有那一回合）
  }

  /// @dev 一个玩家的数值状态。hp 按万分之一记（v1 是整数），mana 是整数
  struct PlayerState {
    int256 hp;
    int256 mana;
    CardSlot[] slots; // 携带的 8 张牌，下标就是出牌时的 slot
    ActiveEffect[] effects;
  }

  struct MatchState {
    bool started;
    uint64 configVersion; // 开局时的配置版本，这局一直按它查表
    uint32 round; // 下一个要结算的回合
    PlayerState[2] players;
  }

  /// @dev 出牌内容（亮牌时 abi.encode(Move)；空字节或没有出牌 = 本回合不出牌）。v2 比 v1 多了 support
  struct Play {
    uint8 slot; // 第几张携带的牌（0 ~ 7）
    uint8 attack; // 这次分到攻击的原生值（攻击、防御只能填一个：一张牌一回合只能攻或防）
    uint8 defense; // 这次分到防御的原生值（填的那个至少 1，不超过剩下的原生值）
    uint8 support; // 0 = 普通出牌；1 ~ 3 = 辅助本回合的第几张牌（下标 + 1），辅助点数填在主牌的同一个动作里
    uint8[] skillUses; // 这张牌第 k 个技能本回合用几次（可以比技能数短，缺的按 0）
  }

  struct Move {
    Play[] plays;
  }

  /// @dev 一方本回合的结算明细（RoundDetail 事件用）。攻防按万分之一记
  struct SideDetail {
    uint8 seat;
    int256[] attack; // 每张牌算进总攻击的部分（不含出牌加成；辅助牌是 0）
    int256[] defense; // 每张牌算进总防御的部分
    uint16[] multiplier; // 每张牌的增益倍率（百分比，100 = 没有辅助；辅助牌是 0）
    uint16[] counter; // 每张牌进攻时的克制倍率（百分比，100 = 没有克制，120 = 攻击 × 1.2；辅助牌是 0）
    uint16[] countered; // 每张牌防御时被克制后的倍率（百分比，100 = 没有被克制，85 = 防御 × 0.85；辅助牌是 0）
    int256 totalAttack; // 最后的总攻击（加上出牌加成、加攻击，减去削弱，不低于 0）
    int256 totalDefense; // 最后的总防御
  }

  /// @dev 一方本回合用到的技能和属性（都去重），算组合用
  struct UsedSet {
    uint32[15] skillIds; // 用到的技能编号，最多 3 张 × 5 个
    uint256 skillCount;
    uint32[15] elementIds; // 用了技能的牌的属性，最多 3 个（数组和技能的一样长，好共用小工具）
    uint256 elementCount;
  }

  /// @dev 结算一回合时每一方的临时数据。HP、攻击、防御、伤害按万分之一记；效果的数值（burn、heal 等）是整数
  struct Side {
    bool acted; // 本回合行动合法
    Play[] plays;
    AvaxGodsCardsV2.CardType[] types; // plays 对应的卡种
    int256 cost; // 本回合要扣的 Mana
    int256 heal; // 技能治疗、到了回合的几回合后治疗（第 4 步统一加）
    int256 gainMana; // 回 Mana 效果、到了回合的几回合后回 Mana（第 4 步统一加）
    int256 directDamage; // 这一方本回合给对方的直接扣血（v3，第 3 步扣到对方身上）
    int256 attack;
    int256 defense;
    int256 restore; // 全防御的牌回的 Mana
    int256 burn;
    int256 drain;
    int256 weakenAttack;
    int256 weakenDefense;
    int256 boostAttack;
    int256 boostDefense;
    bool grievous;
    int256 damageTaken;
    int256[] playAttack; // 下面 7 个是明细，见 SideDetail
    int256[] playDefense;
    uint16[] multiplier;
    uint16[] counter;
    uint16[] countered;
    int256 totalAttack;
    int256 totalDefense;
  }

  /// @notice 卡牌合约（v2），读卡种、属性数据、认管理员
  AvaxGodsCardsV2 public immutable cards;
  /// @notice 对战合约，只有它能开局和结算
  address public immutable battle;

  /// @notice 配置版本：每次改加成、技能效果、组合、规则设置、克制表、相生表都加 1
  uint64 public configVersion;

  mapping(uint256 => BonusEntry[]) private _bonusHistory; // 卡种编号 → 历史
  mapping(uint32 => EffectsEntry[]) private _skillHistory; // 技能编号 → 历史
  mapping(bytes32 => EffectsEntry[]) private _comboHistory; // 技能组合 → 历史
  mapping(bytes32 => bool) private _comboKnown;
  ComboPair[] private _comboPairs; // 配置过的技能组合（后台列表用）

  SettingsEntry[] private _settingsHistory; // 规则设置的历史（没有记录 = 默认值）
  mapping(bytes32 => CounterEntry[]) private _counterHistory; // (进攻属性, 防御属性) → 攻击加成、防御减弱的历史
  mapping(bytes32 => PercentEntry[]) private _generationHistory; // (辅助属性, 主牌属性) → 每点加成的历史
  mapping(bytes32 => EffectsEntry[]) private _elementComboHistory; // (较小属性, 较大属性) → 属性组合的历史

  mapping(uint256 => MatchState) private _states; // 对局编号 → 状态

  event CardBonusSet(uint64 indexed version, uint256 indexed cardId, CardBonus bonus);
  event SkillEffectsSet(uint64 indexed version, uint32 indexed skillId, SkillEffect[] effects);
  event ComboEffectsSet(uint64 indexed version, uint32 indexed skillA, uint32 indexed skillB, SkillEffect[] effects);
  event SettingsSet(uint64 indexed version, RuleSettings settings);
  event CounterSet(uint64 indexed version, uint32 indexed attacker, uint32 indexed defender, uint16 attackBonus, uint16 defenseCut);
  event GenerationSet(uint64 indexed version, uint32 indexed supporter, uint32 indexed target, uint16 perPoint);
  event ElementComboEffectsSet(uint64 indexed version, uint32 indexed elementA, uint32 indexed elementB, SkillEffect[] effects);
  event MatchStateCreated(uint256 indexed matchId, uint64 configVersion);
  /// @notice 一回合结算完（和 v1 一样的事件；damageTaken、hp 在 v2 里按万分之一记）
  event RoundResolved(
    uint256 indexed matchId,
    uint32 round,
    bool[2] acted,
    int256[2] damageTaken,
    int256[2] hp,
    int256[2] mana,
    uint8 outcome
  );
  /// @notice 一回合里一方的明细（v2）：每张牌的攻防、增益倍率、克制倍率和总攻防。每回合双方各发一条
  event RoundDetail(uint256 indexed matchId, uint32 round, SideDetail detail);
  /// @notice 一回合里触发了一个组合（v2）：byElement = true 是属性组合（a、b 是属性编号），false 是技能组合（技能编号）
  event ComboTriggered(uint256 indexed matchId, uint32 round, uint8 seat, bool byElement, uint32 a, uint32 b);

  error NotBattle(address account);
  error NotAdmin(address account);
  error MatchAlreadyStarted(uint256 matchId);
  error UnknownMatch(uint256 matchId);
  error UnknownCard(uint256 cardId);
  error UnknownSkill(uint32 skillId);
  error SameSkill(uint32 skillId);
  error UnknownElement(uint32 elementId);
  error SameElement(uint32 elementId);
  error TooManyEffects();
  error InvalidEffect(uint256 index);
  error InvalidPercent(uint256 index);
  error InvalidSettings();
  error MoveTooLarge();

  /// @dev 只有对战合约能调
  modifier onlyBattle() {
    if (msg.sender != battle) revert NotBattle(msg.sender);
    _;
  }

  /// @dev 只有卡牌合约的管理员能调
  modifier onlyAdmin() {
    if (msg.sender != cards.owner()) revert NotAdmin(msg.sender);
    _;
  }

  /// @notice 部署时指定卡牌合约和对战合约（对战合约要先部署）
  constructor(AvaxGodsCardsV2 cards_, address battle_) {
    cards = cards_;
    battle = battle_;
  }

  // ---------------------------------------------------------------------------
  // 管理员：可改的表
  // ---------------------------------------------------------------------------

  /// @notice 设置卡种的出牌加成（覆盖旧值；只影响之后开局的对局）
  function setCardBonus(uint256 cardId, CardBonus calldata bonus) external onlyAdmin {
    if (!cards.cardTypeExists(cardId)) revert UnknownCard(cardId);
    uint64 version = ++configVersion;
    _bonusHistory[cardId].push(BonusEntry(version, bonus));
    emit CardBonusSet(version, cardId, bonus);
  }

  /// @notice 设置技能效果（最多 3 个，传空数组 = 没有效果；覆盖旧值；只影响之后开局的对局）
  function setSkillEffects(uint32 skillId, SkillEffect[] calldata effects) external onlyAdmin {
    _checkSkill(skillId);
    _checkEffects(effects);
    uint64 version = ++configVersion;
    _pushEffects(_skillHistory[skillId], version, effects);
    emit SkillEffectsSet(version, skillId, effects);
  }

  /// @notice 设置技能组合：同一玩家同一回合用了这两个技能，额外触发 effects（不分先后；传空数组 = 取消）
  function setComboEffects(uint32 skillA, uint32 skillB, SkillEffect[] calldata effects) external onlyAdmin {
    if (skillA == skillB) revert SameSkill(skillA);
    _checkSkill(skillA);
    _checkSkill(skillB);
    _checkEffects(effects);
    if (skillA > skillB) (skillA, skillB) = (skillB, skillA);

    bytes32 key = _pairKey(skillA, skillB);
    if (!_comboKnown[key]) {
      _comboKnown[key] = true;
      _comboPairs.push(ComboPair(skillA, skillB));
    }
    uint64 version = ++configVersion;
    _pushEffects(_comboHistory[key], version, effects);
    emit ComboEffectsSet(version, skillA, skillB, effects);
  }

  /// @notice 设置规则设置（v2）：开局 HP 1 ~ 10000；一张辅助最多分的点数 1 ~ 10；辅助点数加起来的上限不小于前者、最大 13
  function setSettings(RuleSettings calldata settings) external onlyAdmin {
    if (settings.startHp == 0 || settings.startHp > MAX_START_HP) revert InvalidSettings();
    if (settings.supportMax == 0 || settings.supportMax > MAX_SUPPORT_LIMIT) revert InvalidSettings();
    if (settings.supportTotalMax < settings.supportMax || settings.supportTotalMax > MAX_SUPPORT_TOTAL_LIMIT) {
      revert InvalidSettings();
    }

    uint64 version = ++configVersion;
    _settingsHistory.push(SettingsEntry(version, settings));
    emit SettingsSet(version, settings);
  }

  /// @notice 批量设置克制表（v2）：attacker 属性的牌进攻、defender 属性的牌防御时，进攻的牌攻击加 attackBonus%（0 ~ 900），
  ///         被克制的防御牌防御减 defenseCut%（0 ~ 100）；两个都填 0 = 删掉这一格。一次改几格只加一次配置版本
  function setCounters(CounterValue[] calldata entries) external onlyAdmin {
    uint64 version = ++configVersion;
    for (uint256 i = 0; i < entries.length; i++) {
      CounterValue calldata entry = entries[i];
      _checkPair(entry.attacker, entry.defender);
      if (entry.attackBonus > MAX_ATTACK_BONUS || entry.defenseCut > MAX_DEFENSE_CUT) revert InvalidPercent(i);
      CounterEntry memory value = CounterEntry(version, entry.attackBonus, entry.defenseCut);
      _counterHistory[_pairKey(entry.attacker, entry.defender)].push(value);
      emit CounterSet(version, entry.attacker, entry.defender, entry.attackBonus, entry.defenseCut);
    }
  }

  /// @notice 批量设置相生表（v2）：supporter 属性的牌能辅助 target 属性的牌，每个辅助点数让增益倍率加 perPoint%
  ///         （1 ~ 10，只能往小调；0 = 删掉，不再相生）。一次改几格只加一次配置版本
  function setGenerations(GenerationValue[] calldata entries) external onlyAdmin {
    uint64 version = ++configVersion;
    for (uint256 i = 0; i < entries.length; i++) {
      GenerationValue calldata entry = entries[i];
      _checkPair(entry.supporter, entry.target);
      if (entry.perPoint > MAX_GENERATION_PERCENT) revert InvalidPercent(i);
      _generationHistory[_pairKey(entry.supporter, entry.target)].push(PercentEntry(version, entry.perPoint));
      emit GenerationSet(version, entry.supporter, entry.target, entry.perPoint);
    }
  }

  /// @notice 设置属性组合（v2）：同一玩家同一回合，这两个属性的牌都用了技能，额外触发 effects（不分先后；传空数组 = 取消）
  function setElementComboEffects(uint32 elementA, uint32 elementB, SkillEffect[] calldata effects) external onlyAdmin {
    _checkPair(elementA, elementB);
    _checkEffects(effects);
    if (elementA > elementB) (elementA, elementB) = (elementB, elementA);

    uint64 version = ++configVersion;
    _pushEffects(_elementComboHistory[_pairKey(elementA, elementB)], version, effects);
    emit ElementComboEffectsSet(version, elementA, elementB, effects);
  }

  // ---------------------------------------------------------------------------
  // 查询：表
  // ---------------------------------------------------------------------------

  /// @notice 卡种现在的出牌加成（没设置过就是全 0）
  function getCardBonus(uint256 cardId) external view returns (CardBonus memory) {
    return _bonusAt(cardId, configVersion);
  }

  /// @notice 卡种在某个配置版本时的出牌加成
  function getCardBonusAt(uint256 cardId, uint64 version) external view returns (CardBonus memory) {
    return _bonusAt(cardId, version);
  }

  /// @notice 技能现在的效果
  function getSkillEffects(uint32 skillId) external view returns (SkillEffect[] memory) {
    return _effectsAt(_skillHistory[skillId], configVersion);
  }

  /// @notice 技能在某个配置版本时的效果
  function getSkillEffectsAt(uint32 skillId, uint64 version) external view returns (SkillEffect[] memory) {
    return _effectsAt(_skillHistory[skillId], version);
  }

  /// @notice 技能组合现在的效果（不分先后）
  function getComboEffects(uint32 skillA, uint32 skillB) external view returns (SkillEffect[] memory) {
    return _effectsAt(_comboHistory[_unorderedKey(skillA, skillB)], configVersion);
  }

  /// @notice 技能组合在某个配置版本时的效果
  function getComboEffectsAt(uint32 skillA, uint32 skillB, uint64 version) external view returns (SkillEffect[] memory) {
    return _effectsAt(_comboHistory[_unorderedKey(skillA, skillB)], version);
  }

  /// @notice 配置过的全部技能组合（包括后来取消的，取消的效果是空数组）
  function getComboPairs() external view returns (ComboPair[] memory) {
    return _comboPairs;
  }

  /// @notice 规则设置在某个配置版本时的值（v2；管理员没改过就是默认值 100 / 10 / 13）
  function getSettingsAt(uint64 version) external view returns (RuleSettings memory) {
    return _settingsAt(version);
  }

  /// @notice 克制表、相生表在某个配置版本时的值（v2），按属性编号排成 n × n，第 a 行第 b 列的下标是 (a − 1) × n + (b − 1)。
  ///         attackBonus / defenseCut：a 的牌进攻、b 的牌防御时，攻击加几成 / 防御减几成（百分比，0 = 没有）；
  ///         generation：a 辅助 b 时每点加几成（百分比，0 = 不相生）；n 是现在的属性个数
  function getElementTablesAt(uint64 version)
    external
    view
    returns (uint256 n, uint16[] memory attackBonus, uint16[] memory defenseCut, uint16[] memory generation)
  {
    n = cards.elementCount();
    attackBonus = new uint16[](n * n);
    defenseCut = new uint16[](n * n);
    generation = new uint16[](n * n);
    for (uint256 a = 1; a <= n; a++) {
      for (uint256 b = 1; b <= n; b++) {
        if (a == b) continue;
        uint256 index = (a - 1) * n + (b - 1);
        CounterEntry memory counter = _counterAt(version, uint32(a), uint32(b));
        attackBonus[index] = counter.attackBonus;
        defenseCut[index] = counter.defenseCut;
        generation[index] = uint16(_generationPercent(version, uint32(a), uint32(b)));
      }
    }
  }

  /// @notice 属性组合在某个配置版本时的效果（v2），排成 n × n，只填 a < b 的格子（下标 (a − 1) × n + (b − 1)），没有组合是空数组
  function getElementCombosAt(uint64 version) external view returns (uint256 n, SkillEffect[][] memory effects) {
    n = cards.elementCount();
    effects = new SkillEffect[][](n * n);
    for (uint256 a = 1; a <= n; a++) {
      for (uint256 b = a + 1; b <= n; b++) {
        effects[(a - 1) * n + (b - 1)] = _effectsAt(_elementComboHistory[_pairKey(uint32(a), uint32(b))], version);
      }
    }
  }

  /// @notice 一局的数值状态（HP 按万分之一记、Mana、每张牌剩下的原生值和技能次数、身上的效果），前端显示用
  function getMatchState(uint256 matchId) external view returns (MatchState memory) {
    return _states[matchId];
  }

  // ---------------------------------------------------------------------------
  // 对战合约调用
  // ---------------------------------------------------------------------------

  /// @notice 新对局开始：双方 HP 按规则设置（默认 100）、Mana 15，每张牌的原生值和技能次数按卡种满值，记下当前配置版本
  function startMatch(uint256 matchId, uint256[8] calldata deck0, uint256[8] calldata deck1) external onlyBattle {
    MatchState storage s = _states[matchId];
    if (s.started) revert MatchAlreadyStarted(matchId);
    s.started = true;
    s.configVersion = configVersion;
    s.round = 1;

    int256 startHp = int256(uint256(_settingsAt(configVersion).startHp)) * VALUE_SCALE;
    _initPlayer(s.players[0], deck0, startHp);
    _initPlayer(s.players[1], deck1, startHp);
    emit MatchStateCreated(matchId, configVersion);
  }

  /// @notice 检查亮牌内容能不能按 Move 解开，并且不超过大小限制（最多 3 张、每张最多 5 个技能）；不行就回滚
  function checkMoveFormat(bytes calldata move) external pure {
    if (move.length == 0) return;
    if (move.length > MAX_MOVE_BYTES) revert MoveTooLarge();
    Move memory decoded = abi.decode(move, (Move));
    if (decoded.plays.length > MAX_PLAYS_PER_ROUND) revert MoveTooLarge();
    for (uint256 i = 0; i < decoded.plays.length; i++) {
      if (decoded.plays[i].skillUses.length > MAX_SKILLS_PER_CARD) revert MoveTooLarge();
    }
  }

  /// @notice 结算一个回合（顺序见合约开头的说明），返回 0 继续 / 1 玩家 0 胜 / 2 玩家 1 胜 / 3 平局
  function resolveRound(uint256 matchId, bytes calldata move0, bytes calldata move1) external onlyBattle returns (uint8 outcome) {
    MatchState storage s = _states[matchId];
    if (!s.started) revert UnknownMatch(matchId);
    RuleSettings memory settings = _settingsAt(s.configVersion);

    Side[2] memory sides;
    sides[0].plays = _decodeMove(move0);
    sides[1].plays = _decodeMove(move1);

    // 1. 检查（含辅助）并支付
    for (uint256 p = 0; p < 2; p++) {
      sides[p].acted = _validate(s.players[p], sides[p], s.round) && _validSupports(s.configVersion, sides[p], settings);
      if (sides[p].acted) _pay(s.players[p], sides[p]);
    }
    // 2. 技能、技能组合、属性组合的效果
    for (uint256 p = 0; p < 2; p++) {
      if (sides[p].acted) _applySkills(matchId, s, p, sides[p]);
    }
    // 3. 身上有效的效果（含到了回合的几回合后治疗 / 回 Mana）；对方本回合的直接扣血（v3）
    for (uint256 p = 0; p < 2; p++) {
      _evaluateEffects(s.players[p], sides[p], s.round);
      _takeDirectDamage(s.players[p], sides[p], sides[1 - p].directDamage);
    }
    // 4. 出牌加成，每张牌的攻防（增益、克制）；治疗、回 Mana（v3：不管这回合有没有行动都加）
    for (uint256 p = 0; p < 2; p++) {
      if (sides[p].acted) _applyPlays(s, p, sides);
      _applyRecovery(s.players[p], sides[p]);
    }
    // 5. 伤害
    _applyDamage(s, sides);
    // 6. 回 Mana；7. 去掉到期效果
    for (uint256 p = 0; p < 2; p++) {
      s.players[p].mana += sides[p].acted ? sides[p].restore : IDLE_RESTORE;
      _pruneEffects(s.players[p], s.round);
    }

    outcome = _judge(s);
    emit RoundResolved(
      matchId,
      s.round,
      [sides[0].acted, sides[1].acted],
      [sides[0].damageTaken, sides[1].damageTaken],
      [s.players[0].hp, s.players[1].hp],
      [s.players[0].mana, s.players[1].mana],
      outcome
    );
    for (uint256 p = 0; p < 2; p++) {
      emit RoundDetail(matchId, s.round, _detailOf(p, sides[p]));
    }
    if (outcome == OUTCOME_ONGOING) s.round += 1;
  }

  // ---------------------------------------------------------------------------
  // 内部：开局
  // ---------------------------------------------------------------------------

  /// @dev 一个玩家的开局状态：HP（按万分之一记）、Mana、8 张牌的原生值和技能次数
  function _initPlayer(PlayerState storage player, uint256[8] calldata deck, int256 startHp) private {
    player.hp = startHp;
    player.mana = START_MANA;
    for (uint256 i = 0; i < deck.length; i++) {
      AvaxGodsCardsV2.CardType memory cardType = cards.getCardType(deck[i]);
      CardSlot storage slot = player.slots.push();
      slot.cardId = deck[i];
      slot.pointsLeft = cardType.nativePoints;
      for (uint256 k = 0; k < cardType.skills.length; k++) {
        slot.usesLeft.push(cardType.skills[k].uses);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 内部：结算
  // ---------------------------------------------------------------------------

  /// @dev 解开亮牌内容；空字节 = 不出牌（格式已经由 checkMoveFormat 检查过）
  function _decodeMove(bytes calldata move) private pure returns (Play[] memory) {
    if (move.length == 0) return new Play[](0);
    return abi.decode(move, (Move)).plays;
  }

  /// @dev 第 1 步：检查一方的出牌是否合法（只读，不改状态；在 v1 的基础上加了「一张牌只能攻或防」，
  ///      辅助另外由 _validSupports 检查）。合法时记下卡种和要扣的 Mana。
  ///      不出牌、被「不能行动」、出牌超过 3 张、同一张牌出两次、一张牌同时分了攻击和防御、原生值不够、
  ///      技能次数不够、Mana 不够 → 不合法
  function _validate(PlayerState storage player, Side memory side, uint32 round) private view returns (bool) {
    uint256 count = side.plays.length;
    if (count == 0 || count > MAX_PLAYS_PER_ROUND) return false;
    if (_hasStun(player, round)) return false;

    side.types = new AvaxGodsCardsV2.CardType[](count);
    int256 cost = 0;
    for (uint256 j = 0; j < count; j++) {
      Play memory play = side.plays[j];
      if (play.slot >= player.slots.length) return false;
      for (uint256 k = 0; k < j; k++) {
        if (side.plays[k].slot == play.slot) return false;
      }
      CardSlot storage slot = player.slots[play.slot];
      if (play.attack > 0 && play.defense > 0) return false; // 一张牌一回合只能攻或防
      uint256 spend = uint256(play.attack) + play.defense;
      if (spend == 0 || spend > slot.pointsLeft) return false;

      AvaxGodsCardsV2.CardType memory cardType = cards.getCardType(slot.cardId);
      side.types[j] = cardType;
      if (play.skillUses.length > cardType.skills.length) return false;
      cost += BASE_PLAY_COST + int256(uint256(cardType.extraPlayCost));
      for (uint256 k = 0; k < play.skillUses.length; k++) {
        uint8 uses = play.skillUses[k];
        if (uses == 0) continue;
        AvaxGodsCardsV2.CardSkill memory skill = cardType.skills[k];
        if (uses > slot.usesLeft[k]) return false;
        if (skill.perRoundLimit != 0 && uses > skill.perRoundLimit) return false;
        cost += int256(uint256(uses) * skill.manaCost);
      }
    }
    if (cost > player.mana) return false;
    side.cost = cost;
    return true;
  }

  /// @dev 第 1 步：检查辅助（在 _validate 通过之后调，卡种已经读好）。辅助的牌要是本回合的另一张出牌、本身不是辅助；
  ///      辅助点数要分在主牌的同一个动作里（主牌攻击就分攻击、防御就分防御）；
  ///      辅助牌的属性要「生」主牌的属性（相生表里有这一格）；一张辅助最多分 supportMax 点，
  ///      一张主牌收到的辅助点数加起来最多 supportTotalMax 点
  function _validSupports(uint64 version, Side memory side, RuleSettings memory settings) private view returns (bool) {
    uint256[MAX_PLAYS_PER_ROUND] memory received; // 每张主牌收到的辅助点数
    for (uint256 j = 0; j < side.plays.length; j++) {
      Play memory play = side.plays[j];
      if (play.support == 0) continue;

      uint256 target = play.support - 1;
      if (target >= side.plays.length || target == j || side.plays[target].support != 0) return false;
      if ((play.attack > 0) != (side.plays[target].attack > 0)) return false; // 辅助点数要分在主牌的同一个动作里
      uint256 spend = uint256(play.attack) + play.defense;
      received[target] += spend;
      if (spend > settings.supportMax || received[target] > settings.supportTotalMax) return false;
      if (_generationPercent(version, side.types[j].elementId, side.types[target].elementId) == 0) return false;
    }
    return true;
  }

  /// @dev 第 1 步：合法的一方扣 Mana、扣原生值、扣技能次数（辅助牌也一样扣）
  function _pay(PlayerState storage player, Side memory side) private {
    player.mana -= side.cost;
    for (uint256 j = 0; j < side.plays.length; j++) {
      Play memory play = side.plays[j];
      CardSlot storage slot = player.slots[play.slot];
      slot.pointsLeft -= play.attack + play.defense;
      for (uint256 k = 0; k < play.skillUses.length; k++) {
        slot.usesLeft[k] -= play.skillUses[k];
      }
    }
  }

  /// @dev 第 2 步：一方本回合用的技能（用几次就生效几次）、技能组合和属性组合（每对一次）的效果。
  ///      属性组合只看用了技能的牌（辅助牌用了技能也算），同属性的两张不算
  function _applySkills(uint256 matchId, MatchState storage s, uint256 p, Side memory side) private {
    UsedSet memory used;
    for (uint256 j = 0; j < side.plays.length; j++) {
      _applyCardSkills(s, p, side, j, used);
    }

    _applyCombos(matchId, s, p, side, used, false);
    _applyCombos(matchId, s, p, side, used, true);
  }

  /// @dev 第 j 张出牌本回合用的技能：每个技能用几次就生效几次，技能编号记进 used；用了技能就把这张牌的属性也记进 used
  function _applyCardSkills(MatchState storage s, uint256 p, Side memory side, uint256 j, UsedSet memory used) private {
    uint8[] memory skillUses = side.plays[j].skillUses;
    AvaxGodsCardsV2.CardSkill[] memory skills = side.types[j].skills;
    bool usedSkill = false;
    for (uint256 k = 0; k < skillUses.length; k++) {
      if (skillUses[k] == 0) continue;
      uint32 skillId = skills[k].skillId;
      _applyEffects(s, p, side, _effectsAt(_skillHistory[skillId], s.configVersion), skillUses[k]);
      used.skillCount = _addUnique(used.skillIds, used.skillCount, skillId);
      usedSkill = true;
    }

    if (usedSkill) used.elementCount = _addUnique(used.elementIds, used.elementCount, side.types[j].elementId);
  }

  /// @dev 组合：本回合用到的技能（byElement = false，查技能组合表）或属性（true，查属性组合表）两两一对，
  ///      表里有效果就生效一次并发 ComboTriggered
  function _applyCombos(uint256 matchId, MatchState storage s, uint256 p, Side memory side, UsedSet memory used, bool byElement)
    private
  {
    uint32[15] memory ids = byElement ? used.elementIds : used.skillIds;
    uint256 count = byElement ? used.elementCount : used.skillCount;
    for (uint256 a = 0; a < count; a++) {
      for (uint256 b = a + 1; b < count; b++) {
        bytes32 key = _unorderedKey(ids[a], ids[b]);
        EffectsEntry[] storage history = byElement ? _elementComboHistory[key] : _comboHistory[key];
        SkillEffect[] memory effects = _effectsAt(history, s.configVersion);
        if (effects.length == 0) continue;

        _applyEffects(s, p, side, effects, 1);
        emit ComboTriggered(matchId, s.round, uint8(p), byElement, ids[a], ids[b]);
      }
    }
  }

  /// @dev 让一组效果各生效 times 次（见 _applyEffect）
  function _applyEffects(MatchState storage s, uint256 p, Side memory side, SkillEffect[] memory effects, uint8 times) private {
    for (uint256 i = 0; i < effects.length; i++) {
      _applyEffect(s, p, side, effects[i], times);
    }
  }

  /// @dev 让一个效果生效 times 次：治疗、回 Mana 记到自己身上（第 4 步再加）；直接扣血记下（v3，第 3 步扣到对方身上）；
  ///      加攻击 / 加防御、几回合后治疗 / 回 Mana（v3）挂到自己身上，其余挂到对方身上。
  ///      挂上去的从本回合起持续 duration 回合（「不能行动」从下一回合起持续 duration 回合，用户 10-26 定；
  ///      几回合后生效的只在第 本回合 + duration 回合有效，见 _activeEffect）
  function _applyEffect(MatchState storage s, uint256 p, Side memory side, SkillEffect memory effect, uint8 times) private {
    int256 total = int256(effect.value) * int256(uint256(times));
    if (effect.kind == EffectKind.Heal) {
      side.heal += total;
      return;
    }
    if (effect.kind == EffectKind.GainMana) {
      side.gainMana += total;
      return;
    }
    if (effect.kind == EffectKind.DirectDamage) {
      side.directDamage += total;
      return;
    }

    bool onSelf = effect.kind == EffectKind.BoostAttack ||
      effect.kind == EffectKind.BoostDefense ||
      _isDelayed(effect.kind);
    s.players[onSelf ? p : 1 - p].effects.push(_activeEffect(effect, times, s.round));
  }

  /// @dev 是不是「几回合后生效」的效果（v3：几回合后治疗、几回合后回 Mana）
  function _isDelayed(EffectKind kind) private pure returns (bool) {
    return kind == EffectKind.DelayedHeal || kind == EffectKind.DelayedGainMana;
  }

  /// @dev 一个效果用 times 次挂到身上的那一条记录。同一个效果用 n 次只挂一条：可以累加的数值乘 n，
  ///      开关类的（重伤、不能行动）数值是 0。这样技能次数再多，一回合挂的记录数也有上限，
  ///      不会让触发结算的那一方（可能是对手）付很高的手续费。
  ///      有效的回合：几回合后生效的（v3）只有第 round + duration 回合；「不能行动」从下一回合起持续 duration 回合；
  ///      其余从本回合起持续 duration 回合
  function _activeEffect(SkillEffect memory effect, uint8 times, uint32 round) private pure returns (ActiveEffect memory) {
    bool isSwitch = effect.kind == EffectKind.GrievousWound || effect.kind == EffectKind.Stun;
    int32 value = isSwitch ? int32(0) : effect.value * int32(uint32(times));
    if (_isDelayed(effect.kind)) {
      uint32 dueRound = round + effect.duration;
      return ActiveEffect(effect.kind, value, dueRound, dueRound);
    }

    uint32 firstRound = effect.kind == EffectKind.Stun ? round + 1 : round;
    return ActiveEffect(effect.kind, value, firstRound, firstRound + effect.duration - 1);
  }

  /// @dev 第 3 步：汇总身上本回合有效的效果，持续掉血和扣 Mana 立即生效（「不能行动」在第 1 步检查出牌时起作用，这里不管）；
  ///      到了回合的几回合后治疗 / 回 Mana（v3）记进治疗、回 Mana，第 4 步再加（治疗那时看有没有重伤）
  function _evaluateEffects(PlayerState storage player, Side memory side, uint32 round) private {
    for (uint256 i = 0; i < player.effects.length; i++) {
      ActiveEffect storage effect = player.effects[i];
      if (effect.firstRound > round) continue;
      if (effect.kind == EffectKind.Burn) side.burn += effect.value;
      else if (effect.kind == EffectKind.DrainMana) side.drain += effect.value;
      else if (effect.kind == EffectKind.WeakenAttack) side.weakenAttack += effect.value;
      else if (effect.kind == EffectKind.WeakenDefense) side.weakenDefense += effect.value;
      else if (effect.kind == EffectKind.BoostAttack) side.boostAttack += effect.value;
      else if (effect.kind == EffectKind.BoostDefense) side.boostDefense += effect.value;
      else if (effect.kind == EffectKind.GrievousWound) side.grievous = true;
      else if (effect.kind == EffectKind.DelayedHeal) side.heal += effect.value;
      else if (effect.kind == EffectKind.DelayedGainMana) side.gainMana += effect.value;
    }
    player.hp -= side.burn * VALUE_SCALE;
    side.damageTaken += side.burn * VALUE_SCALE;
    player.mana = player.mana > side.drain ? player.mana - side.drain : int256(0);
  }

  /// @dev 第 3 步（v3）：对方本回合技能、组合造成的直接扣血（damage 是整数），当场扣，不看防御
  function _takeDirectDamage(PlayerState storage player, Side memory side, int256 damage) private {
    player.hp -= damage * VALUE_SCALE;
    side.damageTaken += damage * VALUE_SCALE;
  }

  /// @dev 第 4 步最后：加治疗（重伤时不生效）和回 Mana。v3 从 _applyPlays 里挪出来，不管这回合有没有行动都加，
  ///      因为到了回合的几回合后治疗 / 回 Mana 也在这里加（原来的治疗、回 Mana 只在行动了才会有，所以对它们没有区别）
  function _applyRecovery(PlayerState storage player, Side memory side) private {
    if (!side.grievous) player.hp += side.heal * VALUE_SCALE;
    player.mana += side.gainMana;
  }

  /// @dev 第 4 步：出牌加成（每张牌都加，辅助牌也加）、每张牌的攻防（增益、克制）、全防御的牌回多少 Mana。
  ///      sides 传双方：克制要看对方本回合的进攻牌和防御牌。治疗、回 Mana 在 _applyRecovery 里加（v3 挪出去的）
  function _applyPlays(MatchState storage s, uint256 p, Side[2] memory sides) private {
    Side memory side = sides[p];
    PlayerState storage player = s.players[p];
    (uint256[MAX_PLAYS_PER_ROUND] memory extra, uint256[MAX_PLAYS_PER_ROUND] memory multiplier) = _supportTotals(
      s.configVersion,
      side
    );

    uint256 count = side.plays.length;
    side.playAttack = new int256[](count);
    side.playDefense = new int256[](count);
    side.multiplier = new uint16[](count);
    side.counter = new uint16[](count);
    side.countered = new uint16[](count);

    for (uint256 j = 0; j < count; j++) {
      Play memory play = side.plays[j];
      _applyBonus(player, side, _bonusAt(player.slots[play.slot].cardId, s.configVersion));
      if (play.support != 0) continue; // 辅助牌的点数算在主牌上，自己不进攻、不防御、不回 Mana

      _applyCard(s.configVersion, side, sides[1 - p], j, extra[j], multiplier[j]);
    }
  }

  /// @dev 第 j 张（不是辅助的）牌的攻防，记进明细、累计到总攻防（一张牌只攻或防，另一个是 0）：
  ///      进攻的牌攻击 = (攻击点 + 收到的辅助点数 extra) × 增益倍率 multiplier × 克制攻击倍率，
  ///      防御的牌防御 = 防御点 × 增益倍率 × 被克制防御倍率（辅助点数不加到防御上；倍率都是百分比，乘出来正好是万分之一）。
  ///      防御的牌（有没有辅助都算）再算回多少 Mana
  function _applyCard(uint64 version, Side memory side, Side memory other, uint256 j, uint256 extra, uint256 multiplier)
    private
    view
  {
    Play memory play = side.plays[j];
    uint32 elementId = side.types[j].elementId;
    uint256 attackPoints = play.attack > 0 ? uint256(play.attack) + extra : 0;
    uint256 counter = attackPoints > 0 ? _attackCounter(version, elementId, other) : PERCENT;
    uint256 countered = play.defense > 0 ? _defenseCounter(version, elementId, other) : PERCENT;

    side.multiplier[j] = uint16(multiplier);
    side.counter[j] = uint16(counter);
    side.countered[j] = uint16(countered);
    side.playAttack[j] = int256(attackPoints * multiplier * counter);
    side.playDefense[j] = int256(uint256(play.defense) * multiplier * countered);
    side.attack += side.playAttack[j];
    side.defense += side.playDefense[j];
    if (attackPoints == 0) side.restore += _defenseRestore(side.types[j], play);
  }

  /// @dev 一张牌的出牌加成：HP（重伤时增加的不生效，减少的照常）、Mana（不低于 0）、攻击、防御（固定数，不乘倍率）
  function _applyBonus(PlayerState storage player, Side memory side, CardBonus memory bonus) private {
    if (bonus.hp < 0 || !side.grievous) player.hp += int256(bonus.hp) * VALUE_SCALE;
    player.mana += bonus.mana;
    if (player.mana < 0) player.mana = 0;
    side.attack += int256(bonus.attack) * VALUE_SCALE;
    side.defense += int256(bonus.defense) * VALUE_SCALE;
  }

  /// @dev 每张主牌收到的辅助点数（主牌进攻时加到攻击上，防御时不加）和增益倍率
  ///      （百分比：100 + Σ 辅助点数 × 相生表的每点加成）；不是主牌的增益倍率是 100
  function _supportTotals(uint64 version, Side memory side)
    private
    view
    returns (uint256[MAX_PLAYS_PER_ROUND] memory extra, uint256[MAX_PLAYS_PER_ROUND] memory multiplier)
  {
    for (uint256 j = 0; j < side.plays.length; j++) {
      multiplier[j] = PERCENT;
    }
    for (uint256 j = 0; j < side.plays.length; j++) {
      Play memory play = side.plays[j];
      if (play.support == 0) continue;

      uint256 target = play.support - 1;
      uint256 spend = uint256(play.attack) + play.defense;
      extra[target] += spend;
      multiplier[target] += spend * _generationPercent(version, side.types[j].elementId, side.types[target].elementId);
    }
  }

  /// @dev 一张进攻的牌（属性 elementId）的克制攻击倍率（百分比）：对方本回合不是辅助、分了防御的牌里，
  ///      被它克制的取最高的攻击加成，不叠加；没有被克制的、对方本回合没行动 → 100（不加）
  function _attackCounter(uint64 version, uint32 elementId, Side memory other) private view returns (uint256) {
    if (!other.acted) return PERCENT;
    uint256 best = 0;
    for (uint256 k = 0; k < other.plays.length; k++) {
      Play memory play = other.plays[k];
      if (play.support != 0 || play.defense == 0) continue;
      uint256 bonus = _counterAt(version, elementId, other.types[k].elementId).attackBonus;
      if (bonus > best) best = bonus;
    }
    return PERCENT + best;
  }

  /// @dev 一张防御的牌（属性 elementId）被克制后的防御倍率（百分比）：对方本回合不是辅助、分了攻击的牌里，
  ///      克制它的取最大的防御减弱，不叠加（对方几张牌克制它也只减一次）；没有被克制的、对方本回合没行动 → 100（不减）
  function _defenseCounter(uint64 version, uint32 elementId, Side memory other) private view returns (uint256) {
    if (!other.acted) return PERCENT;
    uint256 worst = 0;
    for (uint256 k = 0; k < other.plays.length; k++) {
      Play memory play = other.plays[k];
      if (play.support != 0 || play.attack == 0) continue;
      uint256 cut = _counterAt(version, other.types[k].elementId, elementId).defenseCut;
      if (cut > worst) worst = cut;
    }
    return PERCENT - worst;
  }

  /// @dev 一张防御的牌（有没有辅助都算）回多少 Mana。第一版只有默认公式：3 + Σ(回 Mana 技能本回合用的次数 × 点数)；
  ///      卡种写了别的公式编号也按默认算（新公式要部署新版规则合约）
  function _defenseRestore(AvaxGodsCardsV2.CardType memory cardType, Play memory play) private pure returns (int256 restore) {
    restore = DEFENSE_RESTORE;
    for (uint256 k = 0; k < play.skillUses.length; k++) {
      restore += int256(uint256(play.skillUses[k]) * cardType.skills[k].manaRestore);
    }
  }

  /// @dev 第 5 步：先算双方最后的总攻防（加攻击 / 加防御只在本回合有攻击 / 防御时才加，再减削弱，不低于 0），
  ///      再同时出伤害 = 对方总攻击 − 我方总防御，不低于 0
  function _applyDamage(MatchState storage s, Side[2] memory sides) private {
    for (uint256 p = 0; p < 2; p++) {
      Side memory side = sides[p];
      int256 attack = side.attack;
      if (attack > 0) attack += side.boostAttack * VALUE_SCALE;
      side.totalAttack = _floorZero(attack - side.weakenAttack * VALUE_SCALE);

      int256 defense = side.defense;
      if (defense > 0) defense += side.boostDefense * VALUE_SCALE;
      side.totalDefense = _floorZero(defense - side.weakenDefense * VALUE_SCALE);
    }
    for (uint256 p = 0; p < 2; p++) {
      int256 damage = _floorZero(sides[1 - p].totalAttack - sides[p].totalDefense);
      s.players[p].hp -= damage;
      sides[p].damageTaken += damage;
    }
  }

  /// @dev 第 7 步：去掉到本回合为止到期的效果（数组顺序不重要，用最后一个填空位）
  function _pruneEffects(PlayerState storage player, uint32 round) private {
    uint256 i = 0;
    while (i < player.effects.length) {
      if (player.effects[i].lastRound <= round) {
        player.effects[i] = player.effects[player.effects.length - 1];
        player.effects.pop();
      } else {
        i++;
      }
    }
  }

  /// @dev 第 7 步：判胜负。HP 归零的输（双方都归零算平局）；牌全部打完或打满 30 回合按终局判定
  function _judge(MatchState storage s) private view returns (uint8) {
    int256 hp0 = s.players[0].hp;
    int256 hp1 = s.players[1].hp;
    if (hp0 <= 0 && hp1 <= 0) return OUTCOME_DRAW;
    if (hp0 <= 0) return OUTCOME_PLAYER1_WINS;
    if (hp1 <= 0) return OUTCOME_PLAYER0_WINS;
    if (s.round >= MAX_ROUNDS || (_allCardsUsed(s.players[0]) && _allCardsUsed(s.players[1]))) {
      return _finalJudge(hp0, hp1);
    }
    return OUTCOME_ONGOING;
  }

  /// @dev 终局判定（用户 10-25 定：暂时比剩余 HP，以后可能改，改的时候部署新版规则合约）：HP 高的赢，一样就平局
  function _finalJudge(int256 hp0, int256 hp1) private pure returns (uint8) {
    if (hp0 > hp1) return OUTCOME_PLAYER0_WINS;
    if (hp1 > hp0) return OUTCOME_PLAYER1_WINS;
    return OUTCOME_DRAW;
  }

  /// @dev 一方本回合的明细（RoundDetail 事件用）；没行动的一方各张牌的数组是空的
  function _detailOf(uint256 p, Side memory side) private pure returns (SideDetail memory) {
    return SideDetail(
      uint8(p),
      side.playAttack,
      side.playDefense,
      side.multiplier,
      side.counter,
      side.countered,
      side.totalAttack,
      side.totalDefense
    );
  }

  // ---------------------------------------------------------------------------
  // 内部：小工具
  // ---------------------------------------------------------------------------

  /// @dev 玩家在 round 回合是不是「不能行动」（命中当回合的那条还没生效）
  function _hasStun(PlayerState storage player, uint32 round) private view returns (bool) {
    for (uint256 i = 0; i < player.effects.length; i++) {
      ActiveEffect storage effect = player.effects[i];
      if (effect.kind == EffectKind.Stun && effect.firstRound <= round) return true;
    }
    return false;
  }

  /// @dev 玩家携带的牌是不是全部失效了（原生值都用完）
  function _allCardsUsed(PlayerState storage player) private view returns (bool) {
    for (uint256 i = 0; i < player.slots.length; i++) {
      if (player.slots[i].pointsLeft != 0) return false;
    }
    return true;
  }

  /// @dev 小于 0 的按 0 算
  function _floorZero(int256 value) private pure returns (int256) {
    return value > 0 ? value : int256(0);
  }

  /// @dev 把 value 放进 list 的前 count 个里（已经有就不放），返回放完以后的个数
  function _addUnique(uint32[15] memory list, uint256 count, uint32 value) private pure returns (uint256) {
    for (uint256 i = 0; i < count; i++) {
      if (list[i] == value) return count;
    }
    list[count] = value;
    return count + 1;
  }

  /// @dev 卡种在某个配置版本时的出牌加成：从新往旧找第一条版本不超过 version 的记录，没有就是全 0
  function _bonusAt(uint256 cardId, uint64 version) private view returns (CardBonus memory) {
    BonusEntry[] storage list = _bonusHistory[cardId];
    for (uint256 i = list.length; i > 0; i--) {
      if (list[i - 1].version <= version) return list[i - 1].bonus;
    }
    return CardBonus(0, 0, 0, 0);
  }

  /// @dev 一组效果在某个配置版本时的值：从新往旧找第一条版本不超过 version 的记录，没有就是空
  function _effectsAt(EffectsEntry[] storage list, uint64 version) private view returns (SkillEffect[] memory) {
    for (uint256 i = list.length; i > 0; i--) {
      if (list[i - 1].version <= version) return list[i - 1].effects;
    }
    return new SkillEffect[](0);
  }

  /// @dev 规则设置在某个配置版本时的值：从新往旧找，没有记录就是默认值
  function _settingsAt(uint64 version) private view returns (RuleSettings memory) {
    for (uint256 i = _settingsHistory.length; i > 0; i--) {
      if (_settingsHistory[i - 1].version <= version) return _settingsHistory[i - 1].settings;
    }
    return RuleSettings(DEFAULT_START_HP, DEFAULT_SUPPORT_MAX, DEFAULT_SUPPORT_TOTAL_MAX);
  }

  /// @dev 克制表的一格在某个配置版本时的值：从新往旧找，没有记录就是全 0（不克制）
  function _counterAt(uint64 version, uint32 attacker, uint32 defender) private view returns (CounterEntry memory) {
    CounterEntry[] storage list = _counterHistory[_pairKey(attacker, defender)];
    for (uint256 i = list.length; i > 0; i--) {
      if (list[i - 1].version <= version) return list[i - 1];
    }
    return CounterEntry(0, 0, 0);
  }

  /// @dev 相生表的一格在某个配置版本时的值：从新往旧找，没有记录就是 0
  function _percentAt(PercentEntry[] storage list, uint64 version) private view returns (uint16) {
    for (uint256 i = list.length; i > 0; i--) {
      if (list[i - 1].version <= version) return list[i - 1].percent;
    }
    return 0;
  }

  /// @dev 属性 supporter 辅助属性 target 时每点加几成（百分比，0 = 不相生）
  function _generationPercent(uint64 version, uint32 supporter, uint32 target) private view returns (uint256) {
    return _percentAt(_generationHistory[_pairKey(supporter, target)], version);
  }

  /// @dev 追加一条效果历史记录
  function _pushEffects(EffectsEntry[] storage list, uint64 version, SkillEffect[] calldata effects) private {
    EffectsEntry storage entry = list.push();
    entry.version = version;
    for (uint256 i = 0; i < effects.length; i++) {
      entry.effects.push(effects[i]);
    }
  }

  /// @dev 检查技能编号在卡牌合约里存在
  function _checkSkill(uint32 skillId) private view {
    if (skillId == 0 || skillId > cards.skillCount()) revert UnknownSkill(skillId);
  }

  /// @dev 检查一对属性：两个属性编号在卡牌合约里都存在，并且不是同一个
  function _checkPair(uint32 elementA, uint32 elementB) private view {
    uint256 count = cards.elementCount();
    if (elementA == 0 || elementA > count) revert UnknownElement(elementA);
    if (elementB == 0 || elementB > count) revert UnknownElement(elementB);
    if (elementA == elementB) revert SameElement(elementA);
  }

  /// @dev 检查一组效果：最多 3 个；重伤、不能行动的数值必须是 0，其余数值是 1 ~ 10000；
  ///      治疗、回 Mana、直接扣血（v3）的持续回合必须是 0（当场生效），其余至少 1（几回合后生效的填的是几回合后）
  function _checkEffects(SkillEffect[] calldata effects) private pure {
    if (effects.length > MAX_EFFECTS_PER_ENTRY) revert TooManyEffects();
    for (uint256 i = 0; i < effects.length; i++) {
      SkillEffect calldata effect = effects[i];
      EffectKind kind = effect.kind;
      if (kind == EffectKind.None) revert InvalidEffect(i);
      bool valueless = kind == EffectKind.GrievousWound || kind == EffectKind.Stun;
      bool instant = kind == EffectKind.Heal || kind == EffectKind.GainMana || kind == EffectKind.DirectDamage;
      if (valueless ? effect.value != 0 : effect.value <= 0 || effect.value > MAX_EFFECT_VALUE) revert InvalidEffect(i);
      if (instant ? effect.duration != 0 : effect.duration == 0) revert InvalidEffect(i);
    }
  }

  /// @dev 一对编号的键（分先后：克制表、相生表用；组合表先排好较小的在前）
  function _pairKey(uint32 a, uint32 b) private pure returns (bytes32) {
    return keccak256(abi.encode(a, b));
  }

  /// @dev 不分先后的键：较小的编号在前
  function _unorderedKey(uint32 a, uint32 b) private pure returns (bytes32) {
    return a < b ? _pairKey(a, b) : _pairKey(b, a);
  }
}
