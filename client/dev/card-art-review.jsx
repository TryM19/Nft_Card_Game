/**
 * 六张卡牌的开发审核页，把原始构图和相同仙山拱窗里的两种取景放在一行。
 * 与棋盘开发预览共享卡图地址。
 */
import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';

import { CARD_ART_CANDIDATES } from './card-art-candidates';

/** 每幅图保留独立的加载状态，读取失败时仍可对照同一卡位的其余两幅图。 */
const ArtFigure = ({ name, label, url, portrait = false }) => {
  const [failed, setFailed] = useState(false);
  const caption = portrait ? '竖版原图' : label;
  const media = url && !failed ? (
    <img src={url} alt={`${name} · ${caption}`} onError={() => setFailed(true)} />
  ) : (
    <span className="review-placeholder">{url ? '图像读取失败' : '尚待入库'}</span>
  );

  return (
    <figure className={portrait ? 'review-source' : 'review-window'}>
      <figcaption>{caption}</figcaption>
      {portrait && url ? (
        <a
          className="review-portrait"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`打开${name}原图`}
        >
          {media}
        </a>
      ) : (
        <div className={portrait ? 'review-portrait' : 'review-crop'}>{media}</div>
      )}
    </figure>
  );
};

/** 左右两个拱窗应用相同的边缘遮罩、黑漆底色和居中铺满规则。 */
const Candidate = ({ card }) => (
  <article>
    <h2>{card.name}</h2>
    <div className="review-comparison">
      <ArtFigure name={card.name} url={card.originalUrl} portrait />
      <ArtFigure name={card.name} url={card.originalUrl} label="原图居中裁切" />
      <ArtFigure name={card.name} url={card.battleUrl} label="调优后的取景" />
    </div>
  </article>
);

/** 在同一页集中审核六个卡位，棋盘链接打开同批素材的实战尺寸预览。 */
const ArtReview = () => (
  <main>
    <header>
      <div>
        <h1>卡牌插画集中审核</h1>
        <p>仙山实战拱窗为 348 × 212，点击竖图可查看原件。</p>
      </div>
      <a className="review-board-link" href="/dev/xianshan-preview.html?art=candidates">
        在仙山棋盘查看 <span aria-hidden="true">↗</span>
      </a>
    </header>
    {CARD_ART_CANDIDATES.map((card) => <Candidate key={card.id} card={card} />)}
  </main>
);

// 批量更新卡图时，多个入口版本可同时载入，共用同一个 React 根节点。
const root = import.meta.hot?.data.root ?? ReactDOM.createRoot(document.getElementById('root'));
if (import.meta.hot) {
  import.meta.hot.data.root = root;
  // Vite 在模块移除后仍保留 data；再次挂载时需要新建根节点。
  import.meta.hot.prune((data) => {
    data.root?.unmount();
    delete data.root;
  });
}

root.render(<ArtReview />);
