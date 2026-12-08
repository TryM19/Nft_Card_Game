/** 法术表面与光晕。水、金液和玉刃在亮色台面上保留暗部，视线掠过边缘时出现高光。 */
import * as THREE from 'three';

/** 水膜和熔融表面的细纹使用物体坐标，随物体移动，避免贴在屏幕上。 */
export const lacquer = (color, shot, strength, glass = false) => {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    uniforms: {
      base: { value: new THREE.Color(color) }, lightTint: { value: new THREE.Color(shot.light) },
      opacity: { value: strength }, time: { value: 0 }, glass: { value: glass ? 1 : 0 },
    },
    vertexShader: `
      varying vec3 surface;
      varying vec3 sight;
      varying vec3 localPoint;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.0);
        surface = normalMatrix * normal;
        sight = -eye.xyz;
        localPoint = position;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      uniform vec3 base, lightTint;
      uniform float opacity, time, glass;
      varying vec3 surface, sight, localPoint;
      void main() {
        vec3 n = normalize(surface) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 v = normalize(sight);
        vec3 sun = normalize(vec3(-0.55, 0.76, 0.48));
        float lit = dot(n, sun) * 0.5 + 0.5;
        float rim = pow(1.0 - abs(dot(n, v)), 2.15);
        float glint = pow(max(0.0, dot(n, normalize(sun + v))), 24.0);
        vec3 p = localPoint;
        float stream = sin(p.y * 17.0 + p.x * 9.0 + sin(p.z * 5.0 + time * 5.0) * 2.5 - time * 7.0);
        float fine = smoothstep(0.86, 1.0, stream);
        vec3 rgb = base * (0.27 + lit * 0.91) + lightTint * (0.36 * rim + 0.75 * glint + fine * (0.03 + glass * 0.23));
        float alpha = mix(1.0, 0.12 + 0.58 * rim + 0.25 * fine + 0.14 * glint, glass);
        gl_FragColor = vec4(rgb, opacity * alpha);
        #include <colorspace_fragment>
      }`,
  });
  material.userData.strength = strength;
  return material;
};

/** 径向的透明光晕同时用于贴地反光和飞行法术周围的光。 */
export const haloTexture = () => {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const radius = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
      const falloff = Math.max(0, 1 - radius);
      const i = (y * size + x) * 4;
      pixels.set([255, 255, 255, Math.round(255 * falloff * falloff)], i);
    }
  }

  const texture = new THREE.DataTexture(pixels, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
};

/** 把同一张牌的插画卷出为半空的墨影。边缘随笔触消隐，不出现矩形图片的边框。 */
export const inkApparition = (texture, region, shot) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, toneMapped: false,
  uniforms: {
    painting: { value: texture }, region: { value: new THREE.Vector4(...region) },
    tint: { value: new THREE.Color(shot.light) }, phase: { value: 0 },
  },
  vertexShader: `
    varying vec2 inkUV;
    void main() {
      inkUV = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D painting;
    uniform vec4 region;
    uniform vec3 tint;
    uniform float phase;
    varying vec2 inkUV;
    void main() {
      vec2 p = inkUV * 2.0 - 1.0;
      float bristle = 0.055 * sin(p.y * 39.0 + sin(p.x * 9.0)) + 0.035 * sin(p.x * 52.0 - p.y * 13.0);
      float edge = 1.0 - length(p * vec2(0.97, 1.04)) + bristle;
      float opened = smoothstep(0.0, 0.15, phase);
      float burn = smoothstep(0.32, 0.56, phase);
      edge -= (1.0 - opened) * 0.80 + burn * (0.7 + 0.38 * p.x);
      float alpha = smoothstep(0.0, 0.26, edge) * (1.0 - burn);
      vec3 rgb = texture2D(painting, region.xy + inkUV * region.zw).rgb;
      rgb += tint * (1.0 - smoothstep(0.0, 0.17, edge)) * 0.55;
      gl_FragColor = vec4(rgb, alpha * 0.94);
      #include <colorspace_fragment>
    }`,
});
