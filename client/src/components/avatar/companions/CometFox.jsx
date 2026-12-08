/** 星狐。月白的双颊、夜蓝色尖耳和曳着星光的蓬尾从正面和背面都能辨认。 */
import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';

import { starGeometry } from '../parts';
import { GemEyes, motionTime, Oval, Plume, Stroke, useGeometryLifetime } from './sculpt';

const COAT = [[0, '#444169'], [0.34, '#535782'], [0.70, '#646a9c'], [1, '#8c8cbb']];
const EAR = [[0, '#595780'], [0.52, '#696da0'], [0.88, '#41436d'], [1, '#343454']];
const SHELL = [[0, '#a576a0'], [0.5, '#dbacc7'], [1, '#f6dbd0']];
const IVORY = [[0, '#c6bdcb'], [0.54, '#efe1d8'], [1, '#fff0db']];
const COMET = [[0, '#464770'], [0.27, '#64669c'], [0.52, '#8585bf'], [0.70, '#b5a5ce'], [0.81, '#ead4d8'], [1, '#fff0cd']];
const PINNA = [
  [0, 0, 0, 0.067, 0.071], [0.038, 0.087, 0, 0.121, 0.084], [0.089, 0.193, -0.013, 0.107, 0.064],
  [0.142, 0.288, -0.027, 0.058, 0.037], [0.167, 0.383, -0.047, 0, 0],
];
const CHEEK = [
  [0, 0, 0, 0.028, 0.030], [0.08, 0.014, 0, 0.078, 0.055], [0.18, 0.037, -0.022, 0.088, 0.052],
  [0.266, 0.064, -0.066, 0.049, 0.029], [0.329, 0.099, -0.085, 0, 0],
];
const RUFF = [[0, 0, 0, 0.034, 0.035], [0.044, -0.041, 0.014, 0.081, 0.055],
  [0.068, -0.111, 0.017, 0.050, 0.043], [0.092, -0.175, 0.004, 0, 0]];
const BRUSH = [
  [0, 0, 0, 0.055, 0.068], [0.13, 0.021, -0.12, 0.113, 0.126], [0.31, 0.105, -0.18, 0.173, 0.151],
  [0.438, 0.278, -0.19, 0.170, 0.144], [0.462, 0.441, -0.16, 0.131, 0.114],
  [0.421, 0.552, -0.12, 0.085, 0.070], [0.356, 0.657, -0.10, 0.034, 0.030], [0.371, 0.720, -0.102, 0, 0],
];
const TAIL_LOCK = [
  [0, 0, 0, 0.012, 0.017], [0.10, 0.045, 0, 0.040, 0.035], [0.17, 0.156, -0.005, 0.043, 0.035],
  [0.179, 0.243, -0.004, 0.034, 0.026], [0.153, 0.336, -0.015, 0, 0],
];
const MOUTH = [[-0.06, -0.119, 0.367], [-0.026, -0.128, 0.394], [0, -0.119, 0.406],
  [0.035, -0.128, 0.387], [0.069, -0.112, 0.362]];

/** 星徽有厚度，从侧面查看时也与毛皮分得开。 */
const Star = ({ size, ...props }) => {
  const geometry = useMemo(() => starGeometry(1, 0.50, 0.23), []);
  useGeometryLifetime(geometry);
  return (
    <mesh geometry={geometry} scale={size} {...props}>
      <meshStandardMaterial color="#ffdd86" emissive="#e39f37" emissiveIntensity={0.24} metalness={0.36} roughness={0.32} />
    </mesh>
  );
};

/** 四足作对角小跑，耳朵轮流侧听。俯冲时收耳，追着尾尖转圈时竖起大尾巴。 */
export default function CometFox({ openRef, motionRef }) {
  const head = useRef();
  const ears = useRef([]);
  const tail = useRef();
  const legs = useRef([]);

  useFrame((state) => {
    const t = motionTime(state, motionRef);
    const { action, a, progress } = motionRef.current;
    const stride = action === 'walk' ? Math.sin(t * 10) : 0;
    const listen = action === 'idle' ? Math.sin(Math.PI * Math.min((t % 5.4) / 1.65, 1)) ** 2 : 0;
    const leap = action === 'attack' ? Math.sin(progress * Math.PI) : 0;
    const droop = action === 'lose' ? Math.min(a * 1.8, 1) : 0;
    head.current.rotation.z = Math.sin(t * 2.0) * 0.025 + 0.12 * listen;
    head.current.rotation.x = 0.14 * droop - 0.09 * listen;
    ears.current.forEach((ear, i) => {
      const side = i ? 1 : -1;
      ear.rotation.z = side * (0.035 * Math.sin(t * 3 + i) - (i ? 0.38 : 0.06) * listen - 0.62 * droop);
      ear.rotation.x = -0.54 * leap + side * 0.09 * stride;
    });
    tail.current.rotation.y = 0.30 * Math.sin(t * (action === 'win' ? 6.8 : 2.4));
    tail.current.rotation.z = 0.11 * Math.sin(t * 3.1) + 0.16 * leap - 0.43 * droop;
    legs.current.forEach((leg, i) => {
      const diagonal = i === 1 || i === 2 ? -1 : 1;
      leg.rotation.x = diagonal * stride * 0.53 + (i < 2 ? -0.46 : 0.32) * leap;
    });
  });

  return (
    <group>
      <group ref={tail} position={[0.165, 0.322, -0.179]}>
        <Plume profile={BRUSH} ramp={COMET} />
        <Plume profile={TAIL_LOCK} ramp={COMET} position={[0.276, 0.113, -0.045]} rotation-z={-0.09} />
        <Star size={0.037} position={[0.46, 0.391, -0.024]} rotation-z={0.20} />
      </group>
      <Oval ramp={COAT} position={[0, 0.352, -0.015]} scale={[0.244, 0.235, 0.318]} />
      {[-1, 1].map((z, row) => [-1, 1].map((s, col) => (
        <group key={row * 2 + col} ref={(n) => { legs.current[row * 2 + col] = n; }}
          position={[s * (row ? 0.143 : 0.155), 0.286, -z * 0.144]}>
          <Oval color={row ? '#4e4d76' : '#635e89'} position={[0, -0.079, 0]} scale={[0.083, 0.129, 0.089]} />
          <Oval color="#dcced2" position={[0, -0.206, 0.027]} scale={[0.083, 0.070, 0.107]} />
        </group>
      )))}
      <Oval color="#e2d2d4" position={[0, 0.489, 0.113]} scale={[0.258, 0.150, 0.197]} />
      {[-1, 1].map((s) => <group key={s} position={[s * 0.099, 0.506, 0.178]} scale={[s, 1, 1]}>
        <Plume profile={RUFF} ramp={IVORY} />
      </group>)}
      <group ref={head} position={[0, 0.692, 0.110]}>
        <Oval ramp={COAT} scale={[0.337, 0.279, 0.263]} />
        <Plume profile={PINNA} ramp={COAT} position={[-0.052, 0.219, 0.036]} rotation-z={0.69} scale={[0.52, 0.32, 0.59]} />
        <Plume profile={PINNA} ramp={COAT} position={[0.020, 0.220, 0.036]} rotation-z={0.37} scale={[0.47, 0.26, 0.47]} />
        {[-1, 1].map((s, i) => (
          <group key={s}>
            <group ref={(n) => { ears.current[i] = n; }} position={[s * 0.164, 0.167, -0.061]}>
              <group scale={[s, 1, 1]}>
                <Plume profile={PINNA} ramp={EAR} />
                <Plume profile={PINNA} ramp={SHELL} position={[0.020, 0.044, 0.063]} scale={[0.65, 0.75, 0.33]} />
              </group>
            </group>
            <group position={[s * 0.040, -0.120, 0.246]} scale={[s, 1, 1]}>
              <Plume profile={CHEEK} ramp={IVORY} />
              <Plume profile={CHEEK} ramp={IVORY} position={[0.037, -0.015, -0.041]} rotation-z={-0.16} scale={0.80} />
            </group>
          </group>
        ))}
        <Oval color="#f1ded6" position={[0, -0.097, 0.260]} scale={[0.133, 0.082, 0.139]} />
        <GemEyes x={0.136} y={0.024} z={0.248} size={0.087} width={1.17} height={0.94} iris="#8462aa" light="#ffda9c" openRef={openRef} tilt={0.38} slope={0.14} />
        <Oval color="#43384e" position={[0, -0.067, 0.382]} scale={[0.045, 0.030, 0.031]} finish="jade" />
        <Stroke path={MOUTH} color="#80616d" radius={0.006} />
        <Star size={0.057} position={[0, 0.146, 0.230]} rotation-x={-0.40} />
      </group>
    </group>
  );
}
