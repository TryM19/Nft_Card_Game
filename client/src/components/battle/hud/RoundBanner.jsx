/**
 * 回合开始横幅（UI 重构 3.4，2026-11-12，docs/UI重构-进度.md）：新回合开始时，画面正中展开一幅手卷——
 * 两根黑漆金头的轴并在正中，往两边拉开，露出中间裱好的绢面，字像墨洇开一样显出来；停一会儿两根轴再合上、收走，一共 2 秒。
 * 绢面上写「第三回合」和「盖牌期还剩 28 秒」；第 1 回合大字写「对战开始」，「第一回合」写在下面那一行。
 * 和顶上那幅小的回合轴（hud/RoundScroll）是同一种东西：轴、绢、裱边的颜色都从场景来。
 * 原来是 components/battle/RoundBanner.jsx（深紫底的横条、金色渐变字），那个文件没动，对战页改成引入这一个；
 * 讲的事实没变，只有两处写法跟着界面改了：回合数写成汉字（和回合轴一样）；第 1 回合的「对战开始」从小字换成大字。
 * 不挡鼠标：横幅放着的时候照样可以让小人去拿牌。不依赖 three.js。
 */
import React from 'react';

import MomentLayer from './MomentLayer';
import { chineseNumber } from './RoundScroll';

/**
 * scene：这局用的场景；layout：hud/layout.js 的 hudLayout 算出来的排法（界面的大小、两边栏的宽）；
 * round：第几回合；seconds：盖牌期还剩几秒（跟着倒数：刚打开页面时链和本机的时差还没估出来，第一次拿到的秒数可能不准）；
 * onDone：放完了（外面把横幅拿掉）
 */
const RoundBanner = ({ scene, layout, round, seconds, onDone }) => {
  const opening = round === 1;
  const roundText = `第${chineseNumber(round)}回合`;
  const title = opening ? '对战开始' : roundText;

  /** 绢面自己的动画放完了（里面的字放完不算，它的事件也会传到这里）：通知外面把横幅拿掉 */
  const handleEnd = (event) => {
    if (event.target === event.currentTarget) onDone();
  };

  return (
    <MomentLayer scene={scene} layout={layout}>
      {/* 这一幅只是给眼睛看的：回合、阶段、秒数在顶上的回合轴里一直有，读屏软件不用再念一遍 */}
      <div className="hud-banner" aria-hidden="true">
        <div className="hud-banner__silk" onAnimationEnd={handleEnd}>
          <span className="hud-banner__fret hud-banner__fret--top" />

          <div className="hud-banner__ink">
            <p className="hud-banner__title" style={{ '--hud-banner-chars': title.length }}>{title}</p>
            <span className="hud-banner__rule" />
            <p className="hud-banner__sub">
              {opening && (
                <>
                  {roundText}
                  <span className="hud-banner__dot" />
                </>
              )}
              盖牌期还剩
              <b className="hud-banner__count">{seconds}</b>
              秒
            </p>
          </div>

          <span className="hud-banner__fret hud-banner__fret--bottom" />
        </div>

        <span className="hud-banner__rod hud-banner__rod--left" />
        <span className="hud-banner__rod hud-banner__rod--right" />
      </div>
    </MomentLayer>
  );
};

export default RoundBanner;
