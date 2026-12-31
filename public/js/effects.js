// High-performance VFX Manager (shared cached materials + hard particle cap = ZERO GPU lag spikes!)

import * as THREE from 'three';

const MAX_PARTICLES = 72;

export function createEffectsManager(scene) {
  const particles = [];
  const rings = [];
  const pillars = [];

  const sparkGeo = new THREE.BoxGeometry(0.20, 0.20, 0.52);
  const cubeGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
  const shardGeo = new THREE.OctahedronGeometry(0.46, 0);
  const ringGeo = new THREE.RingGeometry(0.55, 0.96, 28);
  const trailGeo = new THREE.SphereGeometry(0.58, 8, 6);
  const exhaustGeo = new THREE.SphereGeometry(0.20, 6, 5);
  const pillarGeo = new THREE.CylinderGeometry(1.1, 3.8, 32, 14, 1, true);

  // Shared cached materials by key (eliminates per-particle shader/uniform churn!)
  const matCache = new Map();
  function getMat(colorHex, additive = true) {
    const key = `${colorHex}:${additive ? 1 : 0}`;
    let m = matCache.get(key);
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.9,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
      });
      matCache.set(key, m);
    }
    return m;
  }

  const tmpBack = new THREE.Vector3();
  let lastBallTrailAt = 0;
  const lastCarTrailAt = new Map();

  function spawnBurst(x, y, z, colorHex, count = 12, speed = 14, size = 1, life = 0.42, geo = cubeGeo, gravity = 8) {
    const mat = getMat(colorHex, geo !== shardGeo);
    const allowed = Math.min(count, Math.max(0, MAX_PARTICLES - particles.length));
    for (let i = 0; i < allowed; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      const s0 = size * (0.55 + Math.random() * 0.8);
      m.scale.setScalar(s0);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = speed * (0.35 + Math.random() * 0.85);
      scene.add(m);
      particles.push({
        mesh: m,
        vx: Math.sin(phi) * Math.cos(theta) * spd,
        vy: Math.abs(Math.cos(phi)) * spd + speed * 0.25,
        vz: Math.sin(phi) * Math.sin(theta) * spd,
        rx: (Math.random() - 0.5) * 12,
        ry: (Math.random() - 0.5) * 12,
        age: 0,
        life: life * (0.7 + Math.random() * 0.45),
        gravity,
        baseScale: s0,
      });
    }
  }

  function spawnShockwave(x, y, z, colorHex, maxScale = 12, life = 0.45, vertical = false) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(ringGeo, mat);
    m.position.set(x, y, z);
    if (!vertical) m.rotation.x = -Math.PI / 2;
    scene.add(m);
    rings.push({ mesh: m, age: 0, life, maxScale });
  }

  function spawnLightPillar(x, y, z, colorHex) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(pillarGeo, mat);
    m.position.set(x, y + 12, z);
    scene.add(m);
    pillars.push({ mesh: m, age: 0, life: 0.72 });
  }

  return {
    onStrike(x, y, z, tier) {
      const col = tier === 2 ? '#00f0ff' : tier === 1 ? '#ffd000' : '#ffffff';
      spawnBurst(x, y, z, col, tier === 2 ? 14 : tier === 1 ? 9 : 5, tier === 2 ? 18 : 11, tier === 2 ? 1.1 : 0.85, 0.34, sparkGeo, 5);
      if (tier >= 1) {
        spawnShockwave(x, y, z, col, tier === 2 ? 8.5 : 5, 0.26, true);
      }
    },
    onPadPickup(x, y, z, big) {
      spawnBurst(x, y + 0.5, z, '#ffd000', big ? 12 : 5, big ? 12 : 6, big ? 0.95 : 0.55, 0.36, cubeGeo, 4);
      if (big) spawnShockwave(x, y + 0.2, z, '#ffbe0b', 6.0, 0.32, false);
    },
    onGoalExplosion(x, y, z, scoringTeam) {
      const primary = scoringTeam === 0 ? '#00c8ff' : '#ff7b1c';
      const accent = scoringTeam === 0 ? '#e0faff' : '#ffe066';
      spawnLightPillar(x, y, z, primary);
      spawnBurst(x, y, z, primary, 22, 28, 1.5, 1.25, shardGeo, 15);
      spawnBurst(x, y, z, accent, 16, 24, 1.25, 0.95, sparkGeo, 7);
      spawnShockwave(x, y, z, primary, 30, 0.72, false);
      spawnShockwave(x, y + 0.5, z, accent, 20, 0.52, true);
    },
    onSupersonic(x, y, z) {
      spawnShockwave(x, y + 0.2, z, '#00e5ff', 5.0, 0.26, true);
    },
    onBoostTrail(carPos, carQuat, boostTier, carId = 'self', nowSec = 0) {
      if (particles.length >= MAX_PARTICLES) return;
      const last = lastCarTrailAt.get(carId) || 0;
      if (nowSec - last < 0.048) return;
      lastCarTrailAt.set(carId, nowSec);

      const col = boostTier === 2 ? '#00e5ff' : '#ff9900';
      tmpBack.set(0, 0, -1.28).applyQuaternion(carQuat);
      const m = new THREE.Mesh(exhaustGeo, getMat(col, true));
      m.position.set(
        carPos.x + tmpBack.x + (Math.random() - 0.5) * 0.45,
        carPos.y + tmpBack.y,
        carPos.z + tmpBack.z + (Math.random() - 0.5) * 0.45,
      );
      scene.add(m);
      particles.push({
        mesh: m,
        vx: 0, vy: 0.9, vz: 0, rx: 0, ry: 0,
        age: 0, life: 0.22, gravity: 0, baseScale: 1.0,
      });
    },
    onBallTrail(ballPos, speed, team, nowSec) {
      if (speed < 15 || nowSec - lastBallTrailAt < 0.042 || particles.length >= MAX_PARTICLES) return;
      lastBallTrailAt = nowSec;
      const col = team === 0 ? '#00d8ff' : team === 1 ? '#ff8c24' : '#e2f1ff';
      const m = new THREE.Mesh(trailGeo, getMat(col, true));
      m.position.set(ballPos.x, ballPos.y, ballPos.z);
      const s0 = speed > 28 ? 1.1 : 0.78;
      m.scale.setScalar(s0);
      scene.add(m);
      particles.push({
        mesh: m,
        vx: 0, vy: 0, vz: 0, rx: 0, ry: 0,
        age: 0, life: 0.22, gravity: 0, baseScale: s0,
      });
    },
    onDriftSpark(x, y, z) {
      if (particles.length >= MAX_PARTICLES - 10) return;
      spawnBurst(x, y, z, '#ffd166', 1, 5.2, 0.45, 0.2, cubeGeo, 5);
    },
    update(dt) {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.life) {
          scene.remove(p.mesh);
          particles.splice(i, 1);
          continue;
        }
        p.vy -= p.gravity * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        if (p.rx || p.ry) {
          p.mesh.rotation.x += p.rx * dt;
          p.mesh.rotation.y += p.ry * dt;
        }
        // Shrink smoothly to 0 instead of allocating per-particle opacity materials!
        const rem = Math.max(0.01, 1 - p.age / p.life);
        p.mesh.scale.setScalar(p.baseScale * rem);
      }

      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        r.age += dt;
        if (r.age >= r.life) {
          scene.remove(r.mesh);
          r.mesh.material.dispose();
          rings.splice(i, 1);
          continue;
        }
        const t = r.age / r.life;
        const s = 0.6 + (1 - Math.pow(1 - t, 3)) * r.maxScale;
        r.mesh.scale.set(s, s, 1);
        r.mesh.material.opacity = (1 - t) * 0.9;
      }

      for (let i = pillars.length - 1; i >= 0; i--) {
        const pl = pillars[i];
        pl.age += dt;
        if (pl.age >= pl.life) {
          scene.remove(pl.mesh);
          pl.mesh.material.dispose();
          pillars.splice(i, 1);
          continue;
        }
        const t = pl.age / pl.life;
        pl.mesh.scale.set(1 + t * 2.4, 1, 1 + t * 2.4);
        pl.mesh.material.opacity = (1 - t) * 0.65;
      }
    },
  };
}
