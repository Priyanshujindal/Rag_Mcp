/* eslint-disable react/no-unknown-property */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import {
  CORE_NODES,
  MCP_ORBIT_NODES,
  SCENE_PALETTES,
  createDocumentTexture,
  createGlowTexture,
  createStarfieldData,
  sampleCameraKeyframe,
} from "./sceneData";

/* -------------------------------------------------------------------------- */
/* Custom GLSL Shaders — Igloo-Inspired Architectural Obsidian & Ice          */
/* -------------------------------------------------------------------------- */

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uSkyTop;
  uniform vec3 uSkyBottom;
  uniform vec3 uAccent;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453123);
  }

  void main() {
    float h = clamp(vWorldDir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(uSkyBottom, uSkyTop, smoothstep(0.08, 0.72, h));

    // Faint horizon twilight atmospheric glow behind mountain silhouette
    float horizon = exp(-pow((vWorldDir.y + 0.02) * 5.2, 2.0));
    float azimuth = 0.5 + 0.5 * sin(vWorldDir.x * 2.1 + uTime * 0.04);
    col += mix(uAccent, uSkyBottom * 1.9, 0.55) * horizon * (0.045 + 0.025 * azimuth);

    col += (hash(gl_FragCoord.xy) - 0.5) * 0.007;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const TERRAIN_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying float vElev;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vElev = wp.y;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TERRAIN_FRAG = /* glsl */ `
  uniform vec3 uColorDark;
  uniform vec3 uColorPeak;
  uniform vec3 uPrimary;
  uniform vec3 uFog;
  uniform float uShockwave;
  uniform float uShockAlpha;
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying float vElev;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 keyDir = normalize(vec3(0.42, 0.86, 0.35));
    vec3 rimDir = normalize(vec3(-0.6, 0.5, -0.6));

    float diff = max(dot(N, keyDir), 0.0);
    float rim = max(dot(N, rimDir), 0.0) * pow(1.0 - max(dot(N, V), 0.0), 2.2);
    float snowCap = smoothstep(-0.6, 1.4, vElev) * smoothstep(0.35, 0.85, N.y);

    vec3 col = mix(uColorDark, uColorPeak, diff * 0.72 + snowCap * 0.45);
    col += uPrimary * rim * 0.24;

    // Whisper-subtle architectural topographic contour line
    float contour = smoothstep(0.06, 0.0, abs(fract(vElev * 1.35) - 0.5)) * smoothstep(-2.4, 0.8, vElev);
    float dist = length(vWorldPos.xz);
    float shock = smoothstep(1.2, 0.0, abs(dist - uShockwave)) * uShockAlpha;
    col += uPrimary * contour * (0.04 + shock * 0.35);

    // Seamless mountain distance fog melt
    float fogFactor = smoothstep(13.0, 35.0, dist);
    col = mix(col, uFog, fogFactor);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const ICE_FLOOR_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ICE_FLOOR_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec2 uMouseXZ;
  uniform float uShockwave;
  uniform float uShockAlpha;
  uniform vec3 uBaseColor;
  uniform vec3 uPrimary;
  uniform vec3 uRim;
  uniform vec3 uFog;
  varying vec3 vWorldPos;

  void main() {
    vec2 p = vWorldPos.xz;
    float dist = length(p);

    // Subtle frosted crystal surface facets & directional ice reflections
    float causticA = sin(p.x * 1.8 + uTime * 0.25) * cos(p.y * 1.7 - uTime * 0.2);
    float causticB = sin((p.x + p.y) * 2.4 - uTime * 0.18);
    float frost = clamp((causticA * 0.5 + causticB * 0.5) * 0.5 + 0.5, 0.0, 1.0);

    // Core overhead reflection pool
    float coreReflection = exp(-dist * dist * 0.065) * 0.16;

    // Minimalist etched sanctuary rings (at R=3.8 and R=6.25)
    float ringInner = smoothstep(0.032, 0.0, abs(dist - 3.8)) * 0.16;
    float ringOuter = smoothstep(0.038, 0.0, abs(dist - 6.25)) * 0.22;

    // Interactive cursor ripples on frozen mirror floor
    float mouseDist = length(p - uMouseXZ);
    float mousePool = exp(-mouseDist * mouseDist * 0.55) * 0.22;
    float mouseWave = sin(mouseDist * 8.5 - uTime * 4.2) * 0.5 + 0.5;
    float mouseRipple = exp(-mouseDist * 0.72) * mouseWave * 0.16;

    // Core pulse shockwave across ice
    float shock = smoothstep(0.85, 0.0, abs(dist - uShockwave)) * uShockAlpha;

    vec3 col = uBaseColor + uPrimary * (frost * 0.03 + coreReflection + ringInner + ringOuter);
    col += mix(uPrimary, uRim, 0.55) * (mousePool + mouseRipple + shock * 0.52);

    float alpha = 1.0 - smoothstep(6.2, 12.2, dist);
    col = mix(col, uFog, smoothstep(6.5, 12.5, dist));
    gl_FragColor = vec4(col, clamp(alpha * 0.94, 0.0, 0.96));
  }
`;

const CRYSTAL_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPulse;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    float breathe = sin(uTime * 0.9 + length(position) * 2.0) * 0.015 * (1.0 + uPulse * 2.2);
    vec3 p = position + normalize(position) * breathe;
    vLocalPos = p;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CRYSTAL_FRAG = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uPrimary;
  uniform vec3 uAccent;
  uniform vec3 uRim;
  uniform float uTime;
  uniform float uPulse;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    // True crisp flat-faceted normals via screen-space derivatives (crystalline glass feel!)
    vec3 N = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(N, V));

    float fresnel = pow(1.0 - ndv, 2.65);
    float edgeSheen = pow(1.0 - ndv, 5.2);

    // Internal caustic shimmer across crystal planes
    float glint = 0.5 + 0.5 * sin(vLocalPos.y * 5.2 + vLocalPos.x * 3.8 - uTime * 0.7);
    vec3 keyDir = normalize(vec3(0.5, 0.88, 0.45));
    float spec = pow(max(dot(N, normalize(keyDir + V)), 0.0), 48.0);

    vec3 glass = mix(uBaseColor, mix(uAccent, uPrimary, glint), fresnel * 0.72);
    glass += uRim * (edgeSheen * 0.45 + spec * 0.42 + uPulse * 0.25);

    float alpha = clamp(0.36 + fresnel * 0.56 + spec * 0.2, 0.0, 0.92);
    gl_FragColor = vec4(glass, alpha);
  }
`;

const MIST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform vec3 uColor;
  varying vec2 vUv;

  float n2(vec2 p) {
    return sin(p.x * 2.1) * cos(p.y * 1.9) * 0.5 +
           sin(p.x * 4.3 + p.y * 3.1) * 0.25 +
           cos(p.x * 7.7 - p.y * 5.2) * 0.125;
  }

  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    float radial = 1.0 - smoothstep(0.18, 0.96, length(centered));
    vec2 flow = vUv * 4.2 + vec2(uTime * uSpeed, -uTime * uSpeed * 0.65);
    float cloud = smoothstep(-0.2, 0.65, n2(flow));
    float alpha = radial * cloud * 0.11;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

/* -------------------------------------------------------------------------- */
/* Restrained Selective Bloom (Threshold 0.92 — crystal & photon comets only) */
/* -------------------------------------------------------------------------- */
function BloomComposer({ enabled }) {
  const { gl, scene, camera, size } = useThree();
  const composerRef = useRef(null);
  const bloomPassRef = useRef(null);

  useEffect(() => {
    if (!enabled) {
      composerRef.current = null;
      return undefined;
    }

    const composer = new EffectComposer(gl);
    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(size.width, size.height),
      0.22,
      0.38,
      0.92
    );
    const outputPass = new OutputPass();

    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);

    composerRef.current = composer;
    bloomPassRef.current = bloomPass;

    return () => {
      composer.passes.forEach((pass) => pass.dispose?.());
      composer.renderTarget1?.dispose?.();
      composer.renderTarget2?.dispose?.();
      composerRef.current = null;
      bloomPassRef.current = null;
    };
  }, [enabled, gl, scene, camera]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (composerRef.current) composerRef.current.setSize(size.width, size.height);
    if (bloomPassRef.current) bloomPassRef.current.setSize(size.width, size.height);
  }, [size.width, size.height]);

  useFrame(() => {
    if (enabled && composerRef.current) {
      composerRef.current.render();
    } else {
      gl.render(scene, camera);
    }
  }, 1);

  return null;
}

/* -------------------------------------------------------------------------- */
/* Volumetric Sky Dome                                                        */
/* -------------------------------------------------------------------------- */
function AtmosphericDome({ palette, reducedMotion }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: {
          uSkyTop: { value: new THREE.Color(palette.skyTop) },
          uSkyBottom: { value: new THREE.Color(palette.skyBottom) },
          uAccent: { value: new THREE.Color(palette.accent) },
          uTime: { value: 0 },
        },
        side: THREE.BackSide,
        depthWrite: false,
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    material.uniforms.uSkyTop.value.set(palette.skyTop);
    material.uniforms.uSkyBottom.value.set(palette.skyBottom);
    material.uniforms.uAccent.value.set(palette.accent);
  }, [palette, material]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame((state) => {
    material.uniforms.uTime.value = reducedMotion ? 0 : state.clock.elapsedTime;
  });

  return (
    <mesh material={material} scale={[46, 46, 46]}>
      <sphereGeometry args={[1, 32, 24]} />
    </mesh>
  );
}

/* -------------------------------------------------------------------------- */
/* Carved Faceted Obsidian/Glacial Mountain Sanctuary Terrain                 */
/* -------------------------------------------------------------------------- */
function SanctuaryTerrain({ palette, pulseStateRef, isMobile }) {
  const geometry = useMemo(() => {
    const segs = isMobile ? 48 : 88;
    const plane = new THREE.PlaneGeometry(76, 76, segs, segs);
    plane.rotateX(-Math.PI / 2);

    const pos = plane.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, z);

      // Keep the central basin recessed smoothly beneath the mirror floor
      const basinT = Math.max(0, Math.min(1, (r - 6.1) / 9.5));
      const basinMask = basinT * basinT * (3 - 2 * basinT);

      // Multi-octave ridged mountain geometry
      const o1 = 1.0 - Math.abs(Math.sin(x * 0.14 + 0.4) * Math.cos(z * 0.13 - 0.3));
      const o2 = 1.0 - Math.abs(Math.sin((x + z) * 0.27) * Math.cos((x - z) * 0.24));
      const o3 = Math.sin(x * 0.62 + 1.2) * Math.cos(z * 0.58) * 0.32;
      const ridge = (o1 * o1 * 3.8 + o2 * 1.65 + o3) * basinMask;

      // Subtle valley pass opening toward the front camera (z > 0, |x| small) so the core is never blocked
      const frontOpen = r > 5.0 && z > 2.0 ? Math.max(0.22, 1.0 - Math.exp(-(x * x) / 36.0) * 0.72) : 1.0;

      const y = -2.72 + ridge * frontOpen;
      pos.setY(i, y);
    }

    const faceted = plane.toNonIndexed();
    plane.dispose();
    faceted.computeVertexNormals();
    return faceted;
  }, [isMobile]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
        uniforms: {
          uColorDark: { value: new THREE.Color(palette.terrainDark) },
          uColorPeak: { value: new THREE.Color(palette.terrainPeak) },
          uPrimary: { value: new THREE.Color(palette.primary) },
          uFog: { value: new THREE.Color(palette.fog) },
          uShockwave: { value: -5 },
          uShockAlpha: { value: 0 },
        },
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    material.uniforms.uColorDark.value.set(palette.terrainDark);
    material.uniforms.uColorPeak.value.set(palette.terrainPeak);
    material.uniforms.uPrimary.value.set(palette.primary);
    material.uniforms.uFog.value.set(palette.fog);
  }, [palette, material]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame(() => {
    material.uniforms.uShockwave.value = pulseStateRef.current.radius;
    material.uniforms.uShockAlpha.value = pulseStateRef.current.alpha;
  });

  return <mesh geometry={geometry} material={material} />;
}

/* -------------------------------------------------------------------------- */
/* Interactive Frozen Sanctuary Basin Mirror Floor (Cursor Caustic Ripples)   */
/* -------------------------------------------------------------------------- */
function FrozenSanctuaryFloor({ progressRef, palette, pulseStateRef, reducedMotion }) {
  const { camera } = useThree();
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const floorPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 2.64), []);
  const ndc = useMemo(() => new THREE.Vector2(), []);
  const hitPoint = useMemo(() => new THREE.Vector3(), []);
  const smoothMouseXZ = useMemo(() => new THREE.Vector2(0, 0), []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ICE_FLOOR_VERT,
        fragmentShader: ICE_FLOOR_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uMouseXZ: { value: new THREE.Vector2(0, 0) },
          uShockwave: { value: -5 },
          uShockAlpha: { value: 0 },
          uBaseColor: { value: new THREE.Color(palette.coreInner) },
          uPrimary: { value: new THREE.Color(palette.primary) },
          uRim: { value: new THREE.Color(palette.rim) },
          uFog: { value: new THREE.Color(palette.fog) },
        },
        transparent: true,
        depthWrite: false,
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    material.uniforms.uBaseColor.value.set(palette.coreInner);
    material.uniforms.uPrimary.value.set(palette.primary);
    material.uniforms.uRim.value.set(palette.rim);
    material.uniforms.uFog.value.set(palette.fog);
  }, [palette, material]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame((state) => {
    material.uniforms.uTime.value = reducedMotion ? 0 : state.clock.elapsedTime;
    material.uniforms.uShockwave.value = pulseStateRef.current.radius;
    material.uniforms.uShockAlpha.value = pulseStateRef.current.alpha;

    // Raycast pointer continuously onto the frozen ice plane for live interactive ripples + HUD telemetry
    const mx = progressRef.current?.mouseX || 0;
    const my = progressRef.current?.mouseY || 0;
    ndc.set(mx, -my);
    raycaster.setFromCamera(ndc, camera);
    if (raycaster.ray.intersectPlane(floorPlane, hitPoint)) {
      smoothMouseXZ.x = THREE.MathUtils.lerp(smoothMouseXZ.x, THREE.MathUtils.clamp(hitPoint.x, -9, 9), 0.12);
      smoothMouseXZ.y = THREE.MathUtils.lerp(smoothMouseXZ.y, THREE.MathUtils.clamp(hitPoint.z, -9, 9), 0.12);
      material.uniforms.uMouseXZ.value.copy(smoothMouseXZ);
      if (progressRef.current) {
        progressRef.current.worldX = smoothMouseXZ.x;
        progressRef.current.worldZ = smoothMouseXZ.y;
      }
    }
  });

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.64, 0]} material={material}>
      <circleGeometry args={[12.5, 96]} />
    </mesh>
  );
}

/* -------------------------------------------------------------------------- */
/* Drifting Volumetric Sanctuary Ground Mist                                  */
/* -------------------------------------------------------------------------- */
function VolumetricMist({ palette, reducedMotion }) {
  const matA = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: MIST_VERT,
        fragmentShader: MIST_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uSpeed: { value: 0.04 },
          uColor: { value: new THREE.Color(palette.rim) },
        },
        transparent: true,
        depthWrite: false,
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const matB = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: MIST_VERT,
        fragmentShader: MIST_FRAG,
        uniforms: {
          uTime: { value: 12 },
          uSpeed: { value: -0.032 },
          uColor: { value: new THREE.Color(palette.primary) },
        },
        transparent: true,
        depthWrite: false,
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    matA.uniforms.uColor.value.set(palette.rim);
    matB.uniforms.uColor.value.set(palette.primary);
  }, [palette, matA, matB]);

  useEffect(() => {
    return () => {
      matA.dispose();
      matB.dispose();
    };
  }, [matA, matB]);

  useFrame((state) => {
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    matA.uniforms.uTime.value = t;
    matB.uniforms.uTime.value = t + 14.0;
  });

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.35, 0]} material={matA}>
        <planeGeometry args={[28, 28]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0.7]} position={[0, -1.95, 0]} material={matB}>
        <planeGeometry args={[24, 24]} />
      </mesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Sculpted Crystalline Sanctuary Monolith Core                               */
/* -------------------------------------------------------------------------- */
function CrystallineSanctuaryCore({
  progressRef,
  palette,
  pulseStateRef,
  queryActive,
  onTriggerPulse,
  reducedMotion,
}) {
  const rootRef = useRef();
  const shellRef = useRef();
  const spindleRef = useRef();
  const caliperARef = useRef();
  const caliperBRef = useRef();

  const crystalMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: CRYSTAL_VERT,
        fragmentShader: CRYSTAL_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uPulse: { value: 0 },
          uBaseColor: { value: new THREE.Color(palette.coreInner) },
          uPrimary: { value: new THREE.Color(palette.primary) },
          uAccent: { value: new THREE.Color(palette.accent) },
          uRim: { value: new THREE.Color(palette.rim) },
        },
        transparent: true,
        side: THREE.DoubleSide,
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    crystalMat.uniforms.uBaseColor.value.set(palette.coreInner);
    crystalMat.uniforms.uPrimary.value.set(palette.primary);
    crystalMat.uniforms.uAccent.value.set(palette.accent);
    crystalMat.uniforms.uRim.value.set(palette.rim);
  }, [palette, crystalMat]);

  useEffect(() => () => crystalMat.dispose(), [crystalMat]);

  useFrame((state, delta) => {
    const dt = reducedMotion ? 0 : Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const scroll = progressRef.current?.smoothScroll || 0;
    const vel = progressRef.current?.scrollVelocity || 0;
    const mx = progressRef.current?.mouseX || 0;
    const my = progressRef.current?.mouseY || 0;
    const pulse = Math.max(pulseStateRef.current.coreGlow, queryActive ? 0.5 : 0);

    crystalMat.uniforms.uTime.value = reducedMotion ? 0 : t;
    crystalMat.uniforms.uPulse.value = THREE.MathUtils.lerp(crystalMat.uniforms.uPulse.value, pulse, 0.1);

    if (rootRef.current) {
      // Gentle levitation recoil on pulse
      const floatY = -0.35 + (reducedMotion ? 0 : Math.sin(t * 0.85) * 0.08) + pulse * 0.22;
      rootRef.current.position.y = THREE.MathUtils.lerp(rootRef.current.position.y, floatY, 0.08);
      rootRef.current.rotation.y = THREE.MathUtils.lerp(
        rootRef.current.rotation.y,
        mx * 0.26 + scroll * 1.15,
        0.05
      );
      rootRef.current.rotation.x = THREE.MathUtils.lerp(
        rootRef.current.rotation.x,
        -my * 0.14 + vel * 0.05,
        0.05
      );
    }
    if (shellRef.current) {
      shellRef.current.rotation.y += dt * (0.12 + vel * 0.35);
      shellRef.current.rotation.z -= dt * 0.04;
    }
    if (spindleRef.current) {
      spindleRef.current.rotation.y -= dt * (0.34 + pulse * 1.4);
      const s = 1.0 + pulse * 0.12;
      spindleRef.current.scale.lerp(new THREE.Vector3(0.46 * s, 1.08 * s, 0.46 * s), 0.1);
    }
    if (caliperARef.current) {
      caliperARef.current.rotation.z += dt * (0.16 + vel * 0.4);
    }
    if (caliperBRef.current) {
      caliperBRef.current.rotation.y -= dt * (0.13 + vel * 0.3);
      caliperBRef.current.rotation.x += dt * 0.07;
    }
  });

  return (
    <group ref={rootRef} position={[0, -0.35, 0]}>
      {/* Inner faceted crystalline neural spindle */}
      <mesh ref={spindleRef} scale={[0.46, 1.08, 0.46]}>
        <octahedronGeometry args={[1, 0]} />
        <meshStandardMaterial
          color="#050811"
          emissive={palette.primary}
          emissiveIntensity={queryActive ? 0.95 : 0.38}
          metalness={0.92}
          roughness={0.14}
          flatShading
        />
      </mesh>

      {/* Outer translucent faceted crystal containment prism */}
      <mesh
        ref={shellRef}
        material={crystalMat}
        onClick={(e) => {
          e.stopPropagation();
          onTriggerPulse?.();
        }}
        onPointerOver={() => {
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          document.body.style.cursor = "auto";
        }}
      >
        <icosahedronGeometry args={[1.18, 0]} />
      </mesh>

      {/* Subtle architectural crystal edge wireframe highlight */}
      <mesh rotation={[0.1, 0.2, 0]}>
        <icosahedronGeometry args={[1.22, 0]} />
        <meshBasicMaterial color={palette.rim} wireframe transparent opacity={0.12} />
      </mesh>

      {/* Staggered dark obsidian cantilevered monolith arches */}
      <group ref={caliperARef} rotation={[Math.PI * 0.42, 0.3, 0]}>
        <mesh>
          <torusGeometry args={[1.76, 0.036, 8, 64, Math.PI * 0.58]} />
          <meshStandardMaterial color={palette.metal} metalness={0.86} roughness={0.34} flatShading />
        </mesh>
        <mesh rotation={[0, 0, Math.PI]}>
          <torusGeometry args={[1.76, 0.036, 8, 64, Math.PI * 0.58]} />
          <meshStandardMaterial color={palette.metal} metalness={0.86} roughness={0.34} flatShading />
        </mesh>
        <mesh>
          <torusGeometry args={[1.82, 0.005, 8, 96]} />
          <meshBasicMaterial color={palette.primary} transparent opacity={0.28} />
        </mesh>
      </group>

      <group ref={caliperBRef} rotation={[0.38, Math.PI * 0.32, 0.4]}>
        <mesh>
          <torusGeometry args={[2.16, 0.026, 8, 64, Math.PI * 0.44]} />
          <meshStandardMaterial color={palette.metal} metalness={0.88} roughness={0.3} flatShading />
        </mesh>
        <mesh rotation={[0, 0, Math.PI]}>
          <torusGeometry args={[2.16, 0.026, 8, 64, Math.PI * 0.44]} />
          <meshStandardMaterial color={palette.metal} metalness={0.88} roughness={0.3} flatShading />
        </mesh>
      </group>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Restrained Shockwave Ring + Crystalline Sparks                             */
/* -------------------------------------------------------------------------- */
function ShockwaveBurst({ pulseToken, pulseStateRef, palette }) {
  const ringRef = useRef();
  const sparksRef = useRef();
  const count = 48;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const dirs = useMemo(() => {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const elev = Math.sin(i * 2.13) * 0.35;
      arr.push(
        new THREE.Vector3(Math.cos(a), elev, Math.sin(a))
          .normalize()
          .multiplyScalar(2.4 + (i % 4) * 0.5)
      );
    }
    return arr;
  }, []);

  const burstStartRef = useRef(-10);

  useEffect(() => {
    if (pulseToken > 0) burstStartRef.current = performance.now() * 0.001;
  }, [pulseToken]);

  useFrame(() => {
    const elapsed = performance.now() * 0.001 - burstStartRef.current;
    const duration = 2.0;

    if (elapsed >= 0 && elapsed < duration) {
      const p = elapsed / duration;
      const easeOut = 1 - Math.pow(1 - p, 3);
      pulseStateRef.current.radius = easeOut * 16.5;
      pulseStateRef.current.alpha = Math.max(0, 1 - p);
      pulseStateRef.current.coreGlow = Math.max(0, 1 - p * 1.65);

      if (ringRef.current) {
        ringRef.current.visible = true;
        ringRef.current.scale.setScalar(1.0 + easeOut * 6.0);
        ringRef.current.material.opacity = (1 - p) * 0.45;
      }
      if (sparksRef.current) {
        sparksRef.current.visible = true;
        for (let i = 0; i < count; i++) {
          const v = dirs[i];
          dummy.position.set(v.x * easeOut * 1.85, v.y * easeOut * 1.4 - 0.35, v.z * easeOut * 1.85);
          dummy.scale.setScalar(Math.max(0.001, (1 - p) * 0.055));
          dummy.updateMatrix();
          sparksRef.current.setMatrixAt(i, dummy.matrix);
        }
        sparksRef.current.instanceMatrix.needsUpdate = true;
      }
    } else {
      pulseStateRef.current.radius = -5;
      pulseStateRef.current.alpha = 0;
      pulseStateRef.current.coreGlow = Math.max(0, pulseStateRef.current.coreGlow * 0.9);
      if (ringRef.current) ringRef.current.visible = false;
      if (sparksRef.current) sparksRef.current.visible = false;
    }
  });

  return (
    <group>
      <mesh ref={ringRef} visible={false} rotation={[Math.PI / 2, 0, 0]} position={[0, -0.35, 0]}>
        <torusGeometry args={[1.0, 0.016, 8, 96]} />
        <meshBasicMaterial color={palette.primary} transparent opacity={0} depthWrite={false} />
      </mesh>
      <instancedMesh ref={sparksRef} visible={false} args={[undefined, undefined, count]}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color={palette.rim} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Sanctuary Crystal Beacons (No Cluttering Air Stickers!)                    */
/* -------------------------------------------------------------------------- */
function NeuralNetwork({
  progressRef,
  onSelectNode,
  activeNodeId,
  activeQueryNodes,
  palette,
  reducedMotion,
}) {
  const pulseMeshRef = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const pulseCountPerLink = 2;

  const links = useMemo(() => {
    return CORE_NODES.map((node) => {
      const start = new THREE.Vector3(0, -0.35, 0);
      const end = new THREE.Vector3(...node.position);
      const mid = start.clone().lerp(end, 0.5);
      mid.y += 0.48;
      mid.z += 0.35;
      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.007, 6, false);
      return { node, curve, tubeGeo };
    });
  }, []);

  useEffect(() => () => links.forEach((l) => l.tubeGeo.dispose()), [links]);

  useFrame((state) => {
    if (!pulseMeshRef.current) return;
    const t = reducedMotion ? 0.35 : state.clock.elapsedTime;
    const boost = 1 + (progressRef.current?.smoothScroll || 0) * 0.6;

    let idx = 0;
    links.forEach((link, linkIdx) => {
      const lit = activeQueryNodes.includes(link.node.id);
      const speedMult = lit ? 2.5 : 1.0;
      for (let p = 0; p < pulseCountPerLink; p++) {
        const u = (t * 0.24 * boost * speedMult + linkIdx * 0.22 + p * 0.5) % 1;
        const pos = link.curve.getPointAt(u);
        dummy.position.copy(pos);
        const s = (lit ? 0.05 : 0.025) + Math.sin(u * Math.PI) * (lit ? 0.04 : 0.015);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        pulseMeshRef.current.setMatrixAt(idx++, dummy.matrix);
      }
    });
    pulseMeshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      {links.map(({ node, tubeGeo }) => {
        const isQueryLit = activeQueryNodes.includes(node.id);
        const isSelected = activeNodeId === node.id || isQueryLit;
        const anchorHeight = node.position[1] + 2.64;

        return (
          <group key={node.id}>
            <mesh geometry={tubeGeo}>
              <meshBasicMaterial
                color={isQueryLit ? palette.rim : node.color}
                transparent
                opacity={isQueryLit ? 0.78 : isSelected ? 0.48 : 0.14}
                depthWrite={false}
              />
            </mesh>

            {/* Slender ground anchor filament down onto frozen ice floor */}
            <mesh position={[node.position[0], -2.64 + anchorHeight * 0.5, node.position[2]]}>
              <cylinderGeometry args={[0.004, 0.004, anchorHeight, 4]} />
              <meshBasicMaterial color={palette.secondary} transparent opacity={0.18} />
            </mesh>

            <group
              position={node.position}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = "pointer";
              }}
              onPointerOut={() => {
                document.body.style.cursor = "auto";
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectNode?.(node);
              }}
            >
              {/* Faceted obsidian beacon spire */}
              <mesh scale={isSelected ? [0.19, 0.38, 0.19] : [0.15, 0.28, 0.15]}>
                <octahedronGeometry args={[1, 0]} />
                <meshStandardMaterial
                  color="#070c17"
                  emissive={node.color}
                  emissiveIntensity={isQueryLit ? 1.25 : isSelected ? 0.75 : 0.28}
                  metalness={0.88}
                  roughness={0.2}
                  flatShading
                />
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]} scale={isSelected ? 1.32 : 1.0}>
                <torusGeometry args={[0.28, 0.007, 8, 32]} />
                <meshBasicMaterial
                  color={node.color}
                  transparent
                  opacity={isQueryLit ? 0.85 : isSelected ? 0.55 : 0.22}
                />
              </mesh>
            </group>
          </group>
        );
      })}

      <instancedMesh
        ref={pulseMeshRef}
        args={[undefined, undefined, links.length * pulseCountPerLink]}
      >
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color={palette.rim} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Zone 1: Prismatic Frosted Data Monoliths                                   */
/* -------------------------------------------------------------------------- */
function PrismaticDocuments({ progressRef, isMobile, reducedMotion, queryActive }) {
  const groupRef = useRef();
  const docSpecs = useMemo(() => {
    const types = [
      { badge: "PDF", color: "#38bdf8" },
      { badge: "DOCX", color: "#60a5fa" },
      { badge: "WEB", color: "#2dd4bf" },
      { badge: "CSV", color: "#818cf8" },
      { badge: "TXT", color: "#94a3b8" },
      { badge: "API", color: "#6366f1" },
    ];
    const count = isMobile ? 5 : 8;
    return Array.from({ length: count }, (_, i) => ({
      ...types[i % types.length],
      angle: (i / count) * Math.PI * 2 + 0.35,
      baseRadius: 4.15 + (i % 3) * 0.65,
      yOffset: -1.15 + (i % 4) * 0.42,
      speed: 0.036 + (i % 2) * 0.015,
      tilt: ((i % 3) - 1) * 0.08,
    }));
  }, [isMobile]);

  const textures = useMemo(() => {
    const map = {};
    ["PDF", "DOCX", "WEB", "CSV", "TXT", "API"].forEach((badge) => {
      map[badge] = createDocumentTexture("#94a3b8", badge);
    });
    return map;
  }, []);

  useEffect(() => () => Object.values(textures).forEach((tex) => tex.dispose()), [textures]);

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const scroll = progressRef.current?.smoothScroll || 0;
    const pull = scroll < 0.28 ? 1.0 - (scroll / 0.28) * 0.22 : 0.78 + (scroll - 0.28) * 0.6;

    groupRef.current.children.forEach((child, i) => {
      const spec = docSpecs[i];
      if (!spec) return;
      const a = spec.angle + t * spec.speed + scroll * 0.9;
      const r = spec.baseRadius * (queryActive && i < 3 ? 0.76 : pull);
      child.position.set(
        Math.cos(a) * r,
        spec.yOffset + Math.sin(t * 0.55 + i) * 0.12,
        Math.sin(a) * r * 0.78
      );
      child.rotation.y = -a + Math.PI / 2;
      child.rotation.z = spec.tilt;
    });
  });

  return (
    <group ref={groupRef}>
      {docSpecs.map((spec, idx) => (
        <mesh key={idx}>
          <boxGeometry args={[0.5, 0.72, 0.04]} />
          <meshStandardMaterial
            map={textures[spec.badge]}
            emissive={spec.color}
            emissiveIntensity={queryActive && idx < 3 ? 0.35 : 0.09}
            metalness={0.55}
            roughness={0.28}
            transparent
            opacity={0.78}
          />
        </mesh>
      ))}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Zone 2: Architectural Crystal Lattice Organ (42 Hex Basalt Prisms)         */
/* -------------------------------------------------------------------------- */
function CrystalVectorOrgan({ progressRef, palette, isMobile, reducedMotion }) {
  const meshRef = useRef();
  const count = isMobile ? 22 : 42;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const cA = useMemo(() => new THREE.Color(), []);
  const cB = useMemo(() => new THREE.Color(), []);
  const tmpC = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    if (!meshRef.current) return;
    cA.set(palette.metal);
    cB.set(palette.primary);
    for (let i = 0; i < count; i++) {
      tmpC.lerpColors(cA, cB, 0.25 + (i / count) * 0.55);
      meshRef.current.setColorAt(i, tmpC);
    }
    if (meshRef.current.instanceColor) meshRef.current.instanceColor.needsUpdate = true;
  }, [count, palette, cA, cB, tmpC]);

  useFrame((state) => {
    if (!meshRef.current) return;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const scroll = progressRef.current?.smoothScroll || 0;
    const emphasis = Math.max(0, 1 - Math.abs(scroll - 0.3) / 0.24);

    for (let i = 0; i < count; i++) {
      const ratio = i / count;
      const angle = ratio * Math.PI * 3.1 + t * 0.08 + scroll * 1.4;
      const radius = 3.15 + (i % 2) * 0.38;
      const wave = 0.5 + 0.5 * Math.sin(t * 1.55 + i * 0.42);
      const h = 0.24 + emphasis * (0.65 + wave * 1.15);

      dummy.position.set(
        Math.cos(angle) * radius,
        -2.64 + h * 0.5,
        Math.sin(angle) * radius
      );
      dummy.rotation.set(0, -angle, 0);
      dummy.scale.set(0.072, h, 0.072);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]}>
      <cylinderGeometry args={[1, 1.12, 1, 6]} />
      <meshStandardMaterial metalness={0.82} roughness={0.28} flatShading />
    </instancedMesh>
  );
}

/* -------------------------------------------------------------------------- */
/* Zone 3: Precision Optical Retrieval Trajectory Arc                         */
/* -------------------------------------------------------------------------- */
function RetrievalQueryBeam({ progressRef, palette, reducedMotion, queryActive }) {
  const cometRef = useRef();
  const beamRef = useRef();
  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-4.0, -1.6, 3.2),
        new THREE.Vector3(-1.4, 1.35, 1.4),
        new THREE.Vector3(3.35, -0.1, -0.6),
        new THREE.Vector3(0.0, -0.35, 0.0),
      ]),
    []
  );
  const tubeGeo = useMemo(() => new THREE.TubeGeometry(curve, 64, 0.012, 8, false), [curve]);

  useEffect(() => () => tubeGeo.dispose(), [tubeGeo]);

  useFrame((state) => {
    const scroll = progressRef.current?.smoothScroll || 0;
    const base = Math.max(0, 1 - Math.abs(scroll - 0.46) / 0.19);
    const active = queryActive ? 1.0 : base;
    if (beamRef.current) {
      beamRef.current.material.opacity = active * (queryActive ? 0.62 : 0.34);
      beamRef.current.visible = active > 0.02;
    }
    if (cometRef.current) {
      cometRef.current.visible = active > 0.02;
      const speed = queryActive ? 1.05 : 0.48;
      const u = reducedMotion ? 0.5 : (state.clock.elapsedTime * speed) % 1;
      cometRef.current.position.copy(curve.getPointAt(u));
      cometRef.current.scale.setScalar((queryActive ? 0.085 : 0.06) + Math.sin(u * Math.PI) * 0.035);
    }
  });

  return (
    <group>
      <mesh ref={beamRef} geometry={tubeGeo} visible={false}>
        <meshBasicMaterial color={palette.primary} transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh ref={cometRef} visible={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color={palette.rim} toneMapped={false} />
      </mesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Zone 4: 10 Sanctuary Perimeter Basalt Monolith Pylons                      */
/* -------------------------------------------------------------------------- */
function McpValleyPylons({ progressRef, palette, reducedMotion, onSelectNode, activeNodeId }) {
  const ringRef = useRef();
  const packetRef = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const radius = 6.25;

  const pylons = useMemo(() => {
    return MCP_ORBIT_NODES.map((node, i) => {
      const angle = (i / MCP_ORBIT_NODES.length) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const capPos = [x, -1.35, z];
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, -1.35, z),
        new THREE.Vector3(x * 0.52, 0.35, z * 0.52),
        new THREE.Vector3(0, -0.35, 0),
      ]);
      const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(32));
      const mat = new THREE.LineBasicMaterial({ color: node.color, transparent: true, opacity: 0.16 });
      const lineObj = new THREE.Line(geo, mat);
      return { node, x, z, angle, capPos, curve, geo, mat, lineObj };
    });
  }, []);

  useEffect(() => {
    return () => {
      pylons.forEach((p) => {
        p.geo.dispose();
        p.mat.dispose();
      });
    };
  }, [pylons]);

  useFrame((state, delta) => {
    const dt = reducedMotion ? 0 : Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const scroll = progressRef.current?.smoothScroll || 0;
    const focus = Math.max(0, Math.min(1, (scroll - 0.44) / 0.2));

    if (ringRef.current) {
      ringRef.current.rotation.y += dt * 0.025;
    }

    pylons.forEach((p) => {
      const isSelected = activeNodeId === p.node.id;
      p.mat.opacity = isSelected ? 0.85 : 0.1 + focus * 0.16;
    });

    if (packetRef.current) {
      pylons.forEach((p, idx) => {
        const u = reducedMotion ? 0.5 : (t * 0.26 + idx * 0.11) % 1;
        dummy.position.copy(p.curve.getPointAt(u));
        dummy.scale.setScalar(0.026 + focus * 0.022);
        dummy.updateMatrix();
        packetRef.current.setMatrixAt(idx, dummy.matrix);
      });
      packetRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={ringRef}>
      {pylons.map(({ node, x, z, angle, capPos, lineObj }) => {
        const isSelected = activeNodeId === node.id;
        return (
          <group key={node.id}>
            <primitive object={lineObj} />
            {/* Carved hex basalt monolith anchored into frozen basin */}
            <group
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = "pointer";
              }}
              onPointerOut={() => {
                document.body.style.cursor = "auto";
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectNode?.(node);
              }}
            >
              <mesh position={[x, -2.14, z]} rotation={[0, -angle, 0]}>
                <cylinderGeometry args={[0.11, 0.16, 1.02, 6]} />
                <meshStandardMaterial
                  color={palette.metal}
                  metalness={0.8}
                  roughness={0.38}
                  flatShading
                />
              </mesh>
              {/* Levitating crystal capstone */}
              <mesh position={capPos} scale={isSelected ? 1.5 : 1.0}>
                <octahedronGeometry args={[0.13, 0]} />
                <meshStandardMaterial
                  color="#060a14"
                  emissive={node.color}
                  emissiveIntensity={isSelected ? 1.3 : 0.4}
                  metalness={0.9}
                  roughness={0.18}
                  flatShading
                />
              </mesh>
            </group>
          </group>
        );
      })}
      <instancedMesh ref={packetRef} args={[undefined, undefined, pylons.length]}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color={palette.rim} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Quiet Dual-Layer Parallax Alpine Ash & Ice Crystals                        */
/* -------------------------------------------------------------------------- */
function Starfield({ isMobile, palette, reducedMotion }) {
  const farRef = useRef();
  const nearRef = useRef();
  const farCount = isMobile ? 320 : 750;
  const nearCount = isMobile ? 60 : 140;
  const glowTex = useMemo(() => createGlowTexture(), []);

  const farData = useMemo(
    () => createStarfieldData(farCount, ["#64748b", "#94a3b8", palette.primary, "#cbd5e1"]),
    [farCount, palette.primary]
  );
  const nearData = useMemo(
    () => createStarfieldData(nearCount, [palette.primary, palette.rim, "#94a3b8"]),
    [nearCount, palette.primary, palette.rim]
  );

  const farGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(farData.positions, 3));
    g.setAttribute("color", new THREE.BufferAttribute(farData.colors, 3));
    return g;
  }, [farData]);

  const nearGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(nearData.positions, 3));
    g.setAttribute("color", new THREE.BufferAttribute(nearData.colors, 3));
    return g;
  }, [nearData]);

  useEffect(() => {
    return () => {
      farGeo.dispose();
      nearGeo.dispose();
    };
  }, [farGeo, nearGeo]);

  useEffect(() => () => glowTex.dispose(), [glowTex]);

  useFrame((_, delta) => {
    if (reducedMotion) return;
    const dt = Math.min(delta, 0.05);
    if (farRef.current) farRef.current.rotation.y += dt * 0.006;
    if (nearRef.current) {
      nearRef.current.rotation.y -= dt * 0.011;
      nearRef.current.rotation.x += dt * 0.003;
    }
  });

  return (
    <group>
      <points ref={farRef} geometry={farGeo}>
        <pointsMaterial size={isMobile ? 0.04 : 0.046} vertexColors transparent opacity={0.34} depthWrite={false} />
      </points>
      <points ref={nearRef} geometry={nearGeo}>
        <pointsMaterial
          size={isMobile ? 0.09 : 0.1}
          map={glowTex}
          vertexColors
          transparent
          opacity={0.14}
          depthWrite={false}
        />
      </points>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Inertial Crane Camera Rig w/ Viewpoint Modes & Drag-to-Orbit               */
/* -------------------------------------------------------------------------- */
function CameraRig({ progressRef, cameraMode }) {
  const { camera } = useThree();
  const desiredPos = useMemo(() => new THREE.Vector3(0, 0.85, 10.8), []);
  const desiredTarget = useMemo(() => new THREE.Vector3(0, -0.25, 0), []);
  const currentTarget = useMemo(() => new THREE.Vector3(0, -0.25, 0), []);
  const upAxis = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  useFrame(() => {
    const rawScroll = progressRef.current?.scroll || 0;
    const prevSmooth = progressRef.current?.smoothScroll ?? rawScroll;
    const smoothScroll = THREE.MathUtils.lerp(prevSmooth, rawScroll, 0.085);
    if (progressRef.current) {
      progressRef.current.smoothScroll = smoothScroll;
      progressRef.current.scrollVelocity = (progressRef.current.scrollVelocity || 0) * 0.9;
    }

    const mx = progressRef.current?.mouseX || 0;
    const my = progressRef.current?.mouseY || 0;
    const yaw = progressRef.current?.dragYaw || 0;
    const pitch = progressRef.current?.dragPitch || 0;

    if (cameraMode === "core") {
      desiredPos.set(0.25, 0.2, 5.1);
      desiredTarget.set(0.0, -0.35, 0.0);
    } else if (cameraMode === "overview") {
      desiredPos.set(0.0, 6.8, 11.4);
      desiredTarget.set(0.0, -1.2, 0.0);
    } else {
      sampleCameraKeyframe(smoothScroll, desiredPos, desiredTarget);
    }

    const offset = desiredPos.clone().sub(desiredTarget);
    offset.applyAxisAngle(upAxis, yaw);
    desiredPos.copy(desiredTarget).add(offset);
    desiredPos.x += mx * 0.52;
    desiredPos.y += -my * 0.28 + pitch * 1.15;

    if (!progressRef.current?.isDragging && progressRef.current) {
      progressRef.current.dragYaw = (progressRef.current.dragYaw || 0) * 0.94;
      progressRef.current.dragPitch = (progressRef.current.dragPitch || 0) * 0.94;
    }

    camera.position.lerp(desiredPos, 0.055);
    currentTarget.lerp(desiredTarget, 0.06);
    camera.lookAt(currentTarget);
  });

  return null;
}

/* -------------------------------------------------------------------------- */
/* Public Lazy-Loaded 3D Sanctuary World                                      */
/* -------------------------------------------------------------------------- */
export default function LandingScene3D({
  progressRef,
  onSelectNode,
  activeNodeId,
  activeQueryNodes = [],
  paletteId = "quantum",
  cameraMode = "story",
  pulseToken = 0,
  onTriggerPulse,
  reducedMotion = false,
  onContextLost,
}) {
  const palette = SCENE_PALETTES[paletteId] || SCENE_PALETTES.quantum;
  const pulseStateRef = useRef({ radius: -5, alpha: 0, coreGlow: 0 });
  const dragStartRef = useRef({ x: 0, y: 0 });
  const queryActive = activeQueryNodes.length > 0;

  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= 768
  );
  const [isTabHidden, setIsTabHidden] = useState(false);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    const onVisibility = () => setIsTabHidden(Boolean(document.hidden));
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const handlePointerDown = (e) => {
    if (!progressRef.current) return;
    progressRef.current.isDragging = true;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
  };
  const handlePointerMove = (e) => {
    if (!progressRef.current?.isDragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    progressRef.current.dragYaw = THREE.MathUtils.clamp(
      (progressRef.current.dragYaw || 0) - dx * 0.0045,
      -1.45,
      1.45
    );
    progressRef.current.dragPitch = THREE.MathUtils.clamp(
      (progressRef.current.dragPitch || 0) + dy * 0.004,
      -0.75,
      0.75
    );
  };
  const handlePointerUp = () => {
    if (progressRef.current) progressRef.current.isDragging = false;
  };

  return (
    <div
      className="landing-canvas-wrap"
      aria-hidden="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      <Canvas
        frameloop={isTabHidden ? "never" : "always"}
        dpr={isMobile ? [1, 1.25] : [1, 1.65]}
        camera={{ position: [0, 0.85, 10.8], fov: isMobile ? 52 : 41, near: 0.1, far: 80 }}
        gl={{
          antialias: !isMobile,
          powerPreference: "high-performance",
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.86,
        }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener(
            "webglcontextlost",
            (e) => {
              e.preventDefault();
              onContextLost?.();
            },
            false
          );
        }}
      >
        <color attach="background" args={[palette.fog]} />
        <fog attach="fog" args={[palette.fog, 14, 38]} />

        {/* Architectural key + cold horizon rim lighting */}
        <ambientLight intensity={0.14} color="#64748b" />
        <hemisphereLight args={[palette.rim, "#03050a", 0.28]} />
        <pointLight position={[6, 5, 6]} intensity={8} distance={24} decay={2} color={palette.primary} />
        <pointLight position={[-6, -1.5, 5]} intensity={6} distance={22} decay={2} color={palette.accent} />
        <directionalLight position={[5, 12, -8]} intensity={0.55} color={palette.rim} />

        <AtmosphericDome palette={palette} reducedMotion={reducedMotion} />
        <CameraRig progressRef={progressRef} cameraMode={cameraMode} />
        <SanctuaryTerrain palette={palette} pulseStateRef={pulseStateRef} isMobile={isMobile} />
        <FrozenSanctuaryFloor
          progressRef={progressRef}
          palette={palette}
          pulseStateRef={pulseStateRef}
          reducedMotion={reducedMotion}
        />
        <VolumetricMist palette={palette} reducedMotion={reducedMotion} />
        <Starfield isMobile={isMobile} palette={palette} reducedMotion={reducedMotion} />

        <CrystallineSanctuaryCore
          progressRef={progressRef}
          palette={palette}
          pulseStateRef={pulseStateRef}
          queryActive={queryActive}
          onTriggerPulse={onTriggerPulse}
          reducedMotion={reducedMotion}
        />
        <ShockwaveBurst pulseToken={pulseToken} pulseStateRef={pulseStateRef} palette={palette} />
        <NeuralNetwork
          progressRef={progressRef}
          onSelectNode={onSelectNode}
          activeNodeId={activeNodeId}
          activeQueryNodes={activeQueryNodes}
          palette={palette}
          reducedMotion={reducedMotion}
        />
        <PrismaticDocuments
          progressRef={progressRef}
          isMobile={isMobile}
          reducedMotion={reducedMotion}
          queryActive={queryActive}
        />
        <CrystalVectorOrgan
          progressRef={progressRef}
          palette={palette}
          isMobile={isMobile}
          reducedMotion={reducedMotion}
        />
        <RetrievalQueryBeam
          progressRef={progressRef}
          palette={palette}
          reducedMotion={reducedMotion}
          queryActive={queryActive}
        />
        <McpValleyPylons
          progressRef={progressRef}
          palette={palette}
          reducedMotion={reducedMotion}
          onSelectNode={onSelectNode}
          activeNodeId={activeNodeId}
        />

        <BloomComposer enabled={!isMobile && !reducedMotion} />
      </Canvas>
      <div className="landing-atmosphere-vignette" />
      <div className="landing-film-grain" />
    </div>
  );
}
