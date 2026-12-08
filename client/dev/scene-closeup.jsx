/**
 * 对战场景近看预览页（UI 重构，2026-11-14，开发用，不进游戏、不打包）：
 * 画仙山物件或客栈环境（不画手牌、小人），镜头放在哪、看向哪从网址里给。
 * 加 scene=kezhan 看客栈棋盒、灯笼与大堂；默认仍看仙山物件。
 * 用来看对战镜头里看不到或看不清的东西：台子下面的山石、立面的浮雕带、华表和铜鼎的细节。
 * 打开 http://localhost:5173/dev/scene-closeup.html?cam=0,0.5,21&look=0,-2.2,0&fov=40
 *   cam：镜头的位置（x,y,z）；look：镜头看向哪一点（x,y,z）；fov：视角（度）。写 cranePreview=1 会在近处显示一只持续扇翅的仙鹤，便于检查鹤身和羽翼贴图。
 * 全景远景是跟着对战镜头斜 45° 摆的，换了镜头会歪，所以这一页不画它，背景用场景的页面底色。
 * 这一期做完和整个 client/dev/ 文件夹一起删。
 */
import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { Canvas, useThree } from '@react-three/fiber';

import MagicCircle from '../src/components/battle/magicCircle';
import KezhanEnvironment from '../src/components/battle/environments/kezhan';
import { SceneAtmosphere } from '../src/components/battle/environments/common';
import ElementPillars from '../src/components/battle/environments/xianshan/Huabiao';
import { Censers, Petals } from '../src/components/battle/environments/xianshan/Props';
import { CloudPuffs, CloudSea, Cranes } from '../src/components/battle/environments/xianshan/Sky';
import { PanoramaEnvironment } from '../src/components/battle/environments/xianshan/Panorama';
import Terrace from '../src/components/battle/environments/xianshan/Terrace';
import { sceneOf } from '../src/components/battle/scenes';

// 都不写时的镜头：在我这边（+z）离台子 21、比台面略高，看向台子下沿
const DEFAULT_CAMERA = [0, 0.5, 21];
const DEFAULT_TARGET = [0, -2.2, 0];
const DEFAULT_FOV = 40;

// 云海从离台子中心多远开始变透明、到多远完全透明（和对战页一样）
const CLOUD_FADE = [11, 17];

/** 把网址里「x,y,z」这样的参数拆成三个数；没写或写得不对就用 fallback */
const vectorParam = (params, name, fallback) => {
  const numbers = (params.get(name) ?? '').split(',').map(Number);
  const valid = numbers.length === 3 && numbers.every((value) => Number.isFinite(value));
  return valid ? numbers : fallback;
};

// 网址里的参数只在打开页面时读一次
const PARAMS = new URLSearchParams(window.location.search);
const CAMERA = vectorParam(PARAMS, 'cam', DEFAULT_CAMERA);
const TARGET = vectorParam(PARAMS, 'look', DEFAULT_TARGET);
const FOV = Number(PARAMS.get('fov')) || DEFAULT_FOV;
const CRANE_PREVIEW = PARAMS.get('cranePreview') === '1';

/** 把镜头摆到网址给的位置、对准网址给的那一点 */
const CloseupCamera = () => {
  const { camera } = useThree();

  // 画布建好以后摆一次镜头
  useEffect(() => {
    camera.position.set(...CAMERA);
    camera.lookAt(...TARGET);
  }, [camera]);

  return null;
};

/** 预览页按场景选环境；仙山继续用不含全景远景的近看组合。 */
const Closeup = () => {
  const scene = sceneOf(PARAMS.get('scene') ?? 'xianshan');
  const [panoramaReady, setPanoramaReady] = useState(false);

  return (
    <div style={{ width: '100vw', height: '100vh', background: scene.page }}>
      <Canvas
        shadows="percentage"
        dpr={[1, 2]}
        gl={{ alpha: true, antialias: true }}
        camera={{ fov: FOV, near: 0.1, far: 100, position: CAMERA }}
      >
        <CloseupCamera />
        {scene.id === 'kezhan' ? (
          <>
            <KezhanEnvironment scene={scene} />
            <MagicCircle scene={scene} active={false} />
          </>
        ) : (
          <>
            <SceneAtmosphere scene={scene} withEnvironment={!panoramaReady} />
            <PanoramaEnvironment intensity={scene.light.env} onReady={setPanoramaReady} />
            <CloudSea scene={scene} fade={CLOUD_FADE} />
            <CloudPuffs />
            <Cranes preview={CRANE_PREVIEW} />
            <Terrace scene={scene} />
            <MagicCircle scene={scene} active={false} />
            <ElementPillars scene={scene} />
            <Censers />
            <Petals />
          </>
        )}
      </Canvas>
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')).render(<Closeup />);
