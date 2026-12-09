import { B_ANGVEL, B_POS, B_ROT, B_SIZE, B_VEL, BODY_FLOATS } from 'three-avbd/advanced';

const VEC4_PER_BODY = BODY_FLOATS / 4;

export const FORCE_WGSL = /* wgsl */ `
struct ForceUniforms {
  u0: vec4f, // origin.xyz, radius
  u1: vec4f, // dir.xyz, strength
  u2: vec4f, // mode, lift, spin, dt
  u3: vec4f, // crackR, crackG, crackB, bodyCount
}

@group(0) @binding(0) var<storage, read_write> bodies: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> stress: array<vec4f>;
@group(0) @binding(2) var<uniform> fu: ForceUniforms;

fn hash3(i: u32) -> vec3f {
  let n = f32(i);
  return vec3f(
    fract(sin(n * 12.9898) * 43758.5453) * 2.0 - 1.0,
    fract(sin(n * 78.233) * 43758.5453) * 2.0 - 1.0,
    fract(sin(n * 39.425) * 43758.5453) * 2.0 - 1.0
  );
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let idx = id.x;
  let bodyCount = u32(fu.u3.w);
  if (idx == 0u || idx >= bodyCount) { return; }

  let base = idx * ${VEC4_PER_BODY}u;
  let mass = bodies[base + ${B_SIZE / 4}u].w;
  if (mass <= 0.0) { return; }

  let pos = bodies[base + ${B_POS / 4}u].xyz;
  let velRec = bodies[base + ${B_VEL / 4}u];
  let angRec = bodies[base + ${B_ANGVEL / 4}u];

  let origin = fu.u0.xyz;
  let radius = max(fu.u0.w, 0.1);
  let dir = normalize(fu.u1.xyz + vec3f(0.0, 0.0, 0.0001));
  let strength = fu.u1.w;
  let mode = u32(fu.u2.x + 0.5);
  let lift = fu.u2.y;
  let spin = fu.u2.z;
  let dt = fu.u2.w;

  let toBody = pos - origin;
  var dv = vec3f(0.0);
  var dw = vec3f(0.0);
  var heat = 0.0;

  if (mode == 0u) {
    let dist = length(toBody);
    if (dist < radius) {
      let falloff = pow(1.0 - dist / radius, 1.15);
      let pushDir = normalize(toBody + vec3f(0.0, 0.85, 0.001));
      dv = pushDir * (strength * falloff) + vec3f(0.0, strength * 0.24 * falloff, 0.0);
      dw = hash3(idx) * (falloff * 9.0);
      heat = clamp(falloff * 1.35, 0.0, 1.0);
    }
  } else if (mode == 1u) {
    let along = dot(toBody, dir);
    if (along > -1.0 && along < 82.0) {
      let perp = toBody - dir * along;
      let perpDist = length(perp);
      if (perpDist < radius) {
        let falloff = 1.0 - perpDist / radius;
        let outward = normalize(perp + vec3f(0.0, 0.35, 0.001));
        dv = (dir * 0.72 + outward * 0.55) * (strength * (0.45 + 0.55 * falloff));
        dw = cross(dir, outward) * 11.0;
        heat = clamp(0.65 + falloff * 0.55, 0.0, 1.0);
      }
    }
  } else if (mode == 2u) {
    let along = dot(toBody, dir);
    if (along > -1.5 && along < 28.0) {
      let perp = toBody - dir * along;
      let perpDist = length(perp);
      if (perpDist < radius) {
        let falloff = 1.0 - perpDist / radius;
        let cleaveOut = normalize(perp + vec3f(0.0, 0.45, 0.001));
        dv = (cleaveOut * 0.85 + dir * 0.45) * (strength * (0.4 + 0.6 * falloff));
        dw = hash3(idx) * 8.5;
        heat = clamp(0.6 + falloff * 0.55, 0.0, 1.0);
      }
    }
  } else if (mode == 3u) {
    let horiz = vec2f(toBody.x, toBody.z);
    let hDist = length(horiz);
    if (hDist < radius && toBody.y > -4.0 && toBody.y < 36.0) {
      let falloff = 1.0 - hDist / radius;
      let radDir = normalize(vec3f(toBody.x, 0.0, toBody.z) + vec3f(0.001, 0.0, 0.0));
      let tangent = vec3f(-radDir.z, 0.0, radDir.x);
      let pullIn = -radDir * (14.0 * falloff);
      let swirl = tangent * (spin * (0.55 + 0.45 * falloff));
      let updraft = vec3f(0.0, lift * (0.5 + 0.5 * falloff), 0.0);
      dv = (pullIn + swirl + updraft) * dt;
      dw = vec3f(0.0, spin * 0.25 * dt, 0.0) + hash3(idx) * (2.5 * dt);
      heat = clamp(falloff * dt * 2.6, 0.0, 0.95);
    }
  } else if (mode == 4u) {
    let dist = length(toBody);
    if (dist < radius) {
      let falloff = 0.25 + 0.75 * (1.0 - dist / radius);
      let toCenter = -normalize(toBody + vec3f(0.001, 0.001, 0.001));
      let tangent = normalize(cross(vec3f(0.0, 1.0, 0.0), toCenter) + vec3f(0.001, 0.0, 0.0));
      let pullFactor = select(0.15, 1.0, dist > 3.2);
      dv = (toCenter * (abs(strength) * pullFactor) + tangent * (spin * 0.85)) * falloff * dt;
      dw = hash3(idx) * (4.0 * dt);
      heat = clamp(falloff * dt * 2.8, 0.0, 0.95);
    }
  }

  if (heat > 0.001) {
    var nextVel = velRec.xyz + dv;
    let speed = length(nextVel);
    if (speed > 66.0) {
      nextVel = nextVel * (66.0 / speed);
    }
    bodies[base + ${B_VEL / 4}u] = vec4f(nextVel, velRec.w);
    bodies[base + ${B_ANGVEL / 4}u] = vec4f(angRec.xyz + dw, angRec.w);

    let prev = stress[idx];
    let nextStress = clamp(max(prev.x, heat) + heat * 0.38, 0.0, 1.0);
    stress[idx] = vec4f(nextStress, fu.u3.xyz);
  }
}
`;

export const REWIND_WGSL = /* wgsl */ `
struct RewindUniforms {
  t: f32,
  bodyCount: f32,
  pad0: f32,
  pad1: f32,
}

@group(0) @binding(0) var<storage, read_write> bodies: array<vec4f>;
@group(0) @binding(1) var<storage, read> startBodies: array<vec4f>;
@group(0) @binding(2) var<storage, read> homeBodies: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> stress: array<vec4f>;
@group(0) @binding(4) var<uniform> ru: RewindUniforms;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let idx = id.x;
  let bodyCount = u32(ru.bodyCount);
  if (idx == 0u || idx >= bodyCount) { return; }

  let base = idx * ${VEC4_PER_BODY}u;
  let mass = homeBodies[base + ${B_SIZE / 4}u].w;
  if (mass <= 0.0) { return; }

  let s = clamp(ru.t, 0.0, 1.0);
  let ease = s * s * (3.0 - 2.0 * s);

  let pStart = startBodies[base + ${B_POS / 4}u];
  let pHome = homeBodies[base + ${B_POS / 4}u];
  let travel = length(pHome.xyz - pStart.xyz);
  let arcY = sin(ease * 3.14159265) * min(5.5, travel * 0.22);

  let pos = mix(pStart.xyz, pHome.xyz, ease) + vec3f(0.0, arcY, 0.0);
  bodies[base + ${B_POS / 4}u] = vec4f(pos, pHome.w);

  var qStart = startBodies[base + ${B_ROT / 4}u];
  let qHome = homeBodies[base + ${B_ROT / 4}u];
  if (dot(qStart, qHome) < 0.0) { qStart = -qStart; }
  bodies[base + ${B_ROT / 4}u] = normalize(mix(qStart, qHome, ease));

  let angRec = homeBodies[base + ${B_ANGVEL / 4}u];
  bodies[base + ${B_VEL / 4}u] = vec4f(0.0, 0.0, 0.0, 0.0);
  bodies[base + ${B_ANGVEL / 4}u] = vec4f(0.0, 0.0, 0.0, angRec.w);

  let prevStress = stress[idx];
  stress[idx] = vec4f(prevStress.x * (1.0 - ease), prevStress.yzw);
}
`;

export const FALLBACK_STEP_WGSL = /* wgsl */ `
struct StepUniforms {
  dt: f32,
  gravity: f32,
  bodyCount: f32,
  pad: f32,
}

@group(0) @binding(0) var<storage, read_write> bodies: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> stress: array<vec4f>;
@group(0) @binding(2) var<uniform> su: StepUniforms;

fn qmul(a: vec4f, b: vec4f) -> vec4f {
  return vec4f(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  );
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let idx = id.x;
  let bodyCount = u32(su.bodyCount);
  if (idx == 0u || idx >= bodyCount) { return; }

  let base = idx * ${VEC4_PER_BODY}u;
  let sizeRec = bodies[base + ${B_SIZE / 4}u];
  if (sizeRec.w <= 0.0) { return; }
  if (stress[idx].x < 0.72) { return; }

  let dt = su.dt;
  var pos = bodies[base + ${B_POS / 4}u].xyz;
  var rot = bodies[base + ${B_ROT / 4}u];
  var vel = bodies[base + ${B_VEL / 4}u].xyz;
  var ang = bodies[base + ${B_ANGVEL / 4}u].xyz;

  vel.y += su.gravity * dt;
  vel *= 0.992;
  ang *= 0.985;
  pos += vel * dt;

  let halfY = sizeRec.y * 0.5;
  if (pos.y < halfY) {
    pos.y = halfY;
    vel.y = select(0.0, -vel.y * 0.34, vel.y < -1.5);
    vel.x *= 0.84;
    vel.z *= 0.84;
    ang *= 0.82;
  }

  let r = length(pos.xz);
  if (r > 75.5) {
    pos.x *= 75.5 / r;
    pos.z *= 75.5 / r;
    vel.x *= -0.45;
    vel.z *= -0.45;
  }

  rot = normalize(rot + qmul(vec4f(ang * dt, 0.0), rot) * 0.5);
  bodies[base + ${B_POS / 4}u] = vec4f(pos, bodies[base + ${B_POS / 4}u].w);
  bodies[base + ${B_ROT / 4}u] = rot;
  bodies[base + ${B_VEL / 4}u] = vec4f(vel, 0.0);
  bodies[base + ${B_ANGVEL / 4}u] = vec4f(ang, bodies[base + ${B_ANGVEL / 4}u].w);
}
`;
