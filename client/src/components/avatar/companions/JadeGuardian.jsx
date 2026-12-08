/** 石灵。山门形的岩额、错落的玉晶和悬在身体两侧的重拳组成矮壮的轮廓。 */
import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

import { GemEyes, motionTime, Oval, Plume, Stone, Stroke } from './sculpt';

const JADE = [[0, '#176d6a'], [0.32, '#38a697'], [0.72, '#88debd'], [1, '#e1ffe1']];
const CRYSTAL = [
  [0, 0, 0, 0.065, 0.056], [0, 0.054, 0, 0.102, 0.082],
  [0.012, 0.19, 0, 0.094, 0.079], [0.014, 0.235, 0, 0.086, 0.073],
  [0.035, 0.337, 0, 0, 0],
];
const SMILE = [[-0.055, -0.09, 0.304], [-0.006, -0.111, 0.310], [0.058, -0.081, 0.305]];
const CRACK = [[0.29, 0.103, 0.23], [0.253, 0.10, 0.259], [0.268, 0.055, 0.264], [0.234, 0.034, 0.268]];
const VEIN = [[-0.308, -0.031, 0.207], [-0.286, -0.064, 0.242], [-0.301, -0.086, 0.232], [-0.275, -0.130, 0.247]];
const INLAY = [[-0.108, 0.038, 0.103], [0, -0.025, 0.116], [0.111, 0.038, 0.103]];

/** 一只可浮起、发力和收回的拳头。侧面刻槽用金色矿层和小块指节表现。 */
const Gauntlet = () => (
  <group>
    <Stone size={[0.265, 0.245, 0.207]} radius={0.069} color="#8f8677" />
    <Stone size={[0.234, 0.082, 0.189]} radius={0.037} color="#728b76" position={[0, 0.104, -0.004]} />
    <Stroke path={INLAY} color="#dac892" radius={0.009} />
    {[-1, 0, 1].map((i) => <Stone key={i} size={[0.062, 0.082, 0.060]} radius={0.022}
      color="#b8ac92" position={[i * 0.075, -0.053, 0.086]} />)}
  </group>
);

/** 踏步时交替摆拳，攻击时右拳先收后出，胜利时两拳举过肩。 */
export default function JadeGuardian({ openRef, motionRef }) {
  const head = useRef();
  const fists = useRef([]);
  const feet = useRef([]);
  const brows = useRef([]);

  useFrame((state) => {
    const t = motionTime(state, motionRef);
    const { action, progress, a } = motionRef.current;
    const step = action === 'walk' ? Math.sin(t * 6.8) : 0;
    const coil = action === 'attack' ? Math.sin(Math.PI * Math.min(progress / 0.40, 1)) : 0;
    const punch = action === 'attack' ? Math.sin(Math.PI * Math.max(0, (progress - 0.36) / 0.64)) ** 2 : 0;
    const salute = action === 'win' ? (1 - Math.cos(Math.min(1, a / 0.47) * Math.PI)) * 0.5 : 0;
    const sad = action === 'lose' ? Math.min(1, a * 2.2) : 0;
    head.current.rotation.z = 0.024 * Math.sin(t * 1.7) + 0.04 * step;
    fists.current.forEach((fist, i) => {
      const side = i ? 1 : -1;
      fist.position.y = 0.45 + 0.018 * Math.sin(t * 2.8 + i * 1.7) + 0.29 * salute - 0.085 * sad;
      fist.position.z = 0.065 + side * 0.087 * step + (i ? 0.32 * punch - 0.14 * coil : -0.07 * punch);
      fist.rotation.x = -side * 0.26 * step - salute * 0.71 - (i ? 0.57 * punch : 0);
      fist.rotation.z = side * (0.12 + 0.32 * salute);
      feet.current[i].position.y = 0.096 + Math.max(0, step * side) * 0.066;
      brows.current[i].rotation.z = side * (0.075 + sad * 0.17 - punch * 0.25);
    });
  });

  return (
    <group>
      <Stone size={[0.49, 0.43, 0.36]} radius={0.12} color="#817969" position={[0, 0.35, -0.012]} />
      <Stone size={[0.35, 0.205, 0.10]} radius={0.061} color="#a99d83" position={[0, 0.349, 0.16]} />
      <Stone size={[0.13, 0.13, 0.045]} radius={0.025} color="#cfb780" position={[0, 0.377, 0.222]} rotation-z={Math.PI / 4} />
      <Stone size={[0.082, 0.082, 0.035]} radius={0.016} color="#51b5a1" position={[0, 0.378, 0.244]} rotation-z={Math.PI / 4} />
      {[-1, 1].map((s, i) => (
        <group key={s}>
          <group ref={(n) => { feet.current[i] = n; }} position={[s * 0.15, 0.096, 0.012]}>
            <Stone size={[0.225, 0.174, 0.256]} radius={0.066} color="#807b6b" />
          </group>
          <group ref={(n) => { fists.current[i] = n; }} position={[s * 0.39, 0.45, 0.065]}><Gauntlet /></group>
        </group>
      ))}
      <group ref={head} position={[0, 0.718, 0.027]}>
        <Stone size={[0.71, 0.47, 0.49]} radius={0.137} color="#b7a78b" rotation-z={-0.027} />
        <Stone size={[0.59, 0.12, 0.435]} radius={0.052} color="#918979" position={[0.012, -0.176, -0.010]} />
        <Stone size={[0.565, 0.303, 0.09]} radius={0.088} color="#8a806e" position={[0, -0.024, 0.235]} />
        <Stone size={[0.24, 0.105, 0.088]} radius={0.043} color="#ccbaa0" position={[0, -0.101, 0.252]} />
        <Stroke path={SMILE} color="#665144" radius={0.009} />
        <Stroke path={CRACK} color="#d9cda8" radius={0.009} />
        <Stroke path={VEIN} color="#6c8e79" radius={0.008} />
        <GemEyes x={0.134} y={0.009} z={0.278} size={0.082} width={1.12} height={0.84} iris="#2f8d7d" light="#9decc1" openRef={openRef} tilt={0.08} slope={0.015} />
        {[-1, 1].map((s, i) => (
          <group key={s} ref={(n) => { brows.current[i] = n; }} position={[s * 0.146, 0.115, 0.208]}>
            <Stone size={[0.218, 0.074, 0.129]} radius={0.03} color="#7c8b70" />
          </group>
        ))}
        <Stone size={[0.50, 0.135, 0.365]} radius={0.056} color="#738970" position={[-0.021, 0.216, -0.025]} rotation-z={-0.052} />
        <Plume profile={CRYSTAL} ramp={JADE} facets={5} finish="crystal" position={[-0.02, 0.235, -0.045]} rotation-z={-0.12} />
        <Plume profile={CRYSTAL} ramp={JADE} facets={5} finish="crystal" position={[-0.135, 0.208, -0.012]} rotation-z={0.48} scale={0.66} />
        <Plume profile={CRYSTAL} ramp={JADE} facets={5} finish="crystal" position={[0.125, 0.211, 0.005]} rotation-z={-0.66} scale={0.57} />
        <Oval color="#b2be80" position={[-0.219, 0.237, 0.071]} scale={[0.066, 0.029, 0.043]} />
        <Oval color="#8baf87" position={[-0.215, 0.241, 0.121]} scale={[0.045, 0.024, 0.035]} />
        <Oval color="#a6b57c" position={[-0.175, 0.256, 0.117]} scale={[0.040, 0.021, 0.035]} />
      </group>
    </group>
  );
}
