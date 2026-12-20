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
  createLabelTexture,
  createStarfieldData,
  sampleCameraKeyframe,
} from "./sceneData";

/* -------------------------------------------------------------------------- */
/* Custom GLSL Shaders — Velvety Obsidian Cinema Aesthetic                    */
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
    vec3 col = mix(uSkyBottom, uSkyTop, smoothstep(0.0, 0.78, h));

    // Faint drifting volumetric twilight nebula band behind the horizon
    float band = exp(-pow((vWorldDir.y + 0.08) * 3.8, 2.0));
    float swirl = 0.5 + 0.5 * sin(vWorldDir.x * 2.6 + uTime * 0.06) * cos(vWorldDir.z * 2.2 - uTime * 0.04);
    col += uAccent * band * swirl * 0.055;

    // Anti-banding filmic dither
    col += (hash(gl_FragCoord.xy) - 0.5) * 0.008;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const CORE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPulse;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vHeight;

  float field(vec3 p) {
    float w1 = sin(p.x * 2.55 + uTime * 0.55) * cos(p.y * 2.35 - uTime * 0.42);
    float w2 = sin(p.z * 2.75 + uTime * 0.48 + w1 * 0.9) * cos(p.x * 1.9 - p.z * 1.6);
    float w3 = sin((p.x + p.y + p.z) * 3.6 - uTime * 0.75) * 0.3;
    return (w1 * 0.55 + w2 * 0.35 + w3 * 0.25);
  }

  void main() {
    float amp = 0.072 * (1.0 + uPulse * 0.95);
    float f = field(position);
    vec3 displaced = position + normal * (f * amp);

    // Finite-difference normal perturbation for liquid-obsidian specular contours
    float eps = 0.045;
    vec3 tangent = normalize(abs(normal.y) > 0.9 ? cross(normal, vec3(1.0, 0.0, 0.0)) : cross(normal, vec3(0.0, 1.0, 0.0)));
    vec3 bitangent = normalize(cross(normal, tangent));
    float fx = field(position + tangent * eps);
    float fy = field(position + bitangent * eps);
    vec3 bentNormal = normalize(normal - tangent * ((fx - f) * amp / eps) - bitangent * ((fy - f) * amp / eps));

    vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
    vNormal = normalize(normalMatrix * bentNormal);
    vViewDir = normalize(-mvPos.xyz);
    vHeight = f;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CORE_FRAG = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uColorPrimary;
  uniform vec3 uColorAccent;
  uniform vec3 uRimColor;
  uniform float uTime;
  uniform float uPulse;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vHeight;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    float ndv = max(dot(N, V), 0.0);

    // Deep dark liquid obsidian interior with tight razor-sharp rim sheen
    float fresnel = pow(1.0 - ndv, 3.4);
    float thinRim = pow(1.0 - ndv, 6.2);
    float band = 0.5 + 0.5 * sin(vHeight * 4.2 + uTime * 0.45 + N.y * 2.2);

    vec3 edgeCol = mix(uColorAccent, uColorPrimary, band);
    vec3 col = mix(uBaseColor, edgeCol * 0.52, fresnel * 0.82);
    col += uRimColor * thinRim * (0.42 + uPulse * 0.35);

    // Controlled dual-studio specular highlights (crisp metallic reflection, never whiteout)
    vec3 keyDir = normalize(vec3(0.6, 0.82, 0.65));
    vec3 fillDir = normalize(vec3(-0.75, -0.35, 0.55));
    float specKey = pow(max(dot(N, normalize(keyDir + V)), 0.0), 72.0);
    float specFill = pow(max(dot(N, normalize(fillDir + V)), 0.0), 32.0);
    col += uRimColor * specKey * 0.48;
    col += uColorAccent * specFill * 0.16;

    // Subtle internal vein glow only during crest / shockwave
    float vein = smoothstep(0.45, 0.85, vHeight);
    col += uColorPrimary * vein * (0.09 + uPulse * 0.28);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const HALO_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const HALO_FRAG = /* glsl */ `
  uniform vec3 uColorPrimary;
  uniform vec3 uColorAccent;
  uniform float uPulse;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    float fresnel = pow(1.0 - max(dot(vNormal, vViewDir), 0.0), 4.2);
    vec3 col = mix(uColorAccent, uColorPrimary, vNormal.y * 0.5 + 0.5);
    float alpha = fresnel * (0.24 + uPulse * 0.26);
    gl_FragColor = vec4(col * (0.42 + uPulse * 0.45), alpha);
  }
`;

const GRID_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying float vElev;

  void main() {
    vec3 p = position;
    // Transform plane local XY into XZ world-like radius for gentle valley topography
    float r = length(p.xy);
    float valley = smoothstep(3.2, 16.0, r);
    float hill = (sin(p.x * 0.28 + uTime * 0.12) * cos(p.y * 0.24 - uTime * 0.1)) * 0.65;
    float ridge = sin(r * 0.55 - uTime * 0.22) * 0.18;
    p.z += valley * (hill + ridge);
    vElev = p.z;

    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorldPos = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const GRID_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uShockwave;
  uniform float uShockAlpha;
  uniform vec3 uColorPrimary;
  uniform vec3 uColorAccent;
  varying vec3 vWorldPos;
  varying float vElev;

  void main() {
    vec2 p = vWorldPos.xz;
    float dist = length(p);

    vec2 gridMinor = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(0.001));
    float minor = 1.0 - min(min(gridMinor.x, gridMinor.y), 1.0);

    vec2 pMajor = p * 0.25;
    vec2 gridMajor = abs(fract(pMajor - 0.5) - 0.5) / max(fwidth(pMajor), vec2(0.001));
    float major = 1.0 - min(min(gridMajor.x, gridMajor.y), 1.0);

    float fade = 1.0 - smoothstep(4.2, 23.0, dist);
    float centerShadow = smoothstep(1.2, 4.2, dist);

    // Subtle slow architectural scan ring
    float scanR = mod(uTime * 1.55, 20.0);
    float scan = smoothstep(0.55, 0.0, abs(dist - scanR)) * (1.0 - scanR / 20.0);

    // Shockwave ring triggered on pulse / Space
    float shock = smoothstep(0.75, 0.0, abs(dist - uShockwave)) * uShockAlpha;

    // Dark obsidian terrain tint beneath crisp hairline grid
    vec3 col = vec3(0.015, 0.022, 0.04) * (0.65 + clamp(vElev, 0.0, 1.0) * 0.6);
    col += mix(vec3(0.28, 0.36, 0.48), uColorPrimary, 0.35) * (minor * 0.08 + major * 0.16) * centerShadow;
    col += mix(uColorPrimary, uColorAccent, 0.4) * (scan * 0.18 + shock * 0.68);

    float alpha = fade * (0.06 + minor * 0.08 + major * 0.18 + scan * 0.24 + shock * 0.65);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.72));
  }
`;

/* -------------------------------------------------------------------------- */
/* Restrained Selective Bloom (Threshold 0.90 — zero screen washout)          */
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
      0.24, // restrained cinematic sheen
      0.42, // tight halo radius
      0.90  // only bright pinpoint comets & sparks bloom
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
/* Anti-Banding Volumetric Atmospheric Dome                                   */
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
    <mesh material={material} scale={[42, 42, 42]}>
      <sphereGeometry args={[1, 32, 24]} />
    </mesh>
  );
}

/* -------------------------------------------------------------------------- */
/* Undulating Obsidian Digital Topography Grid                                */
/* -------------------------------------------------------------------------- */
function HorizonGrid({ palette, pulseStateRef, reducedMotion }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GRID_VERT,
        fragmentShader: GRID_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uShockwave: { value: -5 },
          uShockAlpha: { value: 0 },
          uColorPrimary: { value: new THREE.Color(palette.primary) },
          uColorAccent: { value: new THREE.Color(palette.accent) },
        },
        transparent: true,
        depthWrite: false,
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    material.uniforms.uColorPrimary.value.set(palette.primary);
    material.uniforms.uColorAccent.value.set(palette.accent);
  }, [palette, material]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame((state) => {
    material.uniforms.uTime.value = reducedMotion ? 0 : state.clock.elapsedTime;
    material.uniforms.uShockwave.value = pulseStateRef.current.radius;
    material.uniforms.uShockAlpha.value = pulseStateRef.current.alpha;
  });

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.95, 0]} material={material}>
      <planeGeometry args={[56, 56, 64, 64]} />
    </mesh>
  );
}

/* -------------------------------------------------------------------------- */
/* Liquid-Obsidian Ferrofluid Core + Machined Gunmetal Gimbal Assembly        */
/* -------------------------------------------------------------------------- */
function AICore({ progressRef, palette, pulseStateRef, queryActive, onTriggerPulse, reducedMotion }) {
  const groupRef = useRef();
  const cageRef = useRef();
  const ringARef = useRef();
  const ringBRef = useRef();
  const ringCRef = useRef();
  const ticksRef = useRef();
  const tickDummy = useMemo(() => new THREE.Object3D(), []);

  const coreMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: CORE_VERT,
        fragmentShader: CORE_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uPulse: { value: 0 },
          uBaseColor: { value: new THREE.Color(palette.coreInner) },
          uColorPrimary: { value: new THREE.Color(palette.primary) },
          uColorAccent: { value: new THREE.Color(palette.accent) },
          uRimColor: { value: new THREE.Color(palette.rim) },
        },
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const haloMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: HALO_VERT,
        fragmentShader: HALO_FRAG,
        uniforms: {
          uPulse: { value: 0 },
          uColorPrimary: { value: new THREE.Color(palette.primary) },
          uColorAccent: { value: new THREE.Color(palette.accent) },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    coreMat.uniforms.uBaseColor.value.set(palette.coreInner);
    coreMat.uniforms.uColorPrimary.value.set(palette.primary);
    coreMat.uniforms.uColorAccent.value.set(palette.accent);
    coreMat.uniforms.uRimColor.value.set(palette.rim);
    haloMat.uniforms.uColorPrimary.value.set(palette.primary);
    haloMat.uniforms.uColorAccent.value.set(palette.accent);
  }, [palette, coreMat, haloMat]);

  useEffect(() => {
    if (!ticksRef.current) return;
    const count = 60;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const r = 2.68;
      tickDummy.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      tickDummy.rotation.set(0, -a, 0);
      tickDummy.scale.set(i % 5 === 0 ? 0.14 : 0.055, 0.012, 0.012);
      tickDummy.updateMatrix();
      ticksRef.current.setMatrixAt(i, tickDummy.matrix);
    }
    ticksRef.current.instanceMatrix.needsUpdate = true;
  }, [tickDummy]);

  useEffect(() => {
    return () => {
      coreMat.dispose();
      haloMat.dispose();
    };
  }, [coreMat, haloMat]);

  useFrame((state, delta) => {
    const dt = reducedMotion ? 0 : Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const scroll = progressRef.current?.scroll || 0;
    const vel = progressRef.current?.scrollVelocity || 0;
    const mx = progressRef.current?.mouseX || 0;
    const my = progressRef.current?.mouseY || 0;
    const pulse = Math.max(pulseStateRef.current.coreGlow, queryActive ? 0.45 : 0);

    coreMat.uniforms.uTime.value = reducedMotion ? 0 : t;
    coreMat.uniforms.uPulse.value = THREE.MathUtils.lerp(coreMat.uniforms.uPulse.value, pulse, 0.1);
    haloMat.uniforms.uPulse.value = coreMat.uniforms.uPulse.value;

    if (groupRef.current) {
      const heroOffset = Math.max(0, 1 - scroll * 4.5) * -0.35;
      groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, heroOffset, 0.06);

      const baseScale = 0.96 + Math.sin(scroll * Math.PI) * 0.08 - Math.max(0, scroll - 0.72) * 0.36;
      const targetScale = baseScale + pulse * 0.08;
      groupRef.current.scale.setScalar(THREE.MathUtils.lerp(groupRef.current.scale.x, targetScale, 0.08));
      groupRef.current.rotation.y = THREE.MathUtils.lerp(
        groupRef.current.rotation.y,
        mx * 0.3 + scroll * 1.45,
        0.05
      );
      groupRef.current.rotation.x = THREE.MathUtils.lerp(
        groupRef.current.rotation.x,
        -my * 0.2 + vel * 0.08,
        0.05
      );
    }
    if (cageRef.current) {
      cageRef.current.rotation.y -= dt * 0.1;
      cageRef.current.rotation.z += dt * 0.05;
    }
    if (ringARef.current) ringARef.current.rotation.z += dt * (0.2 + vel * 0.9 + pulse * 0.85);
    if (ringBRef.current) {
      ringBRef.current.rotation.x += dt * (0.14 + vel * 0.5);
      ringBRef.current.rotation.y += dt * 0.1;
    }
    if (ringCRef.current) ringCRef.current.rotation.y -= dt * 0.065;
  });

  return (
    <group ref={groupRef} position={[0, -0.35, 0]}>
      {/* Sculpted clickable liquid-obsidian core */}
      <mesh
        material={coreMat}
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
        <icosahedronGeometry args={[1.02, 24]} />
      </mesh>

      {/* Ultra-fine structural geodesic hairline cage */}
      <mesh ref={cageRef}>
        <icosahedronGeometry args={[1.42, 1]} />
        <meshBasicMaterial color={palette.rim} wireframe transparent opacity={0.1} />
      </mesh>

      {/* Whisper-soft moody Fresnel corona (non-glaring) */}
      <mesh material={haloMat}>
        <sphereGeometry args={[1.56, 40, 40]} />
      </mesh>

      {/* Machined anodized gunmetal gimbal rings with subtle luminous inlays */}
      <group ref={ringARef} rotation={[Math.PI * 0.43, 0.22, 0]}>
        <mesh>
          <torusGeometry args={[1.95, 0.026, 16, 128]} />
          <meshStandardMaterial color={palette.metal} metalness={0.92} roughness={0.28} />
        </mesh>
        <mesh>
          <torusGeometry args={[1.98, 0.005, 8, 128]} />
          <meshBasicMaterial color={palette.primary} transparent opacity={0.55} />
        </mesh>
      </group>

      <group ref={ringBRef} rotation={[0.52, Math.PI * 0.34, 0]}>
        <mesh>
          <torusGeometry args={[2.24, 0.02, 14, 128]} />
          <meshStandardMaterial color={palette.metal} metalness={0.88} roughness={0.32} />
        </mesh>
        <mesh>
          <torusGeometry args={[2.265, 0.0045, 8, 128]} />
          <meshBasicMaterial color={palette.accent} transparent opacity={0.48} />
        </mesh>
      </group>

      {/* Etched precision instrument ring with 60 radial tick marks */}
      <group ref={ringCRef} rotation={[0.16, 0, -0.14]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[2.68, 0.006, 8, 128]} />
          <meshBasicMaterial color={palette.secondary} transparent opacity={0.2} />
        </mesh>
        <instancedMesh ref={ticksRef} args={[undefined, undefined, 60]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color={palette.rim} transparent opacity={0.26} />
        </instancedMesh>
      </group>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* NEW: Keplerian Orbital Micro-Shard Flow Ribbon (Igloo-inspired elegance)   */
/* -------------------------------------------------------------------------- */
function KeplerDustRibbon({ progressRef, palette, isMobile, reducedMotion }) {
  const meshRef = useRef();
  const count = isMobile ? 70 : 150;
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const shards = useMemo(() => {
    let seed = 918273;
    const rand = () => {
      seed += 0x6d2b79f5;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return Array.from({ length: count }, (_, i) => ({
      angle: (i / count) * Math.PI * 2 + rand() * 0.2,
      radius: 3.05 + rand() * 1.9,
      y: (rand() - 0.5) * 0.42,
      speed: 0.06 + rand() * 0.07,
      scale: 0.03 + rand() * 0.055,
      stretch: 2.2 + rand() * 3.0,
    }));
  }, [count]);

  useFrame((state) => {
    if (!meshRef.current) return;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const vel = progressRef.current?.scrollVelocity || 0;

    for (let i = 0; i < count; i++) {
      const s = shards[i];
      const a = s.angle + t * s.speed * (1 + vel * 2.5);
      dummy.position.set(
        Math.cos(a) * s.radius,
        s.y + Math.sin(t * 0.6 + i) * 0.08,
        Math.sin(a) * s.radius * 0.86
      );
      dummy.rotation.set(0, -a, 0.1);
      dummy.scale.set(s.scale, s.scale * 0.3, s.scale * (s.stretch + vel * 3.5));
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group rotation={[0.24, 0.1, -0.2]}>
      <instancedMesh ref={meshRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color={palette.rim} transparent opacity={0.28} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Restrained Shockwave Burst (Core Click / Spacebar)                         */
/* -------------------------------------------------------------------------- */
function ShockwaveBurst({ pulseToken, pulseStateRef, palette }) {
  const ringRef = useRef();
  const sparksRef = useRef();
  const count = 64;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const dirs = useMemo(() => {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const elev = Math.sin(i * 2.13) * 0.45;
      arr.push(
        new THREE.Vector3(Math.cos(a), elev, Math.sin(a))
          .normalize()
          .multiplyScalar(2.4 + (i % 5) * 0.45)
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
    const duration = 1.9;

    if (elapsed >= 0 && elapsed < duration) {
      const p = elapsed / duration;
      const easeOut = 1 - Math.pow(1 - p, 3);
      pulseStateRef.current.radius = easeOut * 16.0;
      pulseStateRef.current.alpha = Math.max(0, 1 - p);
      pulseStateRef.current.coreGlow = Math.max(0, 1 - p * 1.8);

      if (ringRef.current) {
        ringRef.current.visible = true;
        ringRef.current.scale.setScalar(0.85 + easeOut * 5.6);
        ringRef.current.material.opacity = (1 - p) * 0.55;
      }
      if (sparksRef.current) {
        sparksRef.current.visible = true;
        for (let i = 0; i < count; i++) {
          const v = dirs[i];
          dummy.position.set(v.x * easeOut * 1.9, v.y * easeOut * 1.6 - 0.15, v.z * easeOut * 1.9);
          dummy.scale.setScalar(Math.max(0.001, (1 - p) * 0.065));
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
      <mesh ref={ringRef} visible={false} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.0, 0.02, 10, 96]} />
        <meshBasicMaterial color={palette.primary} transparent opacity={0} depthWrite={false} />
      </mesh>
      <instancedMesh ref={sparksRef} visible={false} args={[undefined, undefined, count]}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial color={palette.rim} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Sculptural Cluster Beacons + Live Query Illumination                       */
/* -------------------------------------------------------------------------- */
function NeuralNetwork({
  progressRef,
  onSelectNode,
  activeNodeId,
  activeQueryNodes,
  palette,
  reducedMotion,
  isMobile,
}) {
  const pulseMeshRef = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const pulseCountPerLink = 2;

  const links = useMemo(() => {
    return CORE_NODES.map((node) => {
      const start = new THREE.Vector3(0, 0, 0);
      const end = new THREE.Vector3(...node.position);
      const mid = start.clone().lerp(end, 0.5);
      mid.y += node.position[1] >= 0 ? 0.6 : -0.55;
      mid.z += 0.5;
      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      const tubeGeo = new THREE.TubeGeometry(curve, 40, 0.0085, 6, false);
      const labelTex = createLabelTexture(node.label, node.color, node.category);
      return { node, curve, tubeGeo, labelTex };
    });
  }, []);

  useEffect(() => {
    return () => {
      links.forEach((l) => {
        l.tubeGeo.dispose();
        l.labelTex.dispose();
      });
    };
  }, [links]);

  useFrame((state) => {
    if (!pulseMeshRef.current) return;
    const t = reducedMotion ? 0.35 : state.clock.elapsedTime;
    const boost = 1 + (progressRef.current?.scroll || 0) * 0.7;

    let idx = 0;
    links.forEach((link, linkIdx) => {
      const lit = activeQueryNodes.includes(link.node.id);
      const speedMult = lit ? 2.4 : 1.0;
      for (let p = 0; p < pulseCountPerLink; p++) {
        const u = (t * 0.28 * boost * speedMult + linkIdx * 0.21 + p * 0.5) % 1;
        const pos = link.curve.getPointAt(u);
        dummy.position.copy(pos);
        const s = (lit ? 0.052 : 0.03) + Math.sin(u * Math.PI) * (lit ? 0.042 : 0.02);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        pulseMeshRef.current.setMatrixAt(idx++, dummy.matrix);
      }
    });
    pulseMeshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      {links.map(({ node, tubeGeo, labelTex }) => {
        const isQueryLit = activeQueryNodes.includes(node.id);
        const isSelected = activeNodeId === node.id || isQueryLit;
        return (
          <group key={node.id}>
            <mesh geometry={tubeGeo}>
              <meshBasicMaterial
                color={isQueryLit ? palette.rim : node.color}
                transparent
                opacity={isQueryLit ? 0.8 : isSelected ? 0.55 : 0.16}
                depthWrite={false}
              />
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
              {/* Anodized dark obsidian beacon crystal */}
              <mesh scale={isSelected ? 1.28 : 1.0}>
                <octahedronGeometry args={[0.21, 0]} />
                <meshStandardMaterial
                  color="#0a0f1c"
                  emissive={node.color}
                  emissiveIntensity={isQueryLit ? 1.25 : isSelected ? 0.72 : 0.34}
                  metalness={0.86}
                  roughness={0.22}
                />
              </mesh>
              {/* Twin precision collar rings */}
              <mesh rotation={[Math.PI / 2, 0, 0]} scale={isSelected ? 1.38 : 1.0}>
                <torusGeometry args={[0.31, 0.01, 8, 36]} />
                <meshBasicMaterial
                  color={node.color}
                  transparent
                  opacity={isQueryLit ? 0.88 : isSelected ? 0.6 : 0.28}
                />
              </mesh>
              <mesh rotation={[Math.PI * 0.3, 0.5, 0]} scale={isSelected ? 1.2 : 0.85}>
                <torusGeometry args={[0.36, 0.005, 8, 32]} />
                <meshBasicMaterial color={palette.rim} transparent opacity={isSelected ? 0.45 : 0.14} />
              </mesh>
              {!isMobile && (
                <sprite position={[0, 0.54, 0]} scale={[1.28, 0.32, 1]}>
                  <spriteMaterial
                    map={labelTex}
                    transparent
                    opacity={isSelected ? 0.96 : 0.52}
                    depthWrite={false}
                  />
                </sprite>
              )}
            </group>
          </group>
        );
      })}

      {/* Pinpoint glowing data comets — only these exceed bloom threshold */}
      <instancedMesh
        ref={pulseMeshRef}
        args={[undefined, undefined, links.length * pulseCountPerLink]}
      >
        <sphereGeometry args={[1, 10, 10]} />
        <meshBasicMaterial color={palette.rim} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Dark Glass Floating Document Slabs (Section 1)                             */
/* -------------------------------------------------------------------------- */
function FloatingDocuments({ progressRef, isMobile, reducedMotion, queryActive }) {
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
    const count = isMobile ? 6 : 10;
    return Array.from({ length: count }, (_, i) => ({
      ...types[i % types.length],
      angle: (i / count) * Math.PI * 2,
      baseRadius: 3.9 + (i % 3) * 0.72,
      yOffset: ((i % 4) - 1.5) * 0.88,
      speed: 0.055 + (i % 3) * 0.02,
      tilt: ((i % 5) - 2) * 0.12,
    }));
  }, [isMobile]);

  const textures = useMemo(() => {
    const map = {};
    const colorMap = {
      PDF: "#38bdf8",
      DOCX: "#60a5fa",
      WEB: "#2dd4bf",
      CSV: "#818cf8",
      TXT: "#94a3b8",
      API: "#6366f1",
    };
    Object.entries(colorMap).forEach(([badge, color]) => {
      map[badge] = createDocumentTexture(color, badge);
    });
    return map;
  }, []);

  useEffect(() => () => Object.values(textures).forEach((tex) => tex.dispose()), [textures]);

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const scroll = progressRef.current?.scroll || 0;
    const pull = scroll < 0.3 ? 1.0 - (scroll / 0.3) * 0.3 : 0.7 + (scroll - 0.3) * 0.85;

    groupRef.current.children.forEach((child, i) => {
      const spec = docSpecs[i];
      if (!spec) return;
      const a = spec.angle + t * spec.speed + scroll * 1.1;
      const r = spec.baseRadius * (queryActive && i < 3 ? 0.74 : pull);
      child.position.set(
        Math.cos(a) * r,
        spec.yOffset + Math.sin(t * 0.65 + i) * 0.18,
        Math.sin(a) * r * 0.76
      );
      child.rotation.y = -a + Math.PI / 2;
      child.rotation.z = spec.tilt + Math.sin(t * 0.38 + i) * 0.04;
    });
  });

  return (
    <group ref={groupRef}>
      {docSpecs.map((spec, idx) => (
        <mesh key={idx}>
          <boxGeometry args={[0.56, 0.76, 0.022]} />
          <meshStandardMaterial
            map={textures[spec.badge]}
            emissive={spec.color}
            emissiveIntensity={queryActive && idx < 3 ? 0.42 : 0.14}
            metalness={0.45}
            roughness={0.35}
            transparent
            opacity={0.82}
          />
        </mesh>
      ))}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Intelligence Processing Dual-Helix Vector Lattice (Section 2)              */
/* -------------------------------------------------------------------------- */
function VectorHelix({ progressRef, palette, isMobile, reducedMotion }) {
  const meshRef = useRef();
  const count = isMobile ? 28 : 56;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorA = useMemo(() => new THREE.Color(), []);
  const colorB = useMemo(() => new THREE.Color(), []);
  const tempColor = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    if (!meshRef.current) return;
    colorA.set(palette.primary);
    colorB.set(palette.accent);
    for (let i = 0; i < count; i++) {
      tempColor.lerpColors(colorA, colorB, i / count);
      meshRef.current.setColorAt(i, tempColor);
    }
    if (meshRef.current.instanceColor) meshRef.current.instanceColor.needsUpdate = true;
  }, [count, palette, colorA, colorB, tempColor]);

  useFrame((state) => {
    if (!meshRef.current) return;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const scroll = progressRef.current?.scroll || 0;
    const emphasis = Math.max(0, 1 - Math.abs(scroll - 0.3) / 0.24);

    for (let i = 0; i < count; i++) {
      const strand = i % 2;
      const ratio = i / count;
      const angle = ratio * Math.PI * 6 + strand * Math.PI + t * 0.42 + scroll * 3.0;
      const radius = 2.95 - emphasis * 0.56;
      const y = (ratio - 0.5) * (2.8 + emphasis * 0.85);
      dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      dummy.rotation.set(0, -angle, 0);
      const len = 0.08 + emphasis * 0.24 + 0.05 * Math.sin(t * 2.1 + i * 0.45);
      dummy.scale.set(len, 0.036, 0.036);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial transparent opacity={0.34} depthWrite={false} />
    </instancedMesh>
  );
}

/* -------------------------------------------------------------------------- */
/* Retrieval Query Laser Arc (Section 3 + Live Simulator Trigger)             */
/* -------------------------------------------------------------------------- */
function RetrievalQueryBeam({ progressRef, palette, reducedMotion, queryActive }) {
  const cometRef = useRef();
  const beamRef = useRef();
  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-4.2, -1.5, 3.6),
        new THREE.Vector3(-1.8, 1.85, 1.7),
        new THREE.Vector3(3.15, 1.55, -0.45),
        new THREE.Vector3(0.0, 0.0, 0.0),
      ]),
    []
  );
  const tubeGeo = useMemo(() => new THREE.TubeGeometry(curve, 64, 0.015, 8, false), [curve]);

  useEffect(() => () => tubeGeo.dispose(), [tubeGeo]);

  useFrame((state) => {
    const scroll = progressRef.current?.scroll || 0;
    const base = Math.max(0, 1 - Math.abs(scroll - 0.46) / 0.19);
    const active = queryActive ? 1.0 : base;
    if (beamRef.current) {
      beamRef.current.material.opacity = active * (queryActive ? 0.65 : 0.38);
      beamRef.current.visible = active > 0.02;
    }
    if (cometRef.current) {
      cometRef.current.visible = active > 0.02;
      const speed = queryActive ? 1.15 : 0.55;
      const u = reducedMotion ? 0.5 : (state.clock.elapsedTime * speed) % 1;
      cometRef.current.position.copy(curve.getPointAt(u));
      cometRef.current.scale.setScalar((queryActive ? 0.1 : 0.075) + Math.sin(u * Math.PI) * 0.045);
    }
  });

  return (
    <group>
      <mesh ref={beamRef} geometry={tubeGeo} visible={false}>
        <meshBasicMaterial color={palette.primary} transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh ref={cometRef} visible={false}>
        <sphereGeometry args={[1, 14, 14]} />
        <meshBasicMaterial color={palette.rim} toneMapped={false} />
      </mesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Clickable MCP Ecosystem Outer Orbital Ring (Section 4)                     */
/* -------------------------------------------------------------------------- */
function McpOrbitRing({ progressRef, palette, reducedMotion, isMobile, onSelectNode, activeNodeId }) {
  const ringRef = useRef();
  const packetRef = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const radius = 5.4;

  const satellites = useMemo(() => {
    return MCP_ORBIT_NODES.map((node, i) => {
      const angle = (i / MCP_ORBIT_NODES.length) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, -0.5, z),
        new THREE.Vector3(x * 0.55, 0.35, z * 0.55),
        new THREE.Vector3(0, 0, 0),
      ]);
      const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(28));
      const mat = new THREE.LineBasicMaterial({ color: node.color, transparent: true, opacity: 0.18 });
      const lineObj = new THREE.Line(geo, mat);
      const labelTex = createLabelTexture(node.label, node.color);
      return { node, position: [x, -0.5, z], curve, geo, mat, lineObj, labelTex };
    });
  }, []);

  useEffect(() => {
    return () => {
      satellites.forEach((s) => {
        s.geo.dispose();
        s.mat.dispose();
        s.labelTex.dispose();
      });
    };
  }, [satellites]);

  useFrame((state, delta) => {
    const dt = reducedMotion ? 0 : Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const scroll = progressRef.current?.scroll || 0;
    const focus = Math.max(0, Math.min(1, (scroll - 0.44) / 0.2));

    if (ringRef.current) {
      ringRef.current.rotation.y += dt * 0.04;
      ringRef.current.position.y = THREE.MathUtils.lerp(
        ringRef.current.position.y,
        THREE.MathUtils.lerp(-1.65, 0.05, focus),
        0.06
      );
    }

    if (packetRef.current) {
      satellites.forEach((sat, idx) => {
        const u = reducedMotion ? 0.5 : (t * 0.3 + idx * 0.13) % 1;
        dummy.position.copy(sat.curve.getPointAt(u));
        dummy.scale.setScalar(0.032 + focus * 0.024);
        dummy.updateMatrix();
        packetRef.current.setMatrixAt(idx, dummy.matrix);
      });
      packetRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={ringRef} position={[0, -1.65, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.5, 0]}>
        <torusGeometry args={[radius, 0.012, 8, 128]} />
        <meshBasicMaterial color={palette.secondary} transparent opacity={0.2} />
      </mesh>
      {satellites.map(({ node, position, lineObj, labelTex }) => {
        const selected = activeNodeId === node.id;
        return (
          <group key={node.id}>
            <primitive object={lineObj} />
            <mesh position={[position[0], position[1] - 0.45, position[2]]}>
              <cylinderGeometry args={[0.014, 0.014, 0.9, 8]} />
              <meshBasicMaterial color={node.color} transparent opacity={0.26} />
            </mesh>
            <group
              position={position}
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
              <mesh scale={selected ? 1.45 : 1.0}>
                <octahedronGeometry args={[0.14, 0]} />
                <meshStandardMaterial
                  color="#0a0f1c"
                  emissive={node.color}
                  emissiveIntensity={selected ? 1.1 : 0.45}
                  metalness={0.85}
                  roughness={0.25}
                />
              </mesh>
              {!isMobile && (
                <sprite position={[0, 0.42, 0]} scale={[1.02, 0.255, 1]}>
                  <spriteMaterial
                    map={labelTex}
                    transparent
                    opacity={selected ? 0.98 : 0.62}
                    depthWrite={false}
                  />
                </sprite>
              )}
            </group>
          </group>
        );
      })}
      <instancedMesh ref={packetRef} args={[undefined, undefined, satellites.length]}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial color={palette.rim} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Quiet Dual-Layer Parallax Starfield & Bokeh Dust (No Additive Washout)     */
/* -------------------------------------------------------------------------- */
function Starfield({ isMobile, palette, reducedMotion }) {
  const farRef = useRef();
  const nearRef = useRef();
  const farCount = isMobile ? 380 : 900;
  const nearCount = isMobile ? 80 : 180;
  const glowTex = useMemo(() => createGlowTexture(), []);

  const farData = useMemo(
    () => createStarfieldData(farCount, ["#64748b", "#94a3b8", palette.primary, "#cbd5e1"]),
    [farCount, palette.primary]
  );
  const nearData = useMemo(
    () => createStarfieldData(nearCount, [palette.primary, palette.accent, "#94a3b8"]),
    [nearCount, palette.primary, palette.accent]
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
    if (farRef.current) farRef.current.rotation.y += dt * 0.008;
    if (nearRef.current) {
      nearRef.current.rotation.y -= dt * 0.014;
      nearRef.current.rotation.x += dt * 0.004;
    }
  });

  return (
    <group>
      <points ref={farRef} geometry={farGeo}>
        <pointsMaterial
          size={isMobile ? 0.045 : 0.052}
          vertexColors
          transparent
          opacity={0.38}
          depthWrite={false}
        />
      </points>
      <points ref={nearRef} geometry={nearGeo}>
        <pointsMaterial
          size={isMobile ? 0.1 : 0.12}
          map={glowTex}
          vertexColors
          transparent
          opacity={0.18}
          depthWrite={false}
        />
      </points>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Scroll + Mouse + Drag-Orbit + View-Mode Camera Rig                         */
/* -------------------------------------------------------------------------- */
function CameraRig({ progressRef, cameraMode }) {
  const { camera } = useThree();
  const desiredPos = useMemo(() => new THREE.Vector3(0, 0.3, 9.4), []);
  const desiredTarget = useMemo(() => new THREE.Vector3(0, 0.32, 0), []);
  const currentTarget = useMemo(() => new THREE.Vector3(0, 0.32, 0), []);
  const upAxis = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  useFrame(() => {
    const scroll = progressRef.current?.scroll || 0;
    const mx = progressRef.current?.mouseX || 0;
    const my = progressRef.current?.mouseY || 0;
    const yaw = progressRef.current?.dragYaw || 0;
    const pitch = progressRef.current?.dragPitch || 0;

    if (cameraMode === "core") {
      desiredPos.set(0.2, 0.15, 4.9);
      desiredTarget.set(0.0, -0.35, 0.0);
    } else if (cameraMode === "overview") {
      desiredPos.set(0.0, 6.2, 10.6);
      desiredTarget.set(0.0, -0.6, 0.0);
    } else {
      sampleCameraKeyframe(scroll, desiredPos, desiredTarget);
    }

    const offset = desiredPos.clone().sub(desiredTarget);
    offset.applyAxisAngle(upAxis, yaw);
    desiredPos.copy(desiredTarget).add(offset);
    desiredPos.x += mx * 0.58;
    desiredPos.y += -my * 0.32 + pitch * 1.25;

    if (!progressRef.current?.isDragging && progressRef.current) {
      progressRef.current.dragYaw = (progressRef.current.dragYaw || 0) * 0.94;
      progressRef.current.dragPitch = (progressRef.current.dragPitch || 0) * 0.94;
    }

    // Smooth velocity decay for scroll-reactive dust ribbon / rings
    if (progressRef.current) {
      progressRef.current.scrollVelocity = (progressRef.current.scrollVelocity || 0) * 0.9;
    }

    camera.position.lerp(desiredPos, 0.05);
    currentTarget.lerp(desiredTarget, 0.055);
    camera.lookAt(currentTarget);
  });

  return null;
}

/* -------------------------------------------------------------------------- */
/* Public Lazy-Loaded 3D Scene Component                                      */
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
      -1.35,
      1.35
    );
    progressRef.current.dragPitch = THREE.MathUtils.clamp(
      (progressRef.current.dragPitch || 0) + dy * 0.004,
      -0.8,
      0.8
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
        camera={{ position: [0, 0.3, 9.4], fov: isMobile ? 52 : 42, near: 0.1, far: 70 }}
        gl={{
          antialias: !isMobile,
          powerPreference: "high-performance",
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.84,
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
        <fog attach="fog" args={[palette.fog, 12, 32]} />

        {/* Balanced moody cinema lighting — deep shadows, controlled rim highlights */}
        <ambientLight intensity={0.14} color="#64748b" />
        <hemisphereLight args={[palette.rim, "#05070e", 0.25]} />
        <pointLight position={[7, 5, 6]} intensity={9} distance={24} decay={2} color={palette.primary} />
        <pointLight position={[-7, -2.5, 5]} intensity={7} distance={22} decay={2} color={palette.accent} />
        <directionalLight position={[0, 9, -7]} intensity={0.42} color={palette.secondary} />

        <AtmosphericDome palette={palette} reducedMotion={reducedMotion} />
        <CameraRig progressRef={progressRef} cameraMode={cameraMode} />
        <Starfield isMobile={isMobile} palette={palette} reducedMotion={reducedMotion} />
        <HorizonGrid palette={palette} pulseStateRef={pulseStateRef} reducedMotion={reducedMotion} />
        <KeplerDustRibbon progressRef={progressRef} palette={palette} isMobile={isMobile} reducedMotion={reducedMotion} />
        <AICore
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
          isMobile={isMobile}
        />
        <FloatingDocuments
          progressRef={progressRef}
          isMobile={isMobile}
          reducedMotion={reducedMotion}
          queryActive={queryActive}
        />
        <VectorHelix progressRef={progressRef} palette={palette} isMobile={isMobile} reducedMotion={reducedMotion} />
        <RetrievalQueryBeam
          progressRef={progressRef}
          palette={palette}
          reducedMotion={reducedMotion}
          queryActive={queryActive}
        />
        <McpOrbitRing
          progressRef={progressRef}
          palette={palette}
          reducedMotion={reducedMotion}
          isMobile={isMobile}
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
