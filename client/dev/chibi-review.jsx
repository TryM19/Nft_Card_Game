/** 四款仙山伙伴的开发审核页。一个画布同时绘制四个游戏模型，单款可转身和放大。 */
import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { Canvas, useThree } from '@react-three/fiber';

import Avatar from '../src/components/avatar/Avatar';
import { StudioEnvironment } from '../src/components/avatar/parts';
import { AVATARS, AVATAR_ACTIONS } from '../src/avatars/catalog';
import './chibi-review.css';

// 拾牌在棋盘中触发。展示时也使用同一动作编号，便于一并核对。
const ACTIONS = [...AVATAR_ACTIONS.slice(0, 2), { id: 'pick', name: '拾牌' }, ...AVATAR_ACTIONS.slice(2)];
const DIRECTIONS = [
  { name: '正面', angle: 0 }, { name: '左侧', angle: -90 },
  { name: '背面', angle: 180 }, { name: '右侧', angle: 90 },
];
const MOBILE = '(max-width: 740px)';
const INITIAL = new URLSearchParams(window.location.search);

/** 读到有效角色编号才进入特写，未知或省略时显示合览。 */
const fromQuery = (param, list, fallback) => (
  list.some(({ id }) => id === INITIAL.get(param)) ? INITIAL.get(param) : fallback
);

/** 玉台放在模型足下，贴地阴影由正式 Avatar 组件绘制。 */
const Plinth = () => (
  <group position-y={-0.055}>
    <mesh>
      <cylinderGeometry args={[0.77, 0.80, 0.10, 64]} />
      <meshStandardMaterial color="#435753" roughness={0.69} metalness={0.23} />
    </mesh>
    <mesh position-y={-0.035}>
      <cylinderGeometry args={[0.80, 0.795, 0.012, 64]} />
      <meshStandardMaterial color="#c6ab75" roughness={0.42} metalness={0.56} />
    </mesh>
  </group>
);

/** 按与 DOM 格子一致的行列摆模型。居中点给头顶动作和底部名称各留出空间。 */
const Specimens = ({ avatars, columns, focus, angle, zoom, action, take }) => {
  const { viewport } = useThree();
  const rows = Math.ceil(avatars.length / columns);
  const width = viewport.width / columns;
  const height = viewport.height / rows;
  const scale = Math.min(width / 1.98, height / 2.22) * (focus ? zoom / 100 : 1);

  return (
    <>
      <StudioEnvironment intensity={0.46} />
      <hemisphereLight args={['#fbf6e8', '#6a8490', 0.95]} />
      <directionalLight position={[2.3, 4.5, 4.0]} color="#fff2df" intensity={1.45} />
      <directionalLight position={[-2.5, 2.0, -2.5]} color="#afecff" intensity={1.55} />
      {avatars.map((avatar, i) => {
        const col = i % columns;
        const row = Math.floor(i / columns);
        const x = (col + 0.5) * width - viewport.width * 0.5;
        const center = viewport.height * 0.5 - (row + 0.5) * height;
        const y = center - scale * 0.68;

        return (
          <group key={avatar.id} position={[x, y, 0]} scale={scale} rotation-x={0.16}>
            <Plinth />
            <Avatar kind={avatar.id} chibi facing={angle * Math.PI / 180} action={action} actionKey={take} />
          </group>
        );
      })}
    </>
  );
};

/** 拖动经过正后方后从另一侧继续转动，角度仍在滑杆可表示的范围内。 */
const wrappedAngle = (degrees) => ((Math.round(degrees) + 180) % 360 + 360) % 360 - 180;

/** 合览里点角色进入细看。提供等效滑杆，键盘和触屏均可转动模型。 */
const ChibiReview = () => {
  const [kind, setKind] = useState(() => fromQuery('kind', AVATARS, ''));
  const [action, setAction] = useState(() => fromQuery('action', ACTIONS, 'idle'));
  const [take, setTake] = useState(0);
  const [angle, setAngle] = useState(() => {
    const value = Number(INITIAL.get('angle'));
    return Number.isFinite(value) ? Math.round(Math.max(-180, Math.min(180, value))) : 0;
  });
  const [zoom, setZoom] = useState(100);
  const [narrow, setNarrow] = useState(() => window.matchMedia(MOBILE).matches);
  const drag = useRef(null);
  const selected = AVATARS.find((avatar) => avatar.id === kind);
  const avatars = selected ? [selected] : AVATARS;
  const columns = selected ? 1 : narrow ? 2 : AVATARS.length;

  // 布局自动适应桌面四列和手机两列。相机和点选格子共享这一个列数。
  useEffect(() => {
    const query = window.matchMedia(MOBILE);
    const onChange = (event) => setNarrow(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // 保留当前角色、动作和朝向，复制地址后可打开同一特写。
  useEffect(() => {
    const url = new URL(window.location.href);
    if (kind) url.searchParams.set('kind', kind);
    else url.searchParams.delete('kind');
    if (action === 'idle') url.searchParams.delete('action');
    else url.searchParams.set('action', action);
    if (angle === 0) url.searchParams.delete('angle');
    else url.searchParams.set('angle', String(angle));
    window.history.replaceState(null, '', url);
  }, [kind, action, angle]);

  /** 更换角色时保留观察方向，方便比较四款的同一侧。 */
  const select = (id) => {
    drag.current = null;
    setKind(id);
    setZoom(100);
    setTake((value) => value + 1);
  };

  /** 同一动作也可连续触发，重播按键和动作选择共用此入口。 */
  const play = (id) => {
    setAction(id);
    setTake((value) => value + 1);
  };

  /** 特写画布只捕获一次主指针拖动，垂直滑动仍可滚动手机页面。 */
  const startTurn = (event) => {
    if (!selected || event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, angle };
  };

  /** 水平拖过一个画幅可观察完整一圈。 */
  const turn = (event) => {
    if (drag.current?.id !== event.pointerId) return;
    const distance = (event.clientX - drag.current.x) / event.currentTarget.clientWidth;
    setAngle(wrappedAngle(drag.current.angle + distance * 360));
  };

  return (
    <main className="chibi-review">
      <header className="chibi-header">
        <h1>仙山灵伴</h1>
        <a href={selected ? `/dev/xianshan-preview.html?companion=${selected.id}` : '/dev/xianshan-preview.html'}>
          仙山棋盘 <span aria-hidden="true">↗</span>
        </a>
      </header>
      <nav className="chibi-tabs" aria-label="选择审核角色">
        <button type="button" aria-pressed={!selected} onClick={() => select('')}>四款合览</button>
        {AVATARS.map((avatar) => (
          <button key={avatar.id} type="button" aria-pressed={kind === avatar.id} onClick={() => select(avatar.id)}>
            {avatar.name}
          </button>
        ))}
      </nav>
      <section className="chibi-stage" data-focus={Boolean(selected)} aria-label={selected?.name ?? '四款伙伴同台'}
        style={{ '--columns': columns, '--rows': Math.ceil(avatars.length / columns) }}>
        <div className="chibi-papers" aria-hidden="true">
          {avatars.map((avatar) => <div key={avatar.id} data-kind={avatar.id} />)}
        </div>
        <div className="chibi-canvas" onPointerDown={startTurn} onPointerMove={turn}
          onLostPointerCapture={() => { drag.current = null; }}>
          <Canvas orthographic dpr={[1, 1.5]} camera={{ position: [0, 0, 18], zoom: 96, near: 0.1, far: 60 }}
            gl={{ alpha: true, antialias: true }} fallback={<p>浏览器需要启用 WebGL 才能查看动态模型。</p>}>
            <Specimens avatars={avatars} columns={columns} focus={selected} angle={angle}
              zoom={zoom} action={action} take={take} />
          </Canvas>
        </div>
        {!selected && (
          <div className="chibi-hitgrid">
            {avatars.map((avatar) => (
              <button key={avatar.id} type="button" aria-label={`查看${avatar.name}特写`} onClick={() => select(avatar.id)}>
                <span>{avatar.name}</span><span className="chibi-expand" aria-hidden="true">↗</span>
              </button>
            ))}
          </div>
        )}
        {selected && <h2 className="chibi-name">{selected.name}</h2>}
      </section>
      <section className="chibi-camera" aria-label="角色朝向">
        <div className="chibi-directions" role="group" aria-label="选择朝向">
          {DIRECTIONS.map((direction) => (
            <button key={direction.name} type="button" aria-pressed={wrappedAngle(angle) === wrappedAngle(direction.angle)}
              onClick={() => setAngle(direction.angle)}>{direction.name}</button>
          ))}
        </div>
        <label>转身 <input type="range" min="-180" max="180" value={angle}
          aria-valuetext={`${angle} 度`} onChange={(event) => setAngle(Number(event.target.value))} /></label>
        {selected && <label>缩放 <input type="range" min="75" max="140" value={zoom}
          aria-valuetext={`${zoom}%`} onChange={(event) => setZoom(Number(event.target.value))} /></label>}
        <button type="button" onClick={() => { setAngle(0); setZoom(100); }}>复位</button>
      </section>
      <section className="chibi-actions" aria-label="动作审核">
        <h2>动作</h2>
        <div className="chibi-action-list">
          {ACTIONS.map((item) => (
            <button key={item.id} type="button" aria-pressed={action === item.id}
              onClick={() => play(item.id)}>{item.name}</button>
          ))}
        </div>
        <button className="chibi-repeat" type="button" onClick={() => play(action)}>↻ 重播</button>
      </section>
    </main>
  );
};

// 开发热更新沿用同一 React 根；入口被移除时释放画布。
const root = import.meta.hot?.data.root ?? ReactDOM.createRoot(document.getElementById('root'));
if (import.meta.hot) {
  import.meta.hot.data.root = root;
  import.meta.hot.prune((data) => {
    data.root?.unmount();
    delete data.root;
  });
}
root.render(<ChibiReview />);
