/* eslint-disable no-plusplus */
/* eslint-disable no-param-reassign */
import { getAssets } from '../assets/assetStore';

// https://codepen.io/meodai/pen/OVVzBb\

/** 播放一段音效（clip 是音频地址），返回 audio.play() 的 Promise */
export const playAudio = (clip) => {
  const audio = new Audio();
  audio.src = clip;

  return audio.play();
};

const prefixes = ['webkit', 'moz', 'ms', ''];

/** 给元素加带浏览器前缀的事件监听（webkitAnimationEnd、animationend 等），兼容老浏览器 */
function prefixedEvent(element, type, callback) {
  for (let p = 0; p < prefixes.length; p++) {
    if (!prefixes[p]) type = type.toLowerCase();
    element.addEventListener(prefixes[p] + type, callback, false);
  }
}

/** 给元素设置位移 + 缩放 + 旋转；percent 为 true 时位移单位用 %，否则用 px */
function transform($e, xValue, yValue, scaleValue, rotationValue, percent) {
  const x = xValue || 0;
  const y = yValue || 0;
  const scale = scaleValue || 1;
  const unit = percent ? '%' : 'px';
  const rotation = rotationValue || 0;

  const transfromString = `translate(${
    x
  }${unit
  }, ${
    y
  }${unit
  }) `
    + `scale(${
      scale
    }) `
    + `rotate(${
      rotation
    }deg)`;

  $e.style.webkitTransform = transfromString;
  $e.style.MozTransform = transfromString;
  $e.style.transform = transfromString;
}

/** 创建一个粒子元素（外层 particle、内层 sparcle），放在 (x, y) 并按 scale 缩放 */
function createParticle(x, y, scale) {
  const $particle = document.createElement('i');
  const $sparcle = document.createElement('i');

  $particle.className = 'particle';
  $sparcle.className = 'sparcle';

  transform($particle, x, y, scale);
  $particle.appendChild($sparcle);

  return $particle;
}

/** 往容器里放 11 个粒子组成一次爆炸，粒子动画播完后自动移除 */
function explode($container) {
  const particles = [];

  particles.push(createParticle(0, 0, 1));
  particles.push(createParticle(50, -15, 0.4));
  particles.push(createParticle(50, -105, 0.2));
  particles.push(createParticle(-10, -60, 0.8));
  particles.push(createParticle(-10, 60, 0.4));
  particles.push(createParticle(-50, -60, 0.2));
  particles.push(createParticle(-50, -15, 0.75));
  particles.push(createParticle(-100, -15, 0.4));
  particles.push(createParticle(-100, -15, 0.2));
  particles.push(createParticle(-100, -115, 0.2));
  particles.push(createParticle(80, -15, 0.1));

  particles.forEach((particle) => {
    $container.appendChild(particle);

    prefixedEvent(particle, 'AnimationEnd', function () {
      const self = this;

      setTimeout(() => {
        requestAnimationFrame(() => {
          $container.removeChild(self);
        });
      }, 100);
    });

    document.querySelectorAll('.container').forEach((el) => el.remove());
  });
}

/** 在页面坐标 (x, y) 创建一组爆炸（容器 + 粒子），trans 控制整组的偏移、缩放、旋转 */
function exolpodeGroup(x, y, trans) {
  const $container = document.createElement('div');

  $container.className = 'container';
  $container.style.top = `${y}px`;
  $container.style.left = `${x}px`;

  transform($container, trans.x, trans.y, trans.scale, trans.r, true);

  explode($container);
  return $container;
}

/** 受伤特效：在 (event.pageX, event.pageY) 依次放出三组爆炸，同时播放爆炸音效 */
export function sparcle(event) {
  const explosions = [];

  explosions.push(
    exolpodeGroup(event.pageX, event.pageY, { scale: 1, x: -50, y: -50, r: 0 }),
  );

  explosions.push(
    exolpodeGroup(event.pageX, event.pageY, {
      scale: 0.5,
      x: -30,
      y: -50,
      r: 180,
    }),
  );

  explosions.push(
    exolpodeGroup(event.pageX, event.pageY, {
      scale: 0.5,
      x: -50,
      y: -20,
      r: -90,
    }),
  );

  requestAnimationFrame(() => {
    playAudio(getAssets().ui.explosion);

    explosions.forEach((boum, i) => {
      setTimeout(() => {
        document.body.appendChild(boum);
      }, i * 100);
    });
  });
}
