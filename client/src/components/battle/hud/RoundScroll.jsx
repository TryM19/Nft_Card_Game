/**
 * 回合轴（UI 重构 3.2，2026-11-10，docs/UI重构-进度.md）：挂在画面顶上正中的一幅小绢轴，写第几回合、什么阶段、还剩几秒；
 * 左右两头各一枚小印，是我和对方这回合的状态：还没盖牌是空印框，盖了牌是朱砂印（仙山里印文是「契」），亮了牌是青玉色的「亮」字印。
 * 绢轴下沿横着一炷香：盖牌期、亮牌期开始时是整根，随着倒计时从右往左烧短，烧到头就是时间到；
 * 盖牌期只剩最后几秒（到了自动盖牌的时候）秒数变成朱砂色。
 * 原来这些是右边一栏最上面的一块黑底文字（「训练场」第 1 回合 / 盖牌期 14 秒 / 你：还没盖牌 对方：已盖牌）；讲的事实没变。
 * 对局的名字（「训练场」这种）挪到了左边「规则」挂牌打开的那一页里，这里放在鼠标悬停的说明上。
 */
import React from 'react';

const DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

/** 1 ~ 99 的数写成汉字：三、十、十七、二十、三十一（对局最多 30 回合）；别的数照原样写 */
export const chineseNumber = (value) => {
  if (!Number.isInteger(value) || value < 1 || value > 99) return String(value);

  const tens = Math.floor(value / 10);
  const ones = value % 10;
  if (tens === 0) return DIGITS[ones];

  const head = tens === 1 ? '十' : `${DIGITS[tens]}十`;
  return ones === 0 ? head : `${head}${DIGITS[ones]}`;
};

/**
 * 一头的小印：status 是「已亮牌」「已盖牌」「还没盖牌」；who 是「你」或对方的称呼；stamp 是盖牌印上的字。
 * 小号（compact）只留印和称呼，状态写在悬停说明里
 */
const Seat = ({ who, status, stamp, compact }) => {
  let state = 'is-empty';
  let mark = '';

  if (status === '已盖牌') {
    state = 'is-sealed';
    mark = stamp;
  }

  if (status === '已亮牌') {
    state = 'is-open';
    mark = '亮';
  }

  return (
    <div className="hud-scroll__seat" title={`${who}：${status}`}>
      <span className={`hud-stamp ${state}`} aria-hidden="true">{mark}</span>
      <span className="hud-scroll__who">{who}</span>
      {!compact && <span className="hud-scroll__status">{status}</span>}
    </div>
  );
};

/**
 * round：第几回合；phase：阶段（盖牌期 / 亮牌期 / 结算中 / 等推进 / 已结束）；countdown：这个阶段还剩几秒（没有倒计时是 0）；
 * total：这个阶段一共多少秒（算香烧到哪用；没有倒计时是 0）；urgent：是不是只剩最后几秒了；
 * myStatus / theirStatus：双方这回合的状态；theirName：对方怎么称呼；stamp：盖牌印上的字（场景的叫法）；
 * matchName：对局的名字；compact：窄屏用的小号
 */
const RoundScroll = ({
  round, phase, countdown, total, urgent, myStatus, theirStatus, theirName = '对方', stamp, matchName, compact = false,
}) => {
  const burning = countdown > 0 && total > 0;
  const left = burning ? Math.max(0, Math.min(1, countdown / total)) : 0;

  return (
    <div className={`hud-scroll ${compact ? 'is-compact' : ''}`} title={matchName ? `对局「${matchName}」` : undefined}>
      <div className="hud-scroll__rod hud-scroll__rod--top" />

      <div className="hud-scroll__silk">
        <Seat who="你" status={myStatus} stamp={stamp} compact={compact} />

        <div className="hud-scroll__center">
          <p className="hud-scroll__round">第{chineseNumber(round)}回合</p>
          <p className={`hud-scroll__phase ${urgent ? 'is-urgent' : ''}`}>
            {phase}
            {countdown > 0 && (
              <>
                <span className="hud-scroll__dot" aria-hidden="true" />
                剩 <b className="hud-scroll__count">{countdown}</b> 秒
              </>
            )}
          </p>
        </div>

        <Seat who={theirName} status={theirStatus} stamp={stamp} compact={compact} />

        {/* 一炷香：剩下的时间有多长香就有多长，烧过的那段是一线香灰，香头一点火星 */}
        {burning && (
          <div className="hud-incense" aria-hidden="true">
            <div className="hud-incense__stick" style={{ width: `${left * 100}%` }}>
              <span className="hud-incense__ember" />
            </div>
          </div>
        )}
      </div>

      <div className="hud-scroll__rod hud-scroll__rod--bottom" />
    </div>
  );
};

export default RoundScroll;
