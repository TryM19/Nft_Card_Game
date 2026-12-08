// SPDX-License-Identifier: MIT

pragma solidity ^0.8.28;

import {ERC1155Holder} from '@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol';

import {AvaxGodsCardsV2} from './AvaxGodsCardsV2.sol';

/// @title CardPool
/// @notice 卡池（三项调整第 3 步，2026-11-03，见 docs/三项调整-进度.md）：管理员铸造好的卡投放进卡池，玩家限量领取，
///         让新手玩家及时补充卡牌。卡牌合约 v2 不动，卡池是一个单独的合约：
///   - 部署时卡池自己注册成玩家（卡牌合约规定只有注册玩家能收卡）
///   - 「投放」= 管理员用卡牌合约的 mint 铸造给卡池；别人转给卡池的卡也算进库存
///   - 「领取」= 卡池把卡转给玩家，所以卡牌合约「玩家之间转让」的总开关要开着
///   - 每个玩家每个卡种从卡池累计最多领 claimLimit 张（部署时是 8），管理员另外铸造给他的卡不算；
///     上限后台能改，改成 0 就等于暂停领取
///   - 没有「取回」：投放进来的卡收不回去（卡牌合约本来也没有销毁）
///   - 管理员就是卡牌合约的管理员（和对战合约、规则合约一样），卡牌合约交接管理员后这里跟着换
contract CardPool is ERC1155Holder {
  /// @notice 部署时的领取上限：每人每个卡种累计最多领几张
  uint256 public constant DEFAULT_CLAIM_LIMIT = 8;

  /// @notice 卡池在卡牌合约里注册的昵称
  string public constant NICKNAME = unicode'卡池';

  /// @dev 一个卡种在卡池里的情况（getPool 返回）
  struct PoolEntry {
    uint256 cardId; // 卡种编号
    uint256 available; // 卡池里还有几张
    uint256 totalClaimed; // 一共被领走几张
    uint256 claimed; // 查询的这个玩家累计领了几张
  }

  /// @notice 卡牌合约 v2
  AvaxGodsCardsV2 public immutable cards;

  /// @notice 每人每个卡种累计最多领几张，0 = 暂停领取
  uint256 public claimLimit;

  // 玩家 -> 卡种 -> 累计领了几张
  mapping(address => mapping(uint256 => uint256)) private _claimed;
  // 卡种 -> 一共被领走几张
  mapping(uint256 => uint256) private _totalClaimed;

  event Claimed(address indexed player, uint256 indexed cardId, uint256 amount);
  event ClaimLimitChanged(uint256 claimLimit);

  error NotAdmin(address account);
  error InvalidCardsContract(address cards);
  error NotRegisteredPlayer(address account);
  error TransfersDisabled();
  error ZeroAmount();
  error ExceedsClaimLimit(uint256 cardId, uint256 claimed, uint256 claimLimit);
  error NotEnoughInPool(uint256 cardId, uint256 available);
  error UnknownToken(address token);

  /// @dev 只有卡牌合约的管理员能调
  modifier onlyAdmin() {
    if (msg.sender != cards.owner()) revert NotAdmin(msg.sender);
    _;
  }

  /// @notice 部署时指定卡牌合约 v2；卡池马上注册成玩家，领取上限是 8
  /// @param cards_ 卡牌合约 v2 的地址，必须是合约
  constructor(AvaxGodsCardsV2 cards_) {
    if (address(cards_).code.length == 0) revert InvalidCardsContract(address(cards_));

    cards = cards_;
    claimLimit = DEFAULT_CLAIM_LIMIT;

    cards_.registerPlayer(NICKNAME);

    emit ClaimLimitChanged(DEFAULT_CLAIM_LIMIT);
  }

  // ---------------------------------------------------------------------------
  // 玩家：领取
  // ---------------------------------------------------------------------------

  /// @notice 从卡池领 amount 张 cardId 卡牌。要求：调用者是注册玩家；卡牌合约的转让开关开着；
  ///         这个卡种累计领的张数不超过上限；卡池里够
  function claim(uint256 cardId, uint256 amount) external {
    if (amount == 0) revert ZeroAmount();
    if (!cards.isPlayer(msg.sender)) revert NotRegisteredPlayer(msg.sender);
    if (!cards.transfersEnabled()) revert TransfersDisabled();

    uint256 claimedBefore = _claimed[msg.sender][cardId];
    if (claimedBefore + amount > claimLimit) revert ExceedsClaimLimit(cardId, claimedBefore, claimLimit);

    uint256 available = cards.balanceOf(address(this), cardId);
    if (available < amount) revert NotEnoughInPool(cardId, available);

    // 先记账再转卡：转给合约账户时会回调它，回调里再领也越不过上限
    _claimed[msg.sender][cardId] = claimedBefore + amount;
    _totalClaimed[cardId] += amount;

    cards.safeTransferFrom(address(this), msg.sender, cardId, amount, '');

    emit Claimed(msg.sender, cardId, amount);
  }

  // ---------------------------------------------------------------------------
  // 管理员：领取上限
  // ---------------------------------------------------------------------------

  /// @notice 改领取上限（每人每个卡种累计最多领几张）。改成 0 就等于暂停领取；
  ///         改小了，已经领超过新上限的玩家不会被收回，只是不能再领
  function setClaimLimit(uint256 newClaimLimit) external onlyAdmin {
    claimLimit = newClaimLimit;
    emit ClaimLimitChanged(newClaimLimit);
  }

  // ---------------------------------------------------------------------------
  // 查询
  // ---------------------------------------------------------------------------

  /// @notice player 累计从卡池领了几张 cardId 卡牌
  function claimedOf(address player, uint256 cardId) external view returns (uint256) {
    return _claimed[player][cardId];
  }

  /// @notice cardId 卡牌一共被领走几张
  function totalClaimed(uint256 cardId) external view returns (uint256) {
    return _totalClaimed[cardId];
  }

  /// @notice 一次读完每个卡种（编号 1 ~ 卡种数量）在卡池里还有几张、一共被领走几张、player 领了几张。
  ///         player 传零地址时「领了几张」都是 0（后台只看库存时用）
  function getPool(address player) external view returns (PoolEntry[] memory entries) {
    uint256 count = cards.cardTypeCount();
    entries = new PoolEntry[](count);

    for (uint256 i = 0; i < count; i++) {
      uint256 cardId = i + 1;
      entries[i] = PoolEntry({
        cardId: cardId,
        available: cards.balanceOf(address(this), cardId),
        totalClaimed: _totalClaimed[cardId],
        claimed: _claimed[player][cardId]
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 收卡（ERC-1155 回调）
  // ---------------------------------------------------------------------------

  /// @notice 收到一种卡时卡牌合约回调这里。只收卡牌合约 v2 的卡，别的 ERC-1155 转进来会回滚（免得卡死在这里）
  function onERC1155Received(
    address operator,
    address from,
    uint256 id,
    uint256 value,
    bytes memory data
  ) public override returns (bytes4) {
    if (msg.sender != address(cards)) revert UnknownToken(msg.sender);
    return super.onERC1155Received(operator, from, id, value, data);
  }

  /// @notice 批量收卡时卡牌合约回调这里。和 onERC1155Received 一样只收卡牌合约 v2 的卡
  function onERC1155BatchReceived(
    address operator,
    address from,
    uint256[] memory ids,
    uint256[] memory values,
    bytes memory data
  ) public override returns (bytes4) {
    if (msg.sender != address(cards)) revert UnknownToken(msg.sender);
    return super.onERC1155BatchReceived(operator, from, ids, values, data);
  }
}
