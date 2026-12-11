import {
  BackSide,
  CircleGeometry,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  UniformsLib,
  UniformsUtils,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { ATMOSPHERES, rainy, type AtmosphereId, type AtmospherePreset } from './Atmosphere';
import { fogUniforms } from './fog';
import { SEA_Y } from './Track';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uSunFogLin;
uniform vec3 uFogColS;
uniform vec3 uSunFogS;
uniform float uSunFogAmt;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSunDisc;
uniform float uSunGlow;
uniform vec3 uCloud;
uniform vec3 uCloudLit;
uniform float uCloudAmt;
uniform float uStars;
uniform vec3 uSkylineS;
uniform float uSkylineLights;
uniform float uTime;
uniform sampler2D uNoise;
varying vec3 vDir;

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash1(float n) { return fract(sin(n * 91.345) * 47453.5453); }

vec3 toOut(vec3 c) {
  #ifdef TONE_MAPPING
    c = toneMapping(c);
  #endif
  return linearToOutputTexel(vec4(c, 1.0)).rgb;
}

void main() {
  vec3 d = normalize(vDir);
  float e = d.y;
  float sd = max(dot(d, uSunDir), 0.0);

  // --- upper sky, computed in linear HDR then tone mapped
  vec3 upper = mix(uMid, uZenith, smoothstep(0.06, 0.62, e));
  upper = mix(upper, uSunFogLin, pow(sd, 3.0) * 0.45 * (1.0 - smoothstep(0.0, 0.45, e)));
  if (uStars > 0.0 && e > 0.04) {
    vec3 sp = d * 160.0;
    vec3 cell = floor(sp);
    float h = hash2(cell.xy + cell.z * 17.13);
    vec3 f = fract(sp) - 0.5;
    float star = step(0.985, h) * smoothstep(0.22, 0.0, length(f.xy + f.z * 0.3));
    float tw = 0.65 + 0.35 * sin(uTime * 2.3 + h * 80.0);
    upper += vec3(0.9, 0.95, 1.0) * star * tw * uStars * smoothstep(0.04, 0.35, e) * 1.6;
  }
  float cloudDens = 0.0;
  if (e > 0.0) {
    vec2 uv = d.xz / (e + 0.1) * 0.085;
    float n = texture2D(uNoise, uv + vec2(uTime * 0.0015, 0.0)).r;
    float n2 = texture2D(uNoise, uv * 2.7 - vec2(uTime * 0.002, uTime * 0.001)).r;
    cloudDens = smoothstep(0.48, 0.78, n * 0.75 + n2 * 0.35) * uCloudAmt;
    cloudDens *= smoothstep(0.0, 0.1, e) * (1.0 - smoothstep(0.55, 0.9, e) * 0.6);
    float lit = pow(sd, 2.5) * 0.85 + (1.0 - n2) * 0.25;
    vec3 cc = mix(uCloud, uCloudLit, clamp(lit, 0.0, 1.0));
    upper = mix(upper, cc, cloudDens * 0.9);
  }
  vec3 upperOut = toOut(upper);

  // --- horizon band in output space: identical formula to the object fog
  vec3 hz = mix(uFogColS, uSunFogS, pow(sd, 5.0) * uSunFogAmt);
  vec3 col = mix(hz, upperOut, smoothstep(0.0, 0.3, e));

  // --- sun glow & disc (partly hidden by clouds)
  float occl = 1.0 - cloudDens * 0.8;
  vec3 glow = uSunColor * (pow(sd, 60.0) * 0.35 + pow(sd, 8.0) * 0.14) * uSunGlow;
  col += toOut(glow) * 0.6 * occl;
  float disc = smoothstep(0.99955, 0.99972, sd) * uSunGlow * occl;
  col = mix(col, toOut(uSunDisc * 2.2), disc);

  // --- distant hills and city skyline on the right-hand (land) side
  float az = atan(d.x, -d.z);
  float mHills = smoothstep(0.05, 0.35, az) * (1.0 - smoothstep(2.95, 3.14, az));
  float hillH = (0.012 + 0.045 * texture2D(uNoise, vec2(az * 0.11, 0.37)).r) * mHills;
  if (e < hillH && e > -0.004) {
    col = mix(hz, uSkylineS, 0.25);
  }
  float mCity = smoothstep(0.4, 0.6, az) * (1.0 - smoothstep(2.6, 2.9, az));
  float cellId = floor(az * 75.0);
  float hb = hash1(cellId);
  float bh = (0.004 + pow(hb, 3.0) * 0.05 + step(0.93, hb) * 0.03) * mCity;
  if (e < bh && e > -0.004) {
    vec3 sil = mix(hz, uSkylineS, 0.5);
    vec2 g = vec2(az * 75.0 * 6.0, e * 520.0);
    vec2 wf = fract(g);
    float lit = step(0.72, hash2(floor(g))) * step(0.25, wf.x) * step(0.3, wf.y);
    sil += vec3(1.0, 0.78, 0.5) * lit * uSkylineLights * 0.35;
    if (hb > 0.93 && e > bh - 0.0015) sil += vec3(1.0, 0.15, 0.1) * (0.5 + 0.5 * sin(uTime * 3.0 + cellId));
    col = sil;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const WATER_VERT = /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const WATER_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uDeep;
uniform vec3 uFogLin;
uniform vec3 uSunFogLin;
uniform float uSunFogAmtW;
uniform float uTime;
uniform float uSunGlow;
uniform sampler2D uNoise;
varying vec3 vWorld;
#include <fog_pars_fragment>

void main() {
  vec2 p = vWorld.xz;
  float t = uTime;
  vec2 g = vec2(0.0);
  g += 0.10 * vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.21 + t * 1.3);
  g += 0.08 * vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 0.33 + t * 1.7);
  g += 0.05 * vec2(0.96, -0.28) * cos(dot(p, vec2(0.96, -0.28)) * 0.57 + t * 2.3);
  g += 0.035 * vec2(-0.2, -0.98) * cos(dot(p, vec2(-0.2, -0.98)) * 0.91 + t * 2.9);
  float n1 = texture2D(uNoise, p * 0.021 + vec2(t * 0.012, t * 0.007)).r;
  float n2 = texture2D(uNoise, p * 0.047 - vec2(t * 0.009, t * 0.016)).r;
  g += (vec2(n1, n2) - 0.5) * 0.35;
  vec3 V = normalize(cameraPosition - vWorld);
  float dist = length(cameraPosition - vWorld);
  // fine wind ripples close to the camera
  float nearW = 1.0 - smoothstep(20.0, 160.0, dist);
  float r1 = texture2D(uNoise, p * 0.19 + vec2(t * 0.05, -t * 0.03)).r;
  float r2 = texture2D(uNoise, p * 0.43 - vec2(t * 0.04, t * 0.06)).r;
  g += (vec2(r1, r2) - 0.5) * 0.12 * nearW;
  g *= mix(1.0, 0.18, smoothstep(60.0, 600.0, dist));
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  float ndv = max(dot(n, V), 0.0);
  float fres = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, n);
  R.y = abs(R.y);
  float sd = max(dot(R, uSunDir), 0.0);
  vec3 hz = mix(uFogLin, uSunFogLin, pow(sd, 5.0) * uSunFogAmtW);
  vec3 sky = mix(hz, mix(uMid, uZenith, smoothstep(0.1, 0.6, R.y)), smoothstep(0.0, 0.3, R.y));
  // light scattered through the wave crests facing the sun (teal glow)
  float crest = clamp(dot(g, normalize(uSunDir.xz + 1e-4)) * 2.5 + 0.3, 0.0, 1.0);
  vec3 deep = uDeep * (1.0 + crest * 0.6) + vec3(0.0, 0.035, 0.03) * crest * uSunGlow;
  vec3 col = mix(deep, sky * 0.9, clamp(fres * 1.05, 0.0, 1.0));
  // distant water is rougher (wider, softer highlight) so the sun path does not alias
  float far = smoothstep(80.0, 900.0, dist);
  float spec = pow(sd, mix(420.0, 90.0, far)) * mix(5.0, 2.2, far) + pow(sd, 40.0) * 0.4;
  col += uSunColor * spec * uSunGlow * (0.6 + n1);
  // glitter: tiny sparkles in the sun's path
  float glit = step(0.93, texture2D(uNoise, p * 0.9 + vec2(t * 0.21, t * 0.17)).r) * step(0.9, r1 + 0.4);
  col += uSunColor * glit * pow(sd, 18.0) * 3.0 * uSunGlow * (1.0 - far);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** Sky dome, ocean, sun + hemisphere light, fog and the reflection environment. */
export class Environment {
  readonly sky: Mesh;
  readonly water: Mesh;
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;
  readonly fog: Fog;
  preset: AtmospherePreset = ATMOSPHERES.sunset;
  envMap: Texture | null = null;

  private skyMat: ShaderMaterial;
  private waterMat: ShaderMaterial;
  private pmrem: PMREMGenerator;
  private tmp = new Vector3();

  constructor(
    private scene: Scene,
    private renderer: WebGLRenderer,
    noise: Texture,
  ) {
    this.skyMat = new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new Color() },
        uMid: { value: new Color() },
        uSunFogLin: { value: new Color() },
        uFogColS: { value: new Color() },
        uSunFogS: { value: new Color() },
        uSunFogAmt: { value: 1 },
        uSunDir: { value: new Vector3() },
        uSunColor: { value: new Color() },
        uSunDisc: { value: new Color() },
        uSunGlow: { value: 1 },
        uCloud: { value: new Color() },
        uCloudLit: { value: new Color() },
        uCloudAmt: { value: 1 },
        uStars: { value: 0 },
        uSkylineS: { value: new Color() },
        uSkylineLights: { value: 1 },
        uTime: { value: 0 },
        uNoise: { value: noise },
      },
    });
    this.sky = new Mesh(new SphereGeometry(1400, 32, 16), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    this.waterMat = new ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      fog: true,
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        {
          uZenith: { value: new Color() },
          uMid: { value: new Color() },
          uSunDir: { value: new Vector3() },
          uSunColor: { value: new Color() },
          uDeep: { value: new Color() },
          uFogLin: { value: new Color() },
          uSunFogLin: { value: new Color() },
          uSunFogAmtW: { value: 1 },
          uTime: { value: 0 },
          uSunGlow: { value: 1 },
          uNoise: { value: noise },
        },
      ]),
    });
    // share (not clone) the global fog uniforms
    Object.assign(this.waterMat.uniforms, fogUniforms);
    const wg = new PlaneGeometry(5200, 5200, 1, 1);
    wg.rotateX(-Math.PI / 2);
    this.water = new Mesh(wg, this.waterMat);
    this.water.position.y = SEA_Y;
    this.water.frustumCulled = false;
    this.water.renderOrder = -5;
    scene.add(this.water);

    this.sun = new DirectionalLight(0xffffff, 2);
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -22;
    sc.right = 22;
    sc.top = 22;
    sc.bottom = -22;
    sc.near = 1;
    sc.far = 220;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.hemi);

    this.fog = new Fog(0xffffff, 100, 700);
    scene.fog = this.fog;

    this.pmrem = new PMREMGenerator(renderer);
  }

  /** raining: overcast sky, wet road */
  rain = false;

  setPreset(id: AtmosphereId, drawDistance: number, rain = false): void {
    this.rain = rain;
    const base = ATMOSPHERES[id] ?? ATMOSPHERES.sunset;
    const p = (this.preset = rain ? rainy(base) : base);
    const u = this.skyMat.uniforms;
    u.uZenith.value.copy(p.zenith);
    u.uMid.value.copy(p.mid);
    u.uSunFogLin.value.copy(p.sunFog);
    u.uFogColS.value.copy(p.fog).convertLinearToSRGB();
    u.uSunFogS.value.copy(p.sunFog).convertLinearToSRGB();
    u.uSunFogAmt.value = p.sunFogAmt;
    u.uSunDir.value.copy(p.sunDir);
    u.uSunColor.value.copy(p.sunColor);
    u.uSunDisc.value.copy(p.sunDisc);
    u.uSunGlow.value = p.sunGlow;
    u.uCloud.value.copy(p.cloud);
    u.uCloudLit.value.copy(p.cloudLit);
    u.uCloudAmt.value = p.cloudAmt;
    u.uStars.value = p.stars;
    u.uSkylineS.value.copy(p.skyline).convertLinearToSRGB();
    u.uSkylineLights.value = p.skylineLights;

    const w = this.waterMat.uniforms;
    w.uZenith.value.copy(p.zenith);
    w.uMid.value.copy(p.mid);
    w.uSunDir.value.copy(p.sunDir);
    w.uSunColor.value.copy(p.sunColor);
    w.uDeep.value.copy(p.waterDeep);
    w.uFogLin.value.copy(p.fog);
    w.uSunFogLin.value.copy(p.sunFog);
    w.uSunFogAmtW.value = p.sunFogAmt;
    w.uSunGlow.value = p.sunGlow;

    fogUniforms.uFogSunDir.value.copy(p.sunDir);
    // fog is blended in output (sRGB) space, like three's own fogColor uniform
    fogUniforms.uFogSunColor.value.copy(p.sunFog).convertLinearToSRGB();
    fogUniforms.uFogSunAmt.value = p.sunFogAmt;
    fogUniforms.uSkyZenith.value.copy(p.zenith);
    fogUniforms.uSkyMid.value.copy(p.mid);
    fogUniforms.uSunCol.value.copy(p.sunColor).multiplyScalar(p.sunGlow);
    this.fog.color.copy(p.fog);
    this.setDrawDistance(drawDistance);

    this.sun.color.copy(p.sunColor);
    this.sun.intensity = p.sunIntensity * (1 - 0.88 * this.shade);
    this.hemi.color.copy(p.hemiSky);
    this.hemi.groundColor.copy(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity * (1 - 0.72 * this.shade);
    this.renderer.toneMappingExposure = p.exposure;
    this.buildEnvMap();
  }

  setDrawDistance(far: number): void {
    const p = this.preset;
    const k = far / 720;
    this.fog.near = p.fogNear * k;
    this.fog.far = Math.min(p.fogFar * k, far);
  }

  private buildEnvMap(): void {
    const envScene = new Scene();
    const skyClone = new Mesh(this.sky.geometry, this.skyMat);
    skyClone.scale.setScalar(0.05);
    envScene.add(skyClone);
    // dark ground so car bodies reflect a road-like lower hemisphere
    const ground = new Mesh(new CircleGeometry(60, 24), new MeshBasicMaterial({ color: this.preset.hemiGround.clone().multiplyScalar(0.25) }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.2;
    envScene.add(ground);
    const rt = this.pmrem.fromScene(envScene, 0.02, 0.1, 200);
    if (this.envMap) this.envMap.dispose();
    this.envMap = rt.texture;
    this.scene.environment = this.envMap;
    ground.geometry.dispose();
    (ground.material as MeshBasicMaterial).dispose();
  }

  /** Keep sky/water centred on the camera and the shadow frustum on the focus object. */
  /** 0 = open air, 1 = deep inside a tunnel: sun and sky light fade out. */
  private shade = 0;
  setShade(k: number): void {
    if (Math.abs(k - this.shade) < 1e-3) return;
    this.shade = k;
    const p = this.preset;
    this.sun.intensity = p.sunIntensity * (1 - 0.88 * k);
    this.hemi.intensity = p.hemiIntensity * (1 - 0.72 * k);
  }

  update(time: number, cameraPos: Vector3, focus: Object3D | Vector3): void {
    this.skyMat.uniforms.uTime.value = time;
    this.waterMat.uniforms.uTime.value = time;
    this.sky.position.copy(cameraPos);
    this.water.position.x = cameraPos.x;
    this.water.position.z = cameraPos.z;
    const fp = focus instanceof Vector3 ? focus : focus.position;
    this.tmp.copy(this.preset.sunDir).multiplyScalar(90).add(fp);
    this.sun.position.copy(this.tmp);
    this.sun.target.position.copy(fp);
  }
}
