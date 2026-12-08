/** 焰灵：围着奶油色脸盘的火鬃、卷焰尾和短脚。走路时鬃尖颤动，扑击时火舌向后压。 */
import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

import { GemEyes, motionTime, Oval, Plume, Stroke } from './sculpt';

const FIRE = [[0, '#9a3032'], [0.30, '#ed4832'], [0.58, '#ff842d'], [0.83, '#ffd36c'], [1, '#fff2ad']];
const COAT = [[0, '#a43e35'], [0.34, '#f07232'], [0.82, '#ffb34e'], [1, '#ffd780']];
const MANE = [
  [0, 0, 0, 0.05, 0.05], [0.02, 0.12, 0, 0.135, 0.085], [0.09, 0.25, -0.01, 0.115, 0.071],
  [0.15, 0.35, -0.025, 0.064, 0.04], [0.12, 0.48, -0.035, 0, 0],
];
const TAIL = [
  [0, 0, 0, 0.053, 0.05], [0.12, 0.01, -0.13, 0.072, 0.07], [0.29, 0.13, -0.19, 0.115, 0.10],
  [0.36, 0.28, -0.18, 0.12, 0.09], [0.34, 0.41, -0.13, 0.062, 0.046], [0.40, 0.54, -0.11, 0, 0],
];
const BROW = [[0.09, 0.105, 0.272], [0.145, 0.154, 0.265], [0.207, 0.155, 0.247]];
const COLLAR = [[0, 0, 0, 0.04, 0.026], [0.034, -0.043, 0.017, 0.069, 0.040],
  [0.052, -0.098, 0.028, 0.044, 0.027], [0.046, -0.162, 0.031, 0, 0]];
const HONEY = [[0, '#cd6436'], [0.46, '#f6a94c'], [1, '#ffe39a']];
const GRIN = [[-0.076, -0.133, 0.352], [-0.046, -0.15, 0.365], [0, -0.128, 0.381],
  [0.043, -0.146, 0.362], [0.075, -0.126, 0.348]];

/** 单边火鬃由两瓣组成，上瓣形成头冠，下瓣沿脸颊撇开。 */
const SideMane = ({ side }) => (
  <group scale={[side, 1, 1]}>
    <Plume profile={MANE} ramp={FIRE} finish="fire" position={[0.27, -0.13, 0.015]}
      rotation={[0.16, -0.11, -0.59]} scale={[1, 0.91, 1]} />
    <Plume profile={MANE} ramp={FIRE} finish="fire" position={[0.23, -0.17, 0.01]}
      rotation={[0.12, 0.1, -1.06]} scale={[0.86, 0.76, 0.83]} />
    <Oval color="#aa4937" position={[0.258, 0.15, -0.015]} scale={[0.126, 0.14, 0.079]} />
    <Oval color="#ffc27d" position={[0.267, 0.15, 0.047]} scale={[0.081, 0.094, 0.029]} />
    <Stroke path={BROW} color="#fff0b5" radius={0.023} />
  </group>
);

/** 焰灵整体贴地，头和尾巴分开响应动作。 */
export default function EmberCub({ openRef, motionRef }) {
  const head = useRef();
  const crest = useRef();
  const tail = useRef();
  const paws = useRef([]);

  useFrame((state) => {
    const t = motionTime(state, motionRef);
    const { action, a } = motionRef.current;
    const step = action === 'walk' ? Math.sin(t * 8.6) : 0;
    const pounce = action === 'attack' ? Math.sin(Math.PI * Math.min(1, a / 0.75)) : 0;
    head.current.rotation.z = 0.036 * Math.sin(t * 2.5) - step * 0.04;
    crest.current.rotation.x = -0.06 - pounce * 0.52 + Math.sin(t * 6.1) * 0.075;
    tail.current.rotation.y = Math.sin(t * (action === 'win' ? 8 : 3.8)) * 0.30;
    paws.current.forEach((paw, i) => {
      paw.rotation.x = (i ? 1 : -1) * step * 0.47 - pounce * 0.76;
    });
  });

  return (
    <group>
      <group ref={tail} position={[0.16, 0.25, -0.21]}>
        <Plume profile={TAIL} ramp={FIRE} finish="fire" />
      </group>
      <Oval ramp={COAT} position={[0, 0.342, -0.03]} scale={[0.293, 0.285, 0.246]} />
      <Oval color="#ffe0a4" position={[0, 0.335, 0.14]} scale={[0.204, 0.204, 0.103]} />
      <Plume profile={COLLAR} ramp={HONEY} finish="fire" position={[0.012, 0.482, 0.207]} rotation-z={-0.33} />
      {[-1, 1].map((s, i) => (
        <group key={s}>
          <group position={[s * 0.103, 0.471, 0.158]} scale={[s, 0.85, 1]}>
            <Plume profile={COLLAR} ramp={HONEY} finish="fire" rotation-z={0.27} />
          </group>
          <Oval color="#b94b32" position={[s * 0.156, 0.092, -0.015]} scale={[0.119, 0.089, 0.150]} />
          <group ref={(n) => { paws.current[i] = n; }} position={[s * 0.233, 0.404, 0.079]}>
            <Oval color="#f69243" position={[s * 0.023, -0.064, 0.018]} scale={[0.086, 0.14, 0.088]} />
            <Oval color="#ffcf87" position={[s * 0.025, -0.138, 0.044]} scale={[0.080, 0.067, 0.080]} />
          </group>
        </group>
      ))}
      <group ref={head} position={[0, 0.699, 0.008]}>
        <Oval ramp={COAT} scale={[0.38, 0.318, 0.282]} />
        <SideMane side={-1} /><SideMane side={1} />
        <group ref={crest} position={[0, 0.16, -0.035]}>
          <Plume profile={MANE} ramp={FIRE} finish="fire" rotation={[0, -0.03, 0.29]} scale={[1.48, 1.06, 1.4]} />
          <Plume profile={MANE} ramp={FIRE} finish="fire" position={[-0.13, -0.02, -0.005]} rotation={[0, 0, 0.57]}
            scale={[0.98, 0.79, 0.94]} />
          <Plume profile={MANE} ramp={FIRE} finish="fire" position={[0.133, -0.025, -0.02]} rotation={[0, 0, -0.17]}
            scale={[0.92, 0.69, 1]} />
        </group>
        <Oval color="#ffdea1" position={[-0.077, -0.095, 0.259]} scale={[0.133, 0.094, 0.09]} />
        <Oval color="#ffdea1" position={[0.077, -0.095, 0.259]} scale={[0.133, 0.094, 0.09]} />
        <GemEyes x={0.155} y={0.013} z={0.269} size={0.092} width={1.08} slope={0.16} iris="#b66a1b" light="#ffe794" openRef={openRef} />
        {[-1, 1].map((s) => <group key={s} position={[s * 0.099, -0.113, 0.343]} scale={[s, 1, 1]}>
          <Oval color="#bc7149" position={[0.015, 0.005, 0]} scale={[0.011, 0.009, 0.006]} />
          <Oval color="#bc7149" position={[0.043, 0.021, -0.004]} scale={[0.009, 0.007, 0.005]} />
        </group>)}
        <Oval color="#61332c" position={[0, -0.069, 0.344]} scale={[0.05, 0.034, 0.042]} finish="jade" />
        <Stroke path={GRIN} color="#854532" radius={0.008} />
      </group>
    </group>
  );
}
