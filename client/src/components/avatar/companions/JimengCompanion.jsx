/** 即梦原画网格。游戏和审核页共用同一份 GLB 及其中的局部待机、迈步动画。 */
import React, { useLayoutEffect, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createCompanionActor } from './companionActor';

import ember from '../../../assets/companions/ember.glb?url';
import bubble from '../../../assets/companions/bubble.glb?url';
import pebble from '../../../assets/companions/pebble.glb?url';
import starfox from '../../../assets/companions/starfox.glb?url';

const FILES = { ember, bubble, pebble, starfox };

/** 同款伙伴共享几何和贴图，每只拥有独立的形变权重、闪色和动画时钟。 */
export default function JimengCompanion({ kind, motionRef }) {
  const gltf = useLoader(GLTFLoader, Object.hasOwn(FILES, kind) ? FILES[kind] : ember);
  const mount = useRef();
  const actor = useRef();
  useLayoutEffect(() => {
    const parent = mount.current;
    const model = createCompanionActor(gltf, kind);
    parent.add(model.root);
    actor.current = model;
    return () => {
      actor.current = null;
      parent.remove(model.root);
      model.dispose();
    };
  }, [gltf, kind]);

  useFrame((_, delta) => {
    actor.current?.update(motionRef.current, delta);
  });

  return <group ref={mount} dispose={null} />;
}
