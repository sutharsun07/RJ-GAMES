// Lightweight 3D vector and quaternion math (zero dependencies, Node & browser).

export function v3(x = 0, y = 0, z = 0) {
  return { x, y, z };
}

export function setV(out, x, y, z) {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function copyV(out, a) {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}

export function addScaled(out, a, b, s) {
  out.x = a.x + b.x * s;
  out.y = a.y + b.y * s;
  out.z = a.z + b.z * s;
  return out;
}

export function subV(out, a, b) {
  out.x = a.x - b.x;
  out.y = a.y - b.y;
  out.z = a.z - b.z;
  return out;
}

export function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(out, a, b) {
  const ax = a.x, ay = a.y, az = a.z;
  const bx = b.x, by = b.y, bz = b.z;
  out.x = ay * bz - az * by;
  out.y = az * bx - ax * bz;
  out.z = ax * by - ay * bx;
  return out;
}

export function lenSq(a) {
  return a.x * a.x + a.y * a.y + a.z * a.z;
}

export function len(a) {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}

export function normalize(out, a) {
  const l = len(a);
  if (l > 1e-8) {
    const inv = 1 / l;
    out.x = a.x * inv;
    out.y = a.y * inv;
    out.z = a.z * inv;
  } else {
    out.x = 0;
    out.y = 0;
    out.z = 0;
  }
  return out;
}

export function scaleV(out, a, s) {
  out.x = a.x * s;
  out.y = a.y * s;
  out.z = a.z * s;
  return out;
}

export function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function qIdentity() {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export function qCopy(out, q) {
  out.x = q.x;
  out.y = q.y;
  out.z = q.z;
  out.w = q.w;
  return out;
}

export function qNormalize(q) {
  const l = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  if (l > 1e-8) {
    const inv = 1 / l;
    q.x *= inv;
    q.y *= inv;
    q.z *= inv;
    q.w *= inv;
  } else {
    q.x = 0; q.y = 0; q.z = 0; q.w = 1;
  }
  return q;
}

// Quaternion from yaw around world +Y (0 faces +Z, PI faces -Z).
export function qFromYaw(yaw) {
  const half = yaw * 0.5;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

// Rotate vector v by unit quaternion q.
export function rotateVecByQuat(out, v, q) {
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  const vx = v.x, vy = v.y, vz = v.z;
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  // out = v + qw * t + cross(q.xyz, t)
  out.x = vx + qw * tx + (qy * tz - qz * ty);
  out.y = vy + qw * ty + (qz * tx - qx * tz);
  out.z = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

// Rotate vector v by inverse (conjugate) of unit quaternion q.
export function invRotateVecByQuat(out, v, q) {
  const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
  const vx = v.x, vy = v.y, vz = v.z;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out.x = vx + qw * tx + (qy * tz - qz * ty);
  out.y = vy + qw * ty + (qz * tx - qx * tz);
  out.z = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

// Integrate quaternion q with world-space angular velocity w over dt.
export function qIntegrate(q, w, dt) {
  const speed = Math.sqrt(w.x * w.x + w.y * w.y + w.z * w.z);
  if (speed < 1e-7) return q;
  const halfAngle = 0.5 * speed * dt;
  const s = Math.sin(halfAngle) / speed;
  const dx = w.x * s;
  const dy = w.y * s;
  const dz = w.z * s;
  const dw = Math.cos(halfAngle);
  // q = dq * q (world-space rotation)
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  q.x = dw * qx + dx * qw + dy * qz - dz * qy;
  q.y = dw * qy - dx * qz + dy * qw + dz * qx;
  q.z = dw * qz + dx * qy - dy * qx + dz * qw;
  q.w = dw * qw - dx * qx - dy * qy - dz * qz;
  return qNormalize(q);
}

// Right-handed basis for car: local +Z = forward, local +Y = up, local +X = left (or right? Let's be explicit!).
// In right-handed coords (X cross Y = Z): if +Z is forward and +Y is up, then +X is LEFT (since right = cross(forward, up) = cross(+Z, +Y) = -X).
// We export getCarAxes to avoid any sign confusion.
export function getCarBasis(q) {
  const forward = rotateVecByQuat({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 1 }, q);
  const up = rotateVecByQuat({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }, q);
  const right = rotateVecByQuat({ x: -1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, q);
  return { forward, up, right };
}

export function round2(n) {
  return Math.round(n * 100) / 100;
}

export function round3(n) {
  return Math.round(n * 1000) / 1000;
}
