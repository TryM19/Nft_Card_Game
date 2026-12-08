// SPDX-License-Identifier: MIT

pragma solidity ^0.8.28;

import {AvaxGodsCardsV2} from './AvaxGodsCardsV2.sol';
import {IBattleRules} from './CardBattle.sol';

/// @title BattleRulesV1
/// @notice 规则合约第一版（对战改造第 2 步，规则见 docs/对战改造-进度.md）。
///         对战合约只管流程，每局的数值状态（HP、Mana、每张牌剩下的原生值和技能次数、身上的效果）存在这里，
///         每回合由对战合约调 resolveRound 结算。
///
/// 写死的公共数值（用户 10-26 定）：开局 HP 100、Mana 15（没有上限）；出牌统一消耗 3；
/// 全防御的牌回 3；没行动的回合 +1 Mana；每回合最多出 3 张；打满 30 回合进入终局判定。
///
/// 管理员可改的表（用户 10-25 ~ 10-26 定，只影响之后开局的对局）：
///   - 卡种出牌加成（HP、Mana、攻击、防御），每次出这张牌都加
///   - 技能效果（种类 + 数值 + 持续回合）
///   - 技能组合：同一玩家同一回合用了技能 A 和技能 B，额外触发的效果（第一版表是空的）
/// 每次修改都把 configVersion 加 1 并留下历史记录；每局开局时记下当时的 configVersion，结算时按那个版本查表。
///
/// 属性克制：用户还没定怎么算，这一版不做；定了以后部署新版规则合约，管理员在对战合约里切换过去。
///
/// 一回合的结算顺序（减益从本回合就生效，只有「不能行动」从下一回合起，用户 10-26 定）：
///   1. 检查双方亮的牌（不合法、被「不能行动」、没出牌 → 本回合算没行动），合法的扣 Mana、扣原生值和技能次数
///   2. 双方技能和技能组合的效果同时生效：减益挂到对方身上（含本回合；「不能行动」从下一回合起），治疗先记下
///   3. 算身上本回合有效的效果：持续掉血、扣 Mana 立即扣；削弱攻防、重伤用于本回合后面的计算
///   4. 出牌加成和治疗（重伤时 HP 的增加不生效）；累计攻击、防御
///   5. 伤害 = 我方总攻击 − 对方总防御（本回合刚被「不能行动」命中的一方，攻防照常按本回合分配的算）
///   6. 回 Mana：只分了防御的牌回 3 + 本回合用的回 Mana 技能点数；没行动的回合 +1
///   7. 去掉到期的效果；判胜负（HP 归零；双方都归零算平局；牌全部打完或打满 30 回合按终局判定：比剩余 HP）
contract BattleRulesV1 is IBattleRules {
  int256 public constant START_HP = 100;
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

  uint8 private constant OUTCOME_ONGOING = 0;
  uint8 private constant OUTCOME_PLAYER0_WINS = 1;
  uint8 private constant OUTCOME_PLAYER1_WINS = 2;
  uint8 private constant OUTCOME_DRAW = 3;

  /// @dev 效果种类。Heal 作用于自己、当场生效；其余作用于对方，从本回合起持续 duration 个回合
  enum EffectKind {
    None,
    Heal, // 治疗：自己 HP + value（被重伤时无效）
    Burn, // 持续掉血：每回合 HP − value
    GrievousWound, // 重伤：期间卡牌对 HP 的治疗（Heal、出牌加成的 HP）不生效
    WeakenAttack, // 削弱攻击：总攻击 − value
    WeakenDefense, // 削弱防御：总防御 − value
    Stun, // 不能行动：从下一回合起，持续 duration 回合不能出牌（命中的那一回合照常）
    DrainMana // 扣 Mana：每回合 Mana − value（不会低于 0）
  }

  /// @dev 卡种的出牌加成，每次出这张牌都加（可以是负数）
  struct CardBonus {
    int32 hp;
    int32 mana;
    int32 attack;
    int32 defense;
  }

  /// @dev 一个效果。Heal 的 duration 必须是 0；其余至少 1（含生效的那个回合）
  struct SkillEffect {
    EffectKind kind;
    int32 value;
    uint8 duration;
  }

  struct BonusEntry {
    uint64 version;
    CardBonus bonus;
  }

  struct EffectsEntry {
    uint64 version;
    SkillEffect[] effects;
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
    uint32 firstRound; // 「不能行动」是命中的下一回合，其余就是命中的回合
    uint32 lastRound;
  }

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

  /// @dev 出牌内容（亮牌时 abi.encode(Move)；空字节或没有出牌 = 本回合不出牌）
  struct Play {
    uint8 slot; // 第几张携带的牌（0 ~ 7）
    uint8 attack; // 这次分到攻击的原生值
    uint8 defense; // 这次分到防御的原生值（攻击 + 防御至少 1，不超过剩下的原生值）
    uint8[] skillUses; // 这张牌第 k 个技能本回合用几次（可以比技能数短，缺的按 0）
  }

  struct Move {
    Play[] plays;
  }

  /// @dev 结算一回合时每一方的临时数据
  struct Side {
    bool acted; // 本回合行动合法
    Play[] plays;
    AvaxGodsCardsV2.CardType[] types; // plays 对应的卡种
    int256 cost; // 本回合要扣的 Mana
    int256 heal; // 技能治疗（第 4 步统一加）
    int256 attack;
    int256 defense;
    int256 restore; // 全防御的牌回的 Mana
    int256 burn;
    int256 drain;
    int256 weakenAttack;
    int256 weakenDefense;
    bool grievous;
    int256 damageTaken;
  }

  /// @notice 卡牌合约（v2），读卡种数据、认管理员
  AvaxGodsCardsV2 public immutable cards;
  /// @notice 对战合约，只有它能开局和结算
  address public immutable battle;

  /// @notice 配置版本：每次改加成、技能效果、组合表都加 1
  uint64 public configVersion;

  mapping(uint256 => BonusEntry[]) private _bonusHistory; // 卡种编号 → 历史
  mapping(uint32 => EffectsEntry[]) private _skillHistory; // 技能编号 → 历史
  mapping(bytes32 => EffectsEntry[]) private _comboHistory; // 组合 → 历史
  mapping(bytes32 => bool) private _comboKnown;
  ComboPair[] private _comboPairs; // 配置过的组合（后台列表用）

  mapping(uint256 => MatchState) private _states; // 对局编号 → 状态

  event CardBonusSet(uint64 indexed version, uint256 indexed cardId, CardBonus bonus);
  event SkillEffectsSet(uint64 indexed version, uint32 indexed skillId, SkillEffect[] effects);
  event ComboEffectsSet(uint64 indexed version, uint32 indexed skillA, uint32 indexed skillB, SkillEffect[] effects);
  event MatchStateCreated(uint256 indexed matchId, uint64 configVersion);
  event RoundResolved(
    uint256 indexed matchId,
    uint32 round,
    bool[2] acted,
    int256[2] damageTaken,
    int256[2] hp,
    int256[2] mana,
    uint8 outcome
  );

  error NotBattle(address account);
  error NotAdmin(address account);
  error MatchAlreadyStarted(uint256 matchId);
  error UnknownMatch(uint256 matchId);
  error UnknownCard(uint256 cardId);
  error UnknownSkill(uint32 skillId);
  error SameSkill(uint32 skillId);
  error TooManyEffects();
  error InvalidEffect(uint256 index);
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

    bytes32 key = _comboKey(skillA, skillB);
    if (!_comboKnown[key]) {
      _comboKnown[key] = true;
      _comboPairs.push(ComboPair(skillA, skillB));
    }
    uint64 version = ++configVersion;
    _pushEffects(_comboHistory[key], version, effects);
    emit ComboEffectsSet(version, skillA, skillB, effects);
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
    return _effectsAt(_comboHistory[_orderedComboKey(skillA, skillB)], configVersion);
  }

  /// @notice 技能组合在某个配置版本时的效果
  function getComboEffectsAt(uint32 skillA, uint32 skillB, uint64 version) external view returns (SkillEffect[] memory) {
    return _effectsAt(_comboHistory[_orderedComboKey(skillA, skillB)], version);
  }

  /// @notice 配置过的全部技能组合（包括后来取消的，取消的效果是空数组）
  function getComboPairs() external view returns (ComboPair[] memory) {
    return _comboPairs;
  }

  /// @notice 一局的数值状态（HP、Mana、每张牌剩下的原生值和技能次数、身上的效果），前端显示用
  function getMatchState(uint256 matchId) external view returns (MatchState memory) {
    return _states[matchId];
  }

  // ---------------------------------------------------------------------------
  // 对战合约调用
  // ---------------------------------------------------------------------------

  /// @notice 新对局开始：双方 HP 100、Mana 15，每张牌的原生值和技能次数按卡种满值，记下当前配置版本
  function startMatch(uint256 matchId, uint256[8] calldata deck0, uint256[8] calldata deck1) external onlyBattle {
    MatchState storage s = _states[matchId];
    if (s.started) revert MatchAlreadyStarted(matchId);
    s.started = true;
    s.configVersion = configVersion;
    s.round = 1;
    _initPlayer(s.players[0], deck0);
    _initPlayer(s.players[1], deck1);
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

    Side[2] memory sides;
    sides[0].plays = _decodeMove(move0);
    sides[1].plays = _decodeMove(move1);

    // 1. 检查并支付
    for (uint256 p = 0; p < 2; p++) {
      sides[p].acted = _validate(s.players[p], sides[p], s.round);
      if (sides[p].acted) _pay(s.players[p], sides[p]);
    }
    // 2. 技能和组合的效果
    for (uint256 p = 0; p < 2; p++) {
      if (sides[p].acted) _applySkills(s, p, sides[p]);
    }
    // 3. 身上有效的效果
    for (uint256 p = 0; p < 2; p++) {
      _evaluateEffects(s.players[p], sides[p], s.round);
    }
    // 4. 出牌加成、治疗、攻防
    for (uint256 p = 0; p < 2; p++) {
      if (sides[p].acted) _applyPlays(s, p, sides[p]);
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
    if (outcome == OUTCOME_ONGOING) s.round += 1;
  }

  // ---------------------------------------------------------------------------
  // 内部：开局
  // ---------------------------------------------------------------------------

  /// @dev 一个玩家的开局状态：HP、Mana、8 张牌的原生值和技能次数
  function _initPlayer(PlayerState storage player, uint256[8] calldata deck) private {
    player.hp = START_HP;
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

  /// @dev 第 1 步：检查一方的出牌是否合法（只读，不改状态）。合法时记下卡种和要扣的 Mana。
  ///      不出牌、被「不能行动」、出牌超过 3 张、同一张牌出两次、原生值不够、技能次数不够、Mana 不够 → 不合法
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

  /// @dev 第 1 步：合法的一方扣 Mana、扣原生值、扣技能次数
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

  /// @dev 第 2 步：一方本回合用的技能（用几次就生效几次）和技能组合（每对一次）的效果
  function _applySkills(MatchState storage s, uint256 p, Side memory side) private {
    uint32[15] memory used; // 本回合用到的技能编号（去重），最多 3 张 × 5 个
    uint256 usedCount = 0;
    for (uint256 j = 0; j < side.plays.length; j++) {
      Play memory play = side.plays[j];
      for (uint256 k = 0; k < play.skillUses.length; k++) {
        uint8 uses = play.skillUses[k];
        if (uses == 0) continue;
        uint32 skillId = side.types[j].skills[k].skillId;
        _applyEffects(s, p, side, _effectsAt(_skillHistory[skillId], s.configVersion), uses);
        if (!_contains(used, usedCount, skillId)) used[usedCount++] = skillId;
      }
    }
    for (uint256 a = 0; a < usedCount; a++) {
      for (uint256 b = a + 1; b < usedCount; b++) {
        bytes32 key = _orderedComboKey(used[a], used[b]);
        _applyEffects(s, p, side, _effectsAt(_comboHistory[key], s.configVersion), 1);
      }
    }
  }

  /// @dev 让一组效果生效 times 次：治疗记到自己身上（第 4 步再加），其余挂到对方身上，从本回合起持续 duration 回合
  ///      （「不能行动」从下一回合起持续 duration 回合，用户 10-26 定）。
  ///      同一个效果用 n 次只挂一条记录：可以累加的（持续掉血、削弱攻防、扣 Mana）数值乘 n，
  ///      开关类的（重伤、不能行动）挂一条就够。这样技能次数再多，一回合挂的记录数也有上限，
  ///      不会让触发结算的那一方（可能是对手）付很高的手续费
  function _applyEffects(MatchState storage s, uint256 p, Side memory side, SkillEffect[] memory effects, uint8 times) private {
    for (uint256 i = 0; i < effects.length; i++) {
      SkillEffect memory effect = effects[i];
      if (effect.kind == EffectKind.Heal) {
        side.heal += int256(effect.value) * int256(uint256(times));
        continue;
      }
      bool isSwitch = effect.kind == EffectKind.GrievousWound || effect.kind == EffectKind.Stun;
      int32 value = isSwitch ? int32(0) : effect.value * int32(uint32(times));
      uint32 firstRound = effect.kind == EffectKind.Stun ? s.round + 1 : s.round;
      s.players[1 - p].effects.push(ActiveEffect(effect.kind, value, firstRound, firstRound + effect.duration - 1));
    }
  }

  /// @dev 第 3 步：汇总身上本回合有效的效果，持续掉血和扣 Mana 立即生效（「不能行动」在第 1 步检查出牌时起作用，这里不管）
  function _evaluateEffects(PlayerState storage player, Side memory side, uint32 round) private {
    for (uint256 i = 0; i < player.effects.length; i++) {
      ActiveEffect storage effect = player.effects[i];
      if (effect.firstRound > round) continue;
      if (effect.kind == EffectKind.Burn) side.burn += effect.value;
      else if (effect.kind == EffectKind.DrainMana) side.drain += effect.value;
      else if (effect.kind == EffectKind.WeakenAttack) side.weakenAttack += effect.value;
      else if (effect.kind == EffectKind.WeakenDefense) side.weakenDefense += effect.value;
      else if (effect.kind == EffectKind.GrievousWound) side.grievous = true;
    }
    player.hp -= side.burn;
    side.damageTaken += side.burn;
    player.mana = player.mana > side.drain ? player.mana - side.drain : int256(0);
  }

  /// @dev 第 4 步：出牌加成（重伤时 HP 的增加不生效）、技能治疗、累计攻防、算全防御的牌回多少 Mana
  function _applyPlays(MatchState storage s, uint256 p, Side memory side) private {
    PlayerState storage player = s.players[p];
    for (uint256 j = 0; j < side.plays.length; j++) {
      Play memory play = side.plays[j];
      CardBonus memory bonus = _bonusAt(player.slots[play.slot].cardId, s.configVersion);
      if (bonus.hp < 0 || !side.grievous) player.hp += bonus.hp;
      player.mana += bonus.mana;
      if (player.mana < 0) player.mana = 0;
      side.attack += int256(uint256(play.attack)) + bonus.attack;
      side.defense += int256(uint256(play.defense)) + bonus.defense;
      if (play.attack == 0) side.restore += _defenseRestore(side.types[j], play);
    }
    if (!side.grievous) player.hp += side.heal;
  }

  /// @dev 一张只分了防御的牌回多少 Mana。第一版只有默认公式：3 + Σ(回 Mana 技能本回合用的次数 × 点数)；
  ///      卡种写了别的公式编号也按默认算（新公式要部署新版规则合约）
  function _defenseRestore(AvaxGodsCardsV2.CardType memory cardType, Play memory play) private pure returns (int256 restore) {
    restore = DEFENSE_RESTORE;
    for (uint256 k = 0; k < play.skillUses.length; k++) {
      restore += int256(uint256(play.skillUses[k]) * cardType.skills[k].manaRestore);
    }
  }

  /// @dev 第 5 步：双方同时出伤害 = 我方总攻击（减去被削弱的）− 对方总防御（减去被削弱的），不低于 0
  function _applyDamage(MatchState storage s, Side[2] memory sides) private {
    int256[2] memory attack;
    int256[2] memory defense;
    for (uint256 p = 0; p < 2; p++) {
      attack[p] = _floorZero(sides[p].attack - sides[p].weakenAttack);
      defense[p] = _floorZero(sides[p].defense - sides[p].weakenDefense);
    }
    for (uint256 p = 0; p < 2; p++) {
      int256 damage = _floorZero(attack[1 - p] - defense[p]);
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

  /// @dev list 的前 count 个里有没有 value
  function _contains(uint32[15] memory list, uint256 count, uint32 value) private pure returns (bool) {
    for (uint256 i = 0; i < count; i++) {
      if (list[i] == value) return true;
    }
    return false;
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

  /// @dev 追加一条效果历史记录
  function _pushEffects(EffectsEntry[] storage list, uint64 version, SkillEffect[] calldata effects) private {
    EffectsEntry storage entry = list.push();
    entry.version = version;
    for (uint256 i = 0; i < effects.length; i++) entry.effects.push(effects[i]);
  }

  /// @dev 检查技能编号在卡牌合约里存在
  function _checkSkill(uint32 skillId) private view {
    if (skillId == 0 || skillId > cards.skillCount()) revert UnknownSkill(skillId);
  }

  /// @dev 检查一组效果：最多 3 个；治疗、持续掉血、削弱攻防、扣 Mana 的数值是 1 ~ 10000，重伤、不能行动的数值必须是 0；
  ///      治疗的持续回合必须是 0（当场生效），其余至少 1
  function _checkEffects(SkillEffect[] calldata effects) private pure {
    if (effects.length > MAX_EFFECTS_PER_ENTRY) revert TooManyEffects();
    for (uint256 i = 0; i < effects.length; i++) {
      SkillEffect calldata effect = effects[i];
      EffectKind kind = effect.kind;
      if (kind == EffectKind.None) revert InvalidEffect(i);
      bool valueless = kind == EffectKind.GrievousWound || kind == EffectKind.Stun;
      if (valueless ? effect.value != 0 : effect.value <= 0 || effect.value > MAX_EFFECT_VALUE) revert InvalidEffect(i);
      if (kind == EffectKind.Heal ? effect.duration != 0 : effect.duration == 0) revert InvalidEffect(i);
    }
  }

  /// @dev 组合的键（要求 skillA < skillB）
  function _comboKey(uint32 skillA, uint32 skillB) private pure returns (bytes32) {
    return keccak256(abi.encode(skillA, skillB));
  }

  /// @dev 不分先后的组合键
  function _orderedComboKey(uint32 skillA, uint32 skillB) private pure returns (bytes32) {
    return skillA < skillB ? _comboKey(skillA, skillB) : _comboKey(skillB, skillA);
  }
}
