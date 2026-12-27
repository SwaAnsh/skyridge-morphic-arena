import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.28 },
    uContrast: { value: 1.07 },
    uSaturation: { value: 1.09 },
    uWarmth: { value: 0.035 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uWarmth;
    varying vec2 vUv;

    void main() {
      vec4 col = texture2D(tDiffuse, vUv);
      vec3 c = col.rgb;

      // Subtle sunlit golden warmth in highlights, crisp Mediterranean teal in shadows
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(-0.015, 0.005, 0.025) * (1.0 - smoothstep(0.0, 0.45, luma));
      vec3 hiTint = vec3(uWarmth, uWarmth * 0.48, -uWarmth * 0.35) * smoothstep(0.35, 1.0, luma);
      c += shadowTint + hiTint;

      // Saturation & crisp cinematic S-curve contrast
      vec3 gray = vec3(dot(c, vec3(0.299, 0.587, 0.114)));
      c = mix(gray, c, uSaturation);
      c = (c - 0.5) * uContrast + 0.5;

      // Subtle optical lens vignette
      vec2 p = vUv - 0.5;
      float vig = 1.0 - dot(p, p) * uVignette * 2.2;
      c *= clamp(vig, 0.58, 1.0);

      gl_FragColor = vec4(max(c, 0.0), col.a);
    }
  `,
};

export interface PostFxPipeline {
  render: () => void;
  resize: (width: number, height: number) => void;
  setEnabled: (on: boolean) => void;
}

export function createPostFxPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  isMobile: boolean
): PostFxPipeline {
  const width = window.innerWidth;
  const height = window.innerHeight;
  let enabled = !isMobile;

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
  composer.setSize(width, height);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Subtle sunlit bloom on Radianite cells, Spike pulse, tracers & golden sky highlights
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.26, // strength
    0.55, // radius
    0.86  // threshold
  );
  composer.addPass(bloomPass);

  const gradePass = new ShaderPass(CinematicGradeShader);
  composer.addPass(gradePass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  return {
    render: () => {
      if (enabled) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    },
    resize: (w: number, h: number) => {
      composer.setSize(w, h);
      bloomPass.resolution.set(w, h);
    },
    setEnabled: (on: boolean) => {
      enabled = on;
    },
  };
}
