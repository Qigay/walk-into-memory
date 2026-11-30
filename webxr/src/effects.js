import * as THREE from "three";
import { dyno } from "@sparkjsdev/spark";

/**
 * Per-splat reveal, soft edge, wind and reach dissolve.
 * Ported from the visionOS shader in SplatProcessing.metal (itself adapted
 * from Spark's reveal styles). Object space here is y-up, the SPZ frame.
 * The sidecar's edge and wind math stays in the pipeline's y-down camera frame,
 * so those two effects flip Y and Z around the original center.
 */

const MEMORY_GLSL = `
float wimHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1) * 17.0;
  return fract(p.x * p.y * p.z);
}

float wimNoise(vec3 p) {
  vec3 cell = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x00 = mix(wimHash(cell), wimHash(cell + vec3(1.0, 0.0, 0.0)), f.x);
  float x10 = mix(wimHash(cell + vec3(0.0, 1.0, 0.0)), wimHash(cell + vec3(1.0, 1.0, 0.0)), f.x);
  float x01 = mix(wimHash(cell + vec3(0.0, 0.0, 1.0)), wimHash(cell + vec3(1.0, 0.0, 1.0)), f.x);
  float x11 = mix(wimHash(cell + vec3(0.0, 1.0, 1.0)), wimHash(cell + vec3(1.0, 1.0, 1.0)), f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}

float wimSaturate(float x) { return clamp(x, 0.0, 1.0); }

float wimSmoother(float x) {
  float s = wimSaturate(x);
  return s * s * s * (s * (s * 6.0 - 15.0) + 10.0);
}

vec4 wimQuat(vec3 axis, float angle) {
  vec3 n = normalize(axis);
  float h = angle * 0.5;
  return vec4(n * sin(h), cos(h));
}

vec4 wimQuatMul(vec4 a, vec4 b) {
  return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
}

mat3 wimRot(vec3 axis, float angle) {
  vec3 n = normalize(axis);
  float c = cos(angle);
  float s = sin(angle);
  float t = 1.0 - c;
  float x = n.x, y = n.y, z = n.z;
  return mat3(t*x*x+c, t*x*y+s*z, t*x*z-s*y,
              t*x*y-s*z, t*y*y+c, t*y*z+s*x,
              t*x*z+s*y, t*y*z-s*x, t*z*z+c);
}

float wimQuantile(float d, vec4 q0, vec4 q1, vec4 q2, vec4 q3, vec4 q4) {
  float q[17];
  q[0]=q0.x; q[1]=q0.y; q[2]=q0.z; q[3]=q0.w;
  q[4]=q1.x; q[5]=q1.y; q[6]=q1.z; q[7]=q1.w;
  q[8]=q2.x; q[9]=q2.y; q[10]=q2.z; q[11]=q2.w;
  q[12]=q3.x; q[13]=q3.y; q[14]=q3.z; q[15]=q3.w;
  q[16]=q4.x;
  if (d >= q[16]) return 1.0;
  if (d <= q[0]) return 0.0;
  for (int i = 0; i < 16; i++) {
    float a = q[i];
    float b = q[i + 1];
    if (d <= b) return (float(i) + wimSaturate((d - a) / max(1e-5, b - a))) / 16.0;
  }
  return 1.0;
}

void wimReveal(inout Gsplat g, vec3 p, vec4 reveal, vec4 revealB, vec4 revealC,
               vec4 origin, vec4 forward, vec4 up, vec4 q0, vec4 q1, vec4 q2, vec4 q3, vec4 q4) {
  float progress = reveal.x;
  float style = reveal.y;
  if (progress >= 1.0) return;
  if (progress <= 0.0) { g.rgba.a = 0.0; return; }
  vec3 originV = origin.xyz;
  vec3 dir = forward.xyz;
  vec3 upV = up.xyz;
  if (style < 1.5) {
    float d = dot(p - originV, dir);
    float pct = wimQuantile(d, q0, q1, q2, q3, q4);
    float regional = wimNoise(p * reveal.z);
    float grainS = wimHash(p * 73.19 + vec3(3.1, 7.2, 1.7));
    float window = 0.24;
    float arrival = clamp(pct * 0.68 + 0.055 * regional + 0.025 * grainS, 0.0, 1.0 - window);
    float ph = wimSaturate((progress - arrival) / window);
    if (ph <= 0.0) { g.rgba.a = 0.0; return; }
    if (ph >= 1.0) return;
    float e = wimSmoother(ph);
    float growth = mix(0.12, 1.0, e);
    float alpha = smoothstep(0.0, 0.55, ph);
    vec3 drift = vec3(wimHash(p * 47.31 + vec3(1.8, 8.3, 2.4)),
                      wimHash(p * 59.73 + vec3(6.4, 2.1, 9.5)), grainS) * 2.0 - 1.0;
    float rem = 1.0 - e;
    g.center = p + (0.35 * drift + 0.65 * dir - 0.25 * upV) * revealB.y * rem * rem;
    g.rgba.a *= alpha;
    g.scales *= growth;
    return;
  }
  float nearD = revealB.z;
  float farD = revealB.w;
  vec3 center = originV + dir * (0.5 * (nearD + farD)) + upV * (0.5 * (revealC.x + revealC.y));
  vec3 q = p - center;
  float height = dot(q, upV);
  vec3 radial = q - upV * height;
  float radius = max(0.001, revealC.z);
  float radialPhase = wimSaturate(length(radial) / radius);
  float heightPhase = wimSaturate((dot(p - originV, upV) - revealC.x) / max(0.001, revealC.y - revealC.x));
  float grain = wimHash(p * 73.19 + vec3(3.1, 7.2, 1.7));
  vec3 scatter = vec3(grain, wimHash(p * 47.31 + vec3(1.8, 8.3, 2.4)), wimHash(p * 59.73 + vec3(6.4, 2.1, 9.5))) * 2.0 - 1.0;
  float phase = 0.0;
  float growth = 0.0;
  float opacity = 0.0;
  float angle = 0.0;
  vec3 position = p;
  if (style < 2.5) {
    vec3 right = cross(upV, dir);
    if (dot(right, right) < 0.0001) right = cross(upV, abs(upV.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0));
    right = normalize(right);
    vec3 tangent = normalize(cross(right, upV));
    float angular = atan(dot(radial, right), dot(radial, tangent)) / (2.0 * 3.14159265) + 0.5;
    opacity = smoothstep(angular * 0.20, angular * 0.20 + 0.03, progress);
    phase = wimSaturate((progress - 0.18 - radialPhase * 0.58) / 0.24);
    growth = smoothstep(0.0, 1.0, phase);
    float border = abs((progress - 0.18) / 0.58 - radialPhase);
    vec3 boundedQ = q * min(1.0, radius / max(length(q), 0.001));
    position -= boundedQ * (0.20 * exp(-20.0 * border) * (1.0 - growth));
    position += scatter * revealB.y * 2.0 * (1.0 - growth);
  } else {
    float arrival;
    if (style < 3.5) arrival = heightPhase * 0.70 + grain * 0.03;
    else if (style < 4.5) arrival = radialPhase * 0.68 + grain * 0.04;
    else {
      float depthPhase = wimSaturate((dot(p - originV, dir) - nearD) / max(0.001, farD - nearD));
      float regional = wimNoise(p * reveal.z);
      arrival = depthPhase * (1.0 - reveal.w - 0.06) + 0.04 * regional + 0.02 * grain;
    }
    phase = wimSaturate((progress - arrival) / max(0.001, reveal.w));
    if (phase <= 0.0) { g.rgba.a = 0.0; return; }
    if (phase >= 1.0) return;
    opacity = smoothstep(0.0, 0.12, phase);
    if (style < 3.5) {
      growth = smoothstep(0.25, 1.0, phase);
      angle = (heightPhase * 8.0 - 4.0) * 3.14159265 * exp(-3.0 * phase) * (1.0 - phase);
      position = center + wimRot(upV, angle) * q * mix(0.2, 1.0, smoothstep(0.0, 1.0, phase));
    } else if (style < 4.5) {
      float s = smoothstep(0.0, 1.0, phase);
      float rise = pow(s, 0.5 + 2.0 * grain);
      float h = max(0.25, revealC.y - revealC.x);
      float y = mix(-h * 0.65, height, rise);
      vec3 r = radial * mix(0.5, 1.0, rise);
      angle = progress * 8.0 * (1.0 - s) * 0.2 + (y / h) * 20.0 * (1.0 - s) * exp(-length(r) / radius);
      position = center + wimRot(upV, angle) * r + upV * y;
      growth = pow(s, 12.0);
    } else {
      growth = max(0.2 * smoothstep(0.12, 0.35, phase), smoothstep(0.32, 1.0, phase));
      float remaining = 1.0 - smoothstep(0.15, 1.0, phase);
      position += (0.45 * scatter - 0.55 * dir) * revealB.y * remaining * remaining;
    }
  }
  g.rgba.a *= opacity;
  float remaining = 1.0 - growth;
  float seed = revealB.x * revealB.x * remaining * remaining;
  g.scales *= growth;
  g.scales = sqrt(g.scales * g.scales + vec3(seed));
  if (style >= 2.5 && style < 4.5) g.quaternion = normalize(wimQuatMul(wimQuat(upV, angle), g.quaternion));
  g.center = position;
}

float wimEdgeProfile(float a, float edge, float w, float nn) {
  float s = clamp((edge - 0.005 - w * 0.18 * (nn + 1.0) - a) / w, 0.0, 1.0);
  float g = s * s * (3.0 - 2.0 * s);
  return g * (2.0 - g);
}

void wimEdge(inout Gsplat g, vec3 scene, vec4 edge, vec4 edgeB, vec4 edgeC, vec4 edgeD, vec4 m0, vec4 m1, vec4 m2) {
  if (edge.x < 0.5) return;
  vec3 cam = vec3(dot(m0.xyz, scene) + m0.w, dot(m1.xyz, scene) + m1.w, dot(m2.xyz, scene) + m2.w);
  if (cam.z < 0.05) return;
  float X = edgeB.z * cam.x / cam.z + edgeB.w;
  float Y = edgeC.x * cam.y / cam.z + edgeC.y;
  float mixv = clamp(edge.z, 0.0, 1.0);
  float w = mix(edgeB.y, edgeB.x, mixv);
  float wy = w * edgeC.x / max(edgeB.z, 1e-3);
  float breath = 0.5 + 0.5 * sin(edge.y * (2.0 * 3.14159265 / 6.0));
  float edgeLine = 1.0 - edge.w * breath * mixv;
  float ax = abs(X);
  float ay = abs(Y);
  if (ax < edgeLine - 0.01 - 1.37 * w && ay < edgeLine - 0.01 - 1.37 * wy) return;
  float n1 = wimNoise(vec3(X * 1.7, Y * 1.7, 0.05 * edge.y));
  float n2 = wimNoise(vec3(X * 4.3 + 3.7, Y * 4.3 + 1.3, 0.09 * edge.y + 5.0));
  float nn = (0.7 * n1 + 0.3 * n2) * 2.0 - 1.0;
  float f = wimEdgeProfile(ax, edgeLine, w, nn) * wimEdgeProfile(ay, edgeLine, wy, nn);
  float bx = min(smoothstep(edgeC.z - 0.08, edgeC.z, X), 1.0 - smoothstep(edgeC.w, edgeC.w + 0.08, X));
  float by = min(smoothstep(edgeD.x - 0.08, edgeD.x, Y), 1.0 - smoothstep(edgeD.y, edgeD.y + 0.08, Y));
  f = max(f, bx * by * mixv);
  if (f >= 0.999) return;
  if (mixv > 0.001) g.rgba.rgb *= mix(1.0, f, mixv);
  g.rgba.a *= mix(f, sqrt(f), mixv);
}

void wimWind(inout Gsplat g, vec3 scene, vec4 wind, vec4 windB, vec4 box, vec4 water, vec4 extra,
             vec4 edgeB, vec4 edgeC, vec4 m0, vec4 m1, vec4 m2) {
  if (wind.x < 0.5 || wind.z <= 0.001) return;
  vec3 cam = vec3(dot(m0.xyz, scene) + m0.w, dot(m1.xyz, scene) + m1.w, dot(m2.xyz, scene) + m2.w);
  if (cam.z < 0.3) return;
  float X = edgeB.z * cam.x / cam.z + edgeB.w;
  float Y = edgeC.x * cam.y / cam.z + edgeC.y;
  float h = wind.w + windB.x * scene.y;
  vec3 c = g.rgba.rgb;
  float leafy = smoothstep(0.0, 0.07, c.g - 0.5 * (c.r + c.b));
  float wTree = smoothstep(1.2, 4.0, h) * mix(0.35, 1.0, leafy);
  float wBush = leafy * smoothstep(0.25, 1.0, h) * 0.8;
  float wGrass = leafy * (1.0 - smoothstep(0.3, 0.8, h)) * 0.3;
  float w = max(max(wTree, wBush), wGrass);
  float sx = min(smoothstep(box.x - 0.06, box.x, X), 1.0 - smoothstep(box.y, box.y + 0.06, X));
  float sy = min(smoothstep(box.z - 0.06, box.z, Y), 1.0 - smoothstep(box.w, box.w + 0.06, Y));
  float sz = 1.0 - smoothstep(extra.x - 1.0, extra.x + 1.0, cam.z);
  float still = sx * sy * sz;
  w *= 1.0 - still;
  float t = wind.y;
  if (w > 0.002) {
    float A = wind.z * min(0.25, 0.012 + 0.0035 * cam.z) * w;
    float phase = wimNoise(scene * 0.6) * 6.2831853;
    vec2 dir = vec2(windB.y, windB.z);
    float gust = 0.55 + 0.45 * wimNoise(vec3(t * 0.23, 3.1, 7.7));
    float wave = wimNoise(vec3(scene.x * 0.12 - t * 0.9 * dir.x, scene.z * 0.12 - t * 0.9 * dir.y, 1.3));
    float sway = 0.5 * sin(t * 1.7 + phase) + 0.25 * sin(t * 2.9 + phase * 1.7)
               + 0.5 * (wimNoise(scene * 0.9 + vec3(0.0, t * 0.7, 0.0)) - 0.5);
    float flutter = 0.15 * leafy * sin(t * 6.0 + wimHash(scene * 37.0) * 6.2831853);
    float m = gust * (0.6 * sway + 0.8 * (wave - 0.35));
    vec3 d = A * vec3(dir.x * m + flutter, 0.25 * sin(t * 4.1 + phase * 3.0) * leafy, dir.y * m);
    g.center += vec3(d.x, -d.y, -d.z);
  }
  if (windB.w > 0.0) {
    float wx = min(smoothstep(water.x - 0.05, water.x, X), 1.0 - smoothstep(water.y, water.y + 0.05, X));
    float wy = min(smoothstep(water.z - 0.03, water.z, Y), 1.0 - smoothstep(water.w, water.w + 0.03, Y));
    float wet = wx * wy * (1.0 - leafy) * (1.0 - smoothstep(0.15, 0.6, h)) * (1.0 - still);
    if (wet > 0.01) {
      float r = wimNoise(vec3(scene.x * 2.5 + t * 0.4, scene.z * 4.0 - t * 0.6, t * 0.3));
      g.rgba.rgb *= 1.0 + windB.w * wind.z * wet * (r - 0.5) * 2.0;
    }
  }
}

float wimTouchFactor(vec3 p, vec3 c, float radius, float amount, float feather, float t) {
  if (amount <= 0.001 || radius <= 0.0) return 0.0;
  float d = length(p - c);
  float fw = max(radius * feather, 1e-3);
  if (d > radius + 1.5 * fw) return 0.0;
  float n = wimNoise(p * (2.5 / radius) + vec3(0.0, t * 0.15, 0.0)) - 0.5;
  float k = 1.0 - smoothstep(radius - fw, radius + fw, d + n * fw * 1.6);
  return amount * k;
}

void wimTouch(inout Gsplat g, vec3 p, vec4 a, vec4 b, vec4 amount, vec4 upDrift) {
  if (amount.x <= 0.001 && amount.y <= 0.001) return;
  float ka = wimTouchFactor(p, a.xyz, a.w, amount.x, amount.z, amount.w);
  float kb = wimTouchFactor(p, b.xyz, b.w, amount.y, amount.z, amount.w);
  float k = max(ka, kb);
  if (k <= 0.001) return;
  vec3 c = ka >= kb ? a.xyz : b.xyz;
  vec3 away = p - c;
  float len = length(away);
  away = len > 1e-4 ? away / len : vec3(0.0);
  vec3 up = upDrift.xyz;
  vec3 jitter = vec3(wimHash(p * 41.3), wimHash(p * 53.7 + 2.1), wimHash(p * 67.9 + 5.3)) * 2.0 - 1.0;
  vec3 drift = normalize(away * 0.6 + up * 0.45 + jitter * 0.35 + vec3(1e-4));
  float ease = k * k;
  g.center += drift * (upDrift.w * ease * (0.6 + 0.4 * sin(amount.w * 0.7 + wimHash(p * 13.1) * 6.2831853)));
  float shrink = 1.0 - 0.45 * ease;
  g.scales *= shrink;
  float fade = 1.0 - k;
  g.rgba.a *= fade * sqrt(fade);
}

void walkIntoMemory(inout Gsplat g, vec4 reveal, vec4 revealB, vec4 revealC,
    vec4 origin, vec4 forward, vec4 up, vec4 q0, vec4 q1, vec4 q2, vec4 q3, vec4 q4,
    vec4 edge, vec4 edgeB, vec4 edgeC, vec4 edgeD, vec4 m0, vec4 m1, vec4 m2,
    vec4 wind, vec4 windB, vec4 box, vec4 water, vec4 windC,
    vec4 touchA, vec4 touchB, vec4 touchC, vec4 touchD) {
  if ((g.flags & 1u) == 0u) return;
  vec3 original = g.center;
  vec3 scene = vec3(original.x, -original.y, -original.z);
  wimReveal(g, original, reveal, revealB, revealC, origin, forward, up, q0, q1, q2, q3, q4);
  wimEdge(g, scene, edge, edgeB, edgeC, edgeD, m0, m1, m2);
  wimWind(g, scene, wind, windB, box, water, windC, edgeB, edgeC, m0, m1, m2);
  wimTouch(g, original, touchA, touchB, touchC, touchD);
}
`;

function uniform(key) {
  return dyno.dynoVec4(new THREE.Vector4(), key);
}

export function createMemoryUniforms() {
  const keys = [
    "reveal", "revealB", "revealC", "origin", "forward", "up",
    "q0", "q1", "q2", "q3", "q4",
    "edge", "edgeB", "edgeC", "edgeD", "m0", "m1", "m2",
    "wind", "windB", "box", "water", "windC",
    "touchA", "touchB", "touchC", "touchD",
  ];
  const uniforms = {};
  for (const key of keys) uniforms[key] = uniform(key);
  return uniforms;
}

export function createMemoryModifier(uniforms) {
  return dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const effect = new dyno.Dyno({
      inTypes: {
        gsplat: dyno.Gsplat,
        ...Object.fromEntries(Object.keys(uniforms).map((key) => [key, "vec4"])),
      },
      outTypes: { gsplat: dyno.Gsplat },
      globals: () => [dyno.unindent(MEMORY_GLSL)],
      statements: ({ inputs, outputs }) => dyno.unindentLines(`
        ${outputs.gsplat} = ${inputs.gsplat};
        walkIntoMemory(${outputs.gsplat},
          ${inputs.reveal}, ${inputs.revealB}, ${inputs.revealC},
          ${inputs.origin}, ${inputs.forward}, ${inputs.up},
          ${inputs.q0}, ${inputs.q1}, ${inputs.q2}, ${inputs.q3}, ${inputs.q4},
          ${inputs.edge}, ${inputs.edgeB}, ${inputs.edgeC}, ${inputs.edgeD},
          ${inputs.m0}, ${inputs.m1}, ${inputs.m2},
          ${inputs.wind}, ${inputs.windB}, ${inputs.box}, ${inputs.water}, ${inputs.windC},
          ${inputs.touchA}, ${inputs.touchB}, ${inputs.touchC}, ${inputs.touchD});
      `),
    });
    const args = { gsplat };
    for (const key of Object.keys(uniforms)) args[key] = uniforms[key];
    return effect.apply(args);
  });
}

function quantilesOf(frame) {
  if (frame?.quantiles?.length === 17) return frame.quantiles;
  const near = frame?.near ?? 0;
  const far = frame?.far ?? 10;
  const values = [];
  for (let i = 0; i <= 16; i++) values.push(near + (far - near) * (i / 16));
  return values;
}

function setVec(uniformValue, x, y, z, w) {
  uniformValue.value.set(x, y, z, w);
}

/** Push the latest gesture/reveal state into the dyno uniforms. Object space is y-up. */
export function syncMemoryUniforms(uniforms, params) {
  const reveal = params.reveal ?? {};
  const scale = Math.max(params.scale ?? 1, 1e-3);
  const style = params.style ?? 1;
  setVec(uniforms.reveal, params.progress ?? 1, style,
    1.3 * scale, style === 1 ? 0.24 : (params.frontWidth ?? 0.24));
  setVec(uniforms.revealB,
    0.003 / scale,
    0.045 / scale,
    reveal.near ?? 0,
    reveal.far ?? 10);
  const origin = reveal.origin ?? { x: 0, y: 0, z: 0 };
  const direction = reveal.direction ?? { x: 0, y: 0, z: -1 };
  const up = reveal.up ?? { x: 0, y: 1, z: 0 };
  setVec(uniforms.revealC, reveal.low ?? -1, reveal.high ?? 1, reveal.radius ?? 5, params.time ?? 0);
  setVec(uniforms.origin, origin.x, origin.y, origin.z, 0);
  setVec(uniforms.forward, direction.x, direction.y, direction.z, 0);
  setVec(uniforms.up, up.x, up.y, up.z, 0);
  const q = quantilesOf(reveal);
  setVec(uniforms.q0, q[0], q[1], q[2], q[3]);
  setVec(uniforms.q1, q[4], q[5], q[6], q[7]);
  setVec(uniforms.q2, q[8], q[9], q[10], q[11]);
  setVec(uniforms.q3, q[12], q[13], q[14], q[15]);
  setVec(uniforms.q4, q[16], 0, 0, 0);

  const edge = params.edgeFrame;
  const edgeOn = edge && edge.length >= 24 ? 1 : 0;
  setVec(uniforms.edge, edgeOn, params.time ?? 0, params.edgeMix ?? 0, 0.015);
  setVec(uniforms.edgeB, 0.17, 0.05, edge?.[12] ?? 1, edge?.[13] ?? 0);
  setVec(uniforms.edgeC, edge?.[14] ?? 1, edge?.[15] ?? 0, edge?.[16] ?? 0, edge?.[17] ?? 0);
  setVec(uniforms.edgeD, edge?.[18] ?? 0, edge?.[19] ?? 0, edge?.[20] ?? 1, 0);
  setVec(uniforms.m0, edge?.[0] ?? 1, edge?.[1] ?? 0, edge?.[2] ?? 0, edge?.[9] ?? 0);
  setVec(uniforms.m1, edge?.[3] ?? 0, edge?.[4] ?? 1, edge?.[5] ?? 0, edge?.[10] ?? 0);
  setVec(uniforms.m2, edge?.[6] ?? 0, edge?.[7] ?? 0, edge?.[8] ?? 1, edge?.[11] ?? 0);

  const wind = params.windConfig;
  const windOn = wind && params.windLevel > 0.001 ? 1 : 0;
  setVec(uniforms.wind, windOn, params.time ?? 0, params.windLevel ?? 0, wind?.[0] ?? 0);
  setVec(uniforms.windB, wind?.[1] ?? -1, 0.96, 0.28, params.windShimmer ?? 0);
  setVec(uniforms.box, wind?.[2] ?? 2, wind?.[3] ?? 2, wind?.[4] ?? 2, wind?.[5] ?? 2);
  setVec(uniforms.water, wind?.[6] ?? 2, wind?.[7] ?? 2, wind?.[8] ?? 2, wind?.[9] ?? 2);
  setVec(uniforms.windC, wind?.[10] ?? 1000, 0, 0, 0);

  const ta = params.touchA ?? { x: 0, y: 0, z: 0, r: 0 };
  const tb = params.touchB ?? { x: 0, y: 0, z: 0, r: 0 };
  const amount = params.touchAmount ?? { x: 0, y: 0 };
  const touchUp = params.touchUp ?? { x: 0, y: 1, z: 0 };
  setVec(uniforms.touchA, ta.x, ta.y, ta.z, ta.r);
  setVec(uniforms.touchB, tb.x, tb.y, tb.z, tb.r);
  setVec(uniforms.touchC, amount.x, amount.y, 0.45, params.time ?? 0);
  setVec(uniforms.touchD, touchUp.x, touchUp.y, touchUp.z, params.touchDrift ?? 0.05);
}
