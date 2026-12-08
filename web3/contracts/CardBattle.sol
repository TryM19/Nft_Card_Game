// SPDX-License-Identifier: MIT

pragma solidity ^0.8.28;

import {AvaxGodsCardsV2, IBattleLock} from './AvaxGodsCardsV2.sol';

/// @notice 规则合约要实现的接口。对战合约只管流程，具体玩法（数值、合法性、结算、胜负）全部交给规则合约
interface IBattleRules {
  /// @notice 新对局开始（双方的携带卡已经由对战合约检查过：持有张数够、卡种可上场），在规则合约里建好初始状态
  function startMatch(uint256 matchId, uint256[8] calldata deck0, uint256[8] calldata deck1) external;

  /// @notice 检查亮牌内容的格式，格式不对就回滚。对战合约用 try/catch 调用，格式不对按「没行动」处理
  function checkMoveFormat(bytes calldata move) external view;

  /// @notice 结算一个回合。move 为空表示这个玩家本回合没行动（没盖牌、亮的牌格式不对）
  /// @return outcome 0 = 继续，1 = 玩家 0 胜，2 = 玩家 1 胜，3 = 平局
  function resolveRound(uint256 matchId, bytes calldata move0, bytes calldata move1) external returns (uint8 outcome);
}

/// @title CardBattle
/// @notice 对战合约（对战改造第 2 步，规则见 docs/对战改造-进度.md）：开房、加入、锁卡、盖牌 / 亮牌、超时、认输。
///
/// 一局的流程：
///   1. 玩家 0 用 createMatch 开房，同时交上携带的 8 张卡（同一卡种可以带多张，持有张数要够），这些卡从这时起锁住。
///   2. 玩家 1 用 joinMatch 加入并交上 8 张卡，对局开始，第 1 回合的盖牌期开始。
///   3. 每回合：盖牌期 30 秒内双方各提交「盖牌哈希」（commitMove）；双方都盖了、或盖牌期过了，进入亮牌期 15 秒，
///      盖过牌的人提交明文和随机数（revealMove）。该亮的都亮了就自动结算，进入下一回合。
///   4. 期限过了没人推进时，任何人都可以调 settle 推进（前端会自动调）。
///   5. 有人胜负已分、超时次数到上限、盖了牌不亮、认输，对局结束，双方的卡自动解锁。
///
/// 规则合约：每局开房时记下当时的规则合约，这局一直用它；管理员换规则合约只影响之后新开的对局。
/// 管理员：直接用卡牌合约的管理员（卡牌合约交接管理员时，这里跟着变），不单独设。
/// 合约故意不做成可升级代理；要大改就部署新版，并在卡牌合约里登记新地址。
contract CardBattle is IBattleLock {
  uint256 public constant DECK_SIZE = 8; // 每个玩家携带的卡牌数
  uint64 public constant COMMIT_WINDOW = 30; // 盖牌期（秒），10-30 从 15 改成 30
  uint64 public constant REVEAL_WINDOW = 15; // 亮牌期（秒）
  uint256 public constant MAX_NAME_BYTES = 96; // 房间名最长字节数

  uint8 public constant OUTCOME_ONGOING = 0;
  uint8 public constant OUTCOME_PLAYER0_WINS = 1;
  uint8 public constant OUTCOME_PLAYER1_WINS = 2;
  uint8 public constant OUTCOME_DRAW = 3;

  enum Status {
    None,
    Waiting, // 已开房，等人加入
    Active, // 进行中
    Finished, // 已结束
    Cancelled // 开房的人取消了
  }

  enum EndReason {
    None,
    Rules, // 规则合约判出胜负（HP 归零、终局判定）
    Timeout, // 连续超时次数到上限
    NoReveal, // 盖了牌不亮
    Forfeit // 认输
  }

  struct Match {
    string name; // 房间名
    address[2] players; // [开房的人, 加入的人]
    uint256[8][2] decks; // 双方携带的卡种编号
    Status status;
    address rules; // 这局用的规则合约（开房时记下）
    uint32 round; // 当前回合，从 1 开始
    uint64 commitDeadline; // 本回合盖牌截止时间
    uint64 revealDeadline; // 本回合亮牌截止时间；0 = 还没定（见 revealDeadlineOf）
    bytes32[2] commits; // 本回合双方的盖牌哈希，0 = 还没盖
    bool[2] revealed; // 本回合双方是否已亮牌
    bytes[2] moves; // 本回合双方亮出的牌（格式不对的存成空）
    uint8[2] timeouts; // 双方连续超时（没盖牌）的回合数
    address winner; // 结束后的胜者，零地址 = 平局
    EndReason endReason;
    uint64 createdAt;
    uint64 endedAt;
  }

  /// @notice 卡牌合约（v2）
  AvaxGodsCardsV2 public immutable cards;

  /// @notice 新开的对局用的规则合约（管理员设置）
  address public rules;

  /// @notice 连续超时几个回合判负（管理员可改，默认 3）
  uint8 public timeoutLimit = 3;

  Match[] private _matches; // 对局编号 = 下标 + 1

  /// @notice 玩家当前所在的对局编号（等人加入或进行中），0 = 不在对局中
  mapping(address => uint256) public activeMatchOf;

  event RulesChanged(address indexed rules);
  event TimeoutLimitChanged(uint8 limit);
  event MatchCreated(uint256 indexed matchId, address indexed creator, string name, address rules);
  event MatchCancelled(uint256 indexed matchId);
  event MatchStarted(uint256 indexed matchId, address indexed player0, address indexed player1);
  event RoundStarted(uint256 indexed matchId, uint32 round, uint64 commitDeadline);
  event MoveCommitted(uint256 indexed matchId, uint32 round, address indexed player);
  event MoveRevealed(uint256 indexed matchId, uint32 round, address indexed player, bytes move, bool wellFormed);
  event RoundResolved(uint256 indexed matchId, uint32 round, uint8 outcome);
  event MatchEnded(uint256 indexed matchId, address winner, EndReason reason);

  error NotAdmin(address account);
  error InvalidRules(address rules);
  error RulesNotSet();
  error InvalidTimeoutLimit();
  error InvalidName();
  error NotRegisteredPlayer(address account);
  error AlreadyInMatch(address player, uint256 matchId);
  error CardNotPlayable(uint256 cardId);
  error NotEnoughCards(uint256 cardId, uint256 needed, uint256 owned);
  error UnknownMatch(uint256 matchId);
  error WrongStatus(uint256 matchId, Status status);
  error NotCreator();
  error CannotJoinOwnMatch();
  error NotInMatch(address account);
  error CommitClosed();
  error AlreadyCommitted();
  error EmptyCommit();
  error NothingToReveal();
  error RevealNotOpen();
  error RevealClosed();
  error CommitMismatch();
  error NothingToSettle();

  /// @dev 只有卡牌合约的管理员能调
  modifier onlyAdmin() {
    if (msg.sender != cards.owner()) revert NotAdmin(msg.sender);
    _;
  }

  /// @notice 部署时指定卡牌合约（v2）。规则合约要部署后由管理员用 setRules 设置
  constructor(AvaxGodsCardsV2 cards_) {
    cards = cards_;
  }

  // ---------------------------------------------------------------------------
  // 管理员
  // ---------------------------------------------------------------------------

  /// @notice 设置新开对局用的规则合约（只影响之后开房的对局）。不能是没有代码的地址
  function setRules(address newRules) external onlyAdmin {
    if (newRules.code.length == 0) revert InvalidRules(newRules);
    rules = newRules;
    emit RulesChanged(newRules);
  }

  /// @notice 设置连续超时几个回合判负，至少 1。对进行中的对局也立即生效
  function setTimeoutLimit(uint8 limit) external onlyAdmin {
    if (limit == 0) revert InvalidTimeoutLimit();
    timeoutLimit = limit;
    emit TimeoutLimitChanged(limit);
  }

  // ---------------------------------------------------------------------------
  // 开房、取消、加入
  // ---------------------------------------------------------------------------

  /// @notice 开房并交上携带的 8 张卡（卡种编号，可以重复）。这些卡从现在起锁住，直到对局结束或取消
  /// @param name 房间名，1 ~ 96 字节，可以和别的房间重名
  function createMatch(string calldata name, uint256[8] calldata deck) external returns (uint256 matchId) {
    if (rules == address(0)) revert RulesNotSet();
    uint256 nameLength = bytes(name).length;
    if (nameLength == 0 || nameLength > MAX_NAME_BYTES) revert InvalidName();
    _checkPlayer(msg.sender);
    _checkDeck(msg.sender, deck);

    Match storage m = _matches.push();
    m.name = name;
    m.players[0] = msg.sender;
    m.decks[0] = deck;
    m.status = Status.Waiting;
    m.rules = rules;
    m.createdAt = uint64(block.timestamp);

    matchId = _matches.length;
    activeMatchOf[msg.sender] = matchId;
    emit MatchCreated(matchId, msg.sender, name, rules);
  }

  /// @notice 开房的人在没人加入前取消对局，卡牌解锁
  function cancelMatch(uint256 matchId) external {
    Match storage m = _getMatch(matchId);
    _requireStatus(matchId, m, Status.Waiting);
    if (msg.sender != m.players[0]) revert NotCreator();

    m.status = Status.Cancelled;
    m.endedAt = uint64(block.timestamp);
    activeMatchOf[msg.sender] = 0;
    emit MatchCancelled(matchId);
  }

  /// @notice 加入等人的对局并交上携带的 8 张卡，对局开始，第 1 回合的盖牌期开始
  function joinMatch(uint256 matchId, uint256[8] calldata deck) external {
    Match storage m = _getMatch(matchId);
    _requireStatus(matchId, m, Status.Waiting);
    if (msg.sender == m.players[0]) revert CannotJoinOwnMatch();
    _checkPlayer(msg.sender);
    _checkDeck(msg.sender, deck);

    m.players[1] = msg.sender;
    m.decks[1] = deck;
    m.status = Status.Active;
    activeMatchOf[msg.sender] = matchId;

    IBattleRules(m.rules).startMatch(matchId, m.decks[0], deck);
    emit MatchStarted(matchId, m.players[0], msg.sender);
    _startRound(matchId, m, 1);
  }

  // ---------------------------------------------------------------------------
  // 盖牌、亮牌、推进、认输
  // ---------------------------------------------------------------------------

  /// @notice 盖牌：提交本回合出牌内容的哈希（commitHash 算出来的），盖牌期内每回合只能交一次。
  ///         不想出牌也要盖（盖一个空的出牌），否则算超时
  function commitMove(uint256 matchId, bytes32 commitment) external {
    Match storage m = _getMatch(matchId);
    _requireStatus(matchId, m, Status.Active);
    uint256 seat = _seat(m, msg.sender);
    if (block.timestamp > m.commitDeadline) revert CommitClosed();
    if (m.commits[seat] != bytes32(0)) revert AlreadyCommitted();
    if (commitment == bytes32(0)) revert EmptyCommit();

    m.commits[seat] = commitment;
    if (m.commits[1 - seat] != bytes32(0)) {
      m.revealDeadline = uint64(block.timestamp) + REVEAL_WINDOW; // 双方都盖了，亮牌期从现在开始
    }
    emit MoveCommitted(matchId, m.round, msg.sender);
  }

  /// @notice 亮牌：提交出牌明文和盖牌时用的随机数。双方都盖了牌、或盖牌期过了才能亮。
  ///         该亮的都亮了就自动结算本回合
  function revealMove(uint256 matchId, bytes calldata move, bytes32 salt) external {
    Match storage m = _getMatch(matchId);
    _requireStatus(matchId, m, Status.Active);
    uint256 seat = _seat(m, msg.sender);
    if (m.commits[seat] == bytes32(0) || m.revealed[seat]) revert NothingToReveal();
    if (!_commitPhaseOver(m)) revert RevealNotOpen();
    if (block.timestamp > revealDeadlineOf(matchId)) revert RevealClosed();
    if (commitHash(matchId, m.round, msg.sender, move, salt) != m.commits[seat]) revert CommitMismatch();

    bool wellFormed = true;
    try IBattleRules(m.rules).checkMoveFormat(move) {} catch {
      wellFormed = false;
    }
    m.revealed[seat] = true;
    m.moves[seat] = wellFormed ? move : bytes('');
    emit MoveRevealed(matchId, m.round, msg.sender, move, wellFormed);

    if (_readyToResolve(m)) _resolveRound(matchId, m);
  }

  /// @notice 期限过了没人推进时，任何人都可以调用：
  ///         - 盖牌期过了、盖过牌的人都亮了（或没人盖牌）→ 结算本回合（没盖牌的人算超时）
  ///         - 亮牌期过了还有人没亮 → 没亮的人判负（双方都没亮算平局）
  function settle(uint256 matchId) external {
    Match storage m = _getMatch(matchId);
    _requireStatus(matchId, m, Status.Active);

    if (_readyToResolve(m)) {
      _resolveRound(matchId, m);
      return;
    }
    if (_commitPhaseOver(m) && block.timestamp > revealDeadlineOf(matchId)) {
      bool missing0 = m.commits[0] != bytes32(0) && !m.revealed[0];
      bool missing1 = m.commits[1] != bytes32(0) && !m.revealed[1];
      _endMatch(matchId, m, _loserToWinner(m, missing0, missing1), EndReason.NoReveal);
      return;
    }
    revert NothingToSettle();
  }

  /// @notice 认输：对手直接获胜
  function forfeit(uint256 matchId) external {
    Match storage m = _getMatch(matchId);
    _requireStatus(matchId, m, Status.Active);
    uint256 seat = _seat(m, msg.sender);
    _endMatch(matchId, m, m.players[1 - seat], EndReason.Forfeit);
  }

  // ---------------------------------------------------------------------------
  // 查询
  // ---------------------------------------------------------------------------

  /// @notice 盖牌哈希的算法（前端也可以自己算）：绑定了对战合约地址、链、对局、回合、玩家，换个地方用不了
  function commitHash(uint256 matchId, uint32 round, address player, bytes calldata move, bytes32 salt)
    public
    view
    returns (bytes32)
  {
    return keccak256(abi.encode(address(this), block.chainid, matchId, round, player, move, salt));
  }

  /// @notice 本回合的亮牌截止时间：双方都盖了牌时是第二个人盖牌时间 + 15 秒；
  ///         只有一方或没人盖牌时是盖牌截止时间 + 15 秒
  function revealDeadlineOf(uint256 matchId) public view returns (uint64) {
    Match storage m = _getMatch(matchId);
    if (m.revealDeadline != 0) return m.revealDeadline;
    return m.commitDeadline + REVEAL_WINDOW;
  }

  /// @notice 读取一局的全部信息
  function getMatch(uint256 matchId) external view returns (Match memory) {
    return _getMatch(matchId);
  }

  /// @notice 对局总数（对局编号是 1 ~ 这个数）
  function matchCount() external view returns (uint256) {
    return _matches.length;
  }

  /// @notice 分页读取对局：从编号 fromId 开始最多 count 局（大厅列表用）
  function getMatches(uint256 fromId, uint256 count) external view returns (Match[] memory list) {
    if (fromId == 0) fromId = 1;
    uint256 total = _matches.length;
    if (count == 0 || fromId > total) return new Match[](0);
    uint256 end = fromId + count - 1;
    if (end > total) end = total;
    list = new Match[](end - fromId + 1);
    for (uint256 id = fromId; id <= end; id++) list[id - fromId] = _matches[id - 1];
  }

  /// @notice 卡牌合约转让时调用：player 的 cardId 卡牌被所在对局锁住了几张（携带了几张就锁几张）
  function lockedBalance(address player, uint256 cardId) external view returns (uint256 locked) {
    uint256 matchId = activeMatchOf[player];
    if (matchId == 0) return 0;
    Match storage m = _matches[matchId - 1];
    uint256 seat = m.players[0] == player ? 0 : 1;
    for (uint256 i = 0; i < DECK_SIZE; i++) {
      if (m.decks[seat][i] == cardId) locked++;
    }
  }

  // ---------------------------------------------------------------------------
  // 内部
  // ---------------------------------------------------------------------------

  /// @dev 按编号取对局，不存在就回滚
  function _getMatch(uint256 matchId) private view returns (Match storage) {
    if (matchId == 0 || matchId > _matches.length) revert UnknownMatch(matchId);
    return _matches[matchId - 1];
  }

  /// @dev 要求对局处于某个状态
  function _requireStatus(uint256 matchId, Match storage m, Status expected) private view {
    if (m.status != expected) revert WrongStatus(matchId, m.status);
  }

  /// @dev account 在这局里的座位（0 或 1），不在这局就回滚
  function _seat(Match storage m, address account) private view returns (uint256) {
    if (account == m.players[0]) return 0;
    if (account == m.players[1]) return 1;
    revert NotInMatch(account);
  }

  /// @dev 开房 / 加入前检查：在卡牌合约里注册过，而且不在别的对局里
  function _checkPlayer(address account) private view {
    if (!cards.isPlayer(account)) revert NotRegisteredPlayer(account);
    uint256 current = activeMatchOf[account];
    if (current != 0) revert AlreadyInMatch(account, current);
  }

  /// @dev 检查携带的 8 张卡：卡种都可以上场；每个卡种携带的张数不超过持有的张数
  function _checkDeck(address player, uint256[8] calldata deck) private view {
    for (uint256 i = 0; i < DECK_SIZE; i++) {
      uint256 cardId = deck[i];
      if (!cards.isPlayable(cardId)) revert CardNotPlayable(cardId);
      uint256 needed = 0;
      for (uint256 j = 0; j < DECK_SIZE; j++) {
        if (deck[j] == cardId) needed++;
      }
      uint256 owned = cards.balanceOf(player, cardId);
      if (owned < needed) revert NotEnoughCards(cardId, needed, owned);
    }
  }

  /// @dev 盖牌期是否已经结束：双方都盖了，或者盖牌截止时间过了
  function _commitPhaseOver(Match storage m) private view returns (bool) {
    bool bothCommitted = m.commits[0] != bytes32(0) && m.commits[1] != bytes32(0);
    return bothCommitted || block.timestamp > m.commitDeadline;
  }

  /// @dev 本回合能不能结算了：盖牌期结束，而且盖过牌的人都亮了
  function _readyToResolve(Match storage m) private view returns (bool) {
    if (!_commitPhaseOver(m)) return false;
    for (uint256 i = 0; i < 2; i++) {
      if (m.commits[i] != bytes32(0) && !m.revealed[i]) return false;
    }
    return true;
  }

  /// @dev 开始第 round 回合：清掉上一回合的盖牌 / 亮牌，盖牌期从现在开始
  function _startRound(uint256 matchId, Match storage m, uint32 round) private {
    m.round = round;
    m.commitDeadline = uint64(block.timestamp) + COMMIT_WINDOW;
    m.revealDeadline = 0;
    delete m.commits;
    delete m.revealed;
    delete m.moves;
    emit RoundStarted(matchId, round, m.commitDeadline);
  }

  /// @dev 结算本回合：先记超时（没盖牌 +1，盖了就清零），到上限就判负；否则交给规则合约结算
  function _resolveRound(uint256 matchId, Match storage m) private {
    bool out0;
    bool out1;
    for (uint256 i = 0; i < 2; i++) {
      if (m.commits[i] == bytes32(0)) {
        m.timeouts[i] += 1;
      } else {
        m.timeouts[i] = 0;
      }
    }
    out0 = m.timeouts[0] >= timeoutLimit;
    out1 = m.timeouts[1] >= timeoutLimit;
    if (out0 || out1) {
      _endMatch(matchId, m, _loserToWinner(m, out0, out1), EndReason.Timeout);
      return;
    }

    uint32 round = m.round;
    uint8 outcome = IBattleRules(m.rules).resolveRound(matchId, m.moves[0], m.moves[1]);
    emit RoundResolved(matchId, round, outcome);

    if (outcome == OUTCOME_ONGOING) {
      _startRound(matchId, m, round + 1);
    } else if (outcome == OUTCOME_PLAYER0_WINS) {
      _endMatch(matchId, m, m.players[0], EndReason.Rules);
    } else if (outcome == OUTCOME_PLAYER1_WINS) {
      _endMatch(matchId, m, m.players[1], EndReason.Rules);
    } else {
      _endMatch(matchId, m, address(0), EndReason.Rules);
    }
  }

  /// @dev 按「谁输了」算出胜者：只有一方输 → 另一方胜；双方都输 → 平局（零地址）
  function _loserToWinner(Match storage m, bool lose0, bool lose1) private view returns (address) {
    if (lose0 && lose1) return address(0);
    return lose0 ? m.players[1] : m.players[0];
  }

  /// @dev 结束对局：记下胜者和原因，双方离开对局（卡牌随之解锁）
  function _endMatch(uint256 matchId, Match storage m, address winner, EndReason reason) private {
    m.status = Status.Finished;
    m.winner = winner;
    m.endReason = reason;
    m.endedAt = uint64(block.timestamp);
    activeMatchOf[m.players[0]] = 0;
    activeMatchOf[m.players[1]] = 0;
    emit MatchEnded(matchId, winner, reason);
  }
}
