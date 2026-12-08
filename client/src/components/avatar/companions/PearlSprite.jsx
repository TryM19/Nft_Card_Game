/** 泡泡：珍珠色水獭脸、扇形外鳃与双瓣鱼尾，泡珠会绕着头冠浮沉。 */
import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

import { GemEyes, motionTime, Oval, Plume, Stroke } from './sculpt';

const AQUA = [[0, '#257f91'], [0.32, '#55bdb6'], [0.72, '#88dfd1'], [1, '#d2f6db']];
const FIN = [[0, '#2f91a1'], [0.43, '#6edcd7'], [0.76, '#c2d6f1'], [1, '#f1b9d0']];
const SPRAY = [
  [0, 0, 0, 0.035, 0.04], [0.075, 0.09, 0, 0.091, 0.045], [0.16, 0.17, -0.015, 0.092, 0.037],
  [0.244, 0.235, 0, 0.051, 0.027], [0.299, 0.29, 0.015, 0, 0],
];
const DROPLET = [
  [0, 0, 0, 0.015, 0.022], [0.013, 0.052, 0, 0.061, 0.055], [0.01, 0.112, 0, 0.046, 0.040],
  [-0.024, 0.184, 0, 0.012, 0.013], [-0.016, 0.218, 0, 0, 0],
];
const MOUTH = [[-0.059, -0.088, 0.346], [-0.021, -0.110, 0.356], [0.021, -0.109, 0.355], [0.058, -0.085, 0.347]];
const PEARLS = [[-0.18, 0.045], [0.02, 0.071], [0.19, 0.035]];
const FIN_RIB = [[0.030, 0.037, 0.042], [0.098, 0.106, 0.046], [0.173, 0.172, 0.029], [0.227, 0.222, 0.026]];

/** 扇鳃共用三片有厚度的水瓣，粉色末梢随着划水动作开合。 */
const Gill = () => (
  <group>
    <Plume profile={SPRAY} ramp={FIN} finish="pearl" rotation={[0, -0.13, 0.19]} />
    <Stroke path={FIN_RIB} color="#acece3" radius={0.007} rotation={[0, -0.13, 0.19]} />
    <Plume profile={SPRAY} ramp={FIN} finish="pearl" rotation={[0, 0.04, -0.40]} scale={[1.03, 0.91, 1]} />
    <Plume profile={SPRAY} ramp={FIN} finish="pearl" rotation={[0, 0.16, -0.97]} scale={[0.92, 0.80, 1]} />
    <Oval color="#fff3dc" position={[0.042, 0.017, 0.038]} scale={[0.048, 0.051, 0.033]} finish="pearl" />
  </group>
);

/** 薄水膜只画一层，单独的弧形反光让透明泡珠在浅色云海上也能读出来。 */
const AirBubble = ({ size }) => (
  <group scale={size}>
    <mesh>
      <sphereGeometry args={[1, 20, 16]} />
      <meshPhysicalMaterial color="#9fe6e8" transparent opacity={0.54} depthWrite={false}
        roughness={0.16} clearcoat={1} iridescence={0.8} iridescenceIOR={1.22} />
    </mesh>
    <Oval color="#fffbea" position={[-0.33, 0.48, 0.76]} scale={[0.28, 0.14, 0.11]} finish="pearl" rotation-z={0.55} />
    <Oval color="#c0a6e3" position={[0.35, -0.42, 0.81]} scale={[0.15, 0.074, 0.07]} finish="pearl" />
  </group>
);

/** 水灵贴地弹跳，局部动作按照游水节奏驱动鳍、尾巴和泡珠。 */
export default function PearlSprite({ openRef, motionRef }) {
  const fins = useRef([]);
  const crown = useRef([]);
  const tail = useRef();
  const head = useRef();
  const paddles = useRef([]);

  useFrame((state) => {
    const t = motionTime(state, motionRef);
    const { action, progress } = motionRef.current;
    const speed = action === 'walk' ? 5.8 : action === 'win' ? 8 : 2.8;
    const fan = Math.sin(t * speed);
    head.current.rotation.z = Math.sin(t * 1.5) * 0.039;
    tail.current.rotation.y = fan * 0.24;
    fins.current.forEach((fin, i) => {
      fin.rotation.x = fan * 0.13;
      fin.rotation.z = (i ? 1 : -1) * (0.04 + fan * (action === 'walk' ? 0.23 : 0.11));
      const stroke = action === 'pick' ? -0.60 * Math.sin(progress * Math.PI) : 0;
      paddles.current[i].rotation.x = (i ? 1 : -1) * fan * (action === 'walk' ? 0.64 : 0.14) + stroke;
    });
    crown.current.forEach((pearl, i) => {
      pearl.position.y = 0.348 + (i === 1 ? 0.15 : 0.04) + 0.039 * Math.sin(t * 2.3 + i * 1.8);
      pearl.position.x = PEARLS[i][0] + 0.038 * Math.sin(t * 1.6 + i);
    });
  });

  return (
    <group>
      <group ref={tail} position={[0.11, 0.20, -0.13]} rotation={[0.12, 0, -0.31]}>
        <Oval color="#56b6bd" position={[0.096, 0.06, -0.12]} scale={[0.112, 0.116, 0.19]} finish="pearl" />
        <group position={[0.14, 0.11, -0.24]}>
          <Plume profile={SPRAY} ramp={FIN} finish="pearl" rotation={[0.4, -0.35, 0.5]} />
          <Plume profile={SPRAY} ramp={FIN} finish="pearl" rotation={[-0.4, 0.1, -0.65]} />
        </group>
      </group>
      <Oval ramp={AQUA} position={[0, 0.324, 0]} scale={[0.268, 0.267, 0.237]} finish="pearl" />
      <Oval color="#c4efe2" position={[0, 0.31, 0.157]} scale={[0.182, 0.168, 0.106]} finish="pearl" />
      {[-1, 1].map((s, i) => (
        <group key={s}>
          <Oval color="#54b8bc" position={[s * 0.134, 0.084, 0.02]} scale={[0.115, 0.074, 0.132]} finish="pearl" />
          <group ref={(n) => { paddles.current[i] = n; }} position={[s * 0.235, 0.396, 0.088]}>
            <Oval color="#96e2db" position={[s * 0.012, -0.071, 0.018]} rotation={[0.17, 0, s * 0.37]}
              scale={[0.071, 0.12, 0.065]} finish="pearl" />
          </group>
        </group>
      ))}
      <group ref={head} position={[0, 0.696, 0.014]}>
        <Oval ramp={AQUA} scale={[0.385, 0.332, 0.304]} finish="pearl" />
        <Oval color="#caf0e3" position={[0, -0.105, 0.122]} scale={[0.325, 0.198, 0.209]} finish="pearl" />
        {[-1, 1].map((s, i) => (
          <group key={s} ref={(n) => { fins.current[i] = n; }} position={[s * 0.304, 0.028, -0.06]}>
            <group scale={[s, 1, 1]}><Gill /></group>
          </group>
        ))}
        <Plume profile={DROPLET} ramp={FIN} finish="pearl" position={[-0.026, 0.276, 0.009]} rotation={[0, 0, -0.32]} />
        {PEARLS.map(([x, scale], i) => (
          <group key={x} ref={(n) => { crown.current[i] = n; }} position={[x, 0.39, -0.025]}>
            <AirBubble size={scale} />
          </group>
        ))}
        <GemEyes x={0.151} y={0.013} z={0.285} size={0.097} width={1.08} height={1.04} slope={0.02} iris="#24758c" light="#6ef2e3" openRef={openRef} />
        <Oval color="#487688" position={[0, -0.057, 0.329]} scale={[0.032, 0.021, 0.020]} finish="pearl" />
        <Stroke path={MOUTH} color="#477088" radius={0.01} />
        {[-1, 1].map((s) => <Oval key={s} color="#edb6c7" position={[s * 0.254, -0.079, 0.240]}
          rotation={[0, s * 0.48, 0]} scale={[0.057, 0.028, 0.018]} finish="pearl" />)}
      </group>
    </group>
  );
}
