import { Color, Material, ShaderChunk, Vector3, type WebGLProgramParametersWithUniforms } from 'three';

/**
 * Direction-aware fog: distant geometry fades towards a colour that brightens
 * towards the sun, exactly matching the sky shader's horizon band. This hides
 * the end of the world seamlessly in every direction.
 */
export const fogUniforms = {
  uFogSunDir: { value: new Vector3(0, 0.1, -1).normalize() },
  uFogSunColor: { value: new Color('#ffb070') },
  uFogSunAmt: { value: 1 },
  uFogHeight: { value: 0 },
  /** linear sky colours for reflections (glass, water) */
  uSkyZenith: { value: new Color('#2a64c4') },
  uSkyMid: { value: new Color('#9cc0e8') },
  uSunCol: { value: new Color('#ffffff') },
};

let installed = false;

export function installFogChunks(): void {
  if (installed) return;
  installed = true;
  ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorldDir;
#endif`;
  ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorldDir = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
#endif`;
  ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorldDir;
  uniform vec3 uFogSunDir;
  uniform vec3 uFogSunColor;
  uniform float uFogSunAmt;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  vec3 skyFogColor(vec3 dir) {
    float sd = max(dot(normalize(dir), uFogSunDir), 0.0);
    return mix(fogColor, uFogSunColor, pow(sd, 5.0) * uFogSunAmt);
  }
#endif`;
  ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    fogFactor = fogFactor * (2.0 - fogFactor);
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, skyFogColor(vFogWorldDir), fogFactor );
#endif`;
}

type ShaderHook = (shader: WebGLProgramParametersWithUniforms) => void;

/**
 * Add the shared fog uniforms (and optionally extra shader edits) to a built-in material.
 * `key` must be unique per distinct `extra` hook so programs are cached correctly.
 */
export function patchMaterial<T extends Material>(mat: T, extra?: ShaderHook, key = 'fog'): T {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fogUniforms);
    if (extra) extra(shader);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}
