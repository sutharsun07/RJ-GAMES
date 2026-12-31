// Upgraded Stylized Octane-Class Rocket Arena Car
// Metallic reflective clearcoat paint, aero splitter & side skirts, hood scoop, wheel arches,
// glowing neon underglow, bloom headlights & taillight bar, spoke alloy rims w/ glow rings,
// dual chrome exhausts, layered plasma boost cones, and supersonic Mach shock-cone!

import * as THREE from 'three';
import { CAR_DIM, TEAM_COLORS } from '/shared/constants.js';

function makeNameSprite(name, team) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');

  ctx.fillStyle = team === 0 ? 'rgba(8, 42, 108, 0.88)' : 'rgba(130, 44, 6, 0.88)';
  ctx.beginPath();
  ctx.roundRect(14, 12, 228, 40, 20);
  ctx.fill();

  ctx.strokeStyle = team === 0 ? '#00e5ff' : '#ffd000';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 24px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name || 'Player', 128, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.5, 0.62, 1);
  sprite.position.set(0, 1.62, 0);
  sprite.renderOrder = 10;
  return { sprite, tex, team };
}

export function createCarMesh(id, team, name, accentColor, isLocal) {
  const root = new THREE.Group();
  const teamCol = TEAM_COLORS[team] || TEAM_COLORS[0];
  const initAccent = accentColor || teamCol.accent;

  // Glossy metallic stadium-reflective paint
  const bodyMat = new THREE.MeshStandardMaterial({
    color: teamCol.primary,
    metalness: 0.72,
    roughness: 0.18,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: initAccent,
    emissive: initAccent,
    emissiveIntensity: 0.95,
    metalness: 0.35,
    roughness: 0.15,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: '#111827',
    metalness: 0.55,
    roughness: 0.42,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#dbeafe',
    metalness: 0.95,
    roughness: 0.12,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#071120',
    metalness: 0.96,
    roughness: 0.06,
  });
  const underglowMat = new THREE.MeshBasicMaterial({
    color: initAccent,
    transparent: true,
    opacity: 0.75,
  });

  // Main sculpted lower body (+Z = forward)
  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_DIM.width * 0.88, 0.32, CAR_DIM.length * 0.92),
    bodyMat,
  );
  chassis.position.set(0, 0.04, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  root.add(chassis);

  // Side aero skirts (carbon fiber)
  const skirtGeo = new THREE.BoxGeometry(0.14, 0.12, CAR_DIM.length * 0.62);
  const skirtL = new THREE.Mesh(skirtGeo, carbonMat);
  skirtL.position.set(-0.68, -0.09, 0.02);
  const skirtR = skirtL.clone();
  skirtR.position.x = 0.68;
  root.add(skirtL, skirtR);

  // Neon underglow light bars beneath both skirts
  const ugGeo = new THREE.BoxGeometry(0.06, 0.05, CAR_DIM.length * 0.56);
  const ugL = new THREE.Mesh(ugGeo, underglowMat);
  ugL.position.set(-0.66, -0.15, 0.02);
  const ugR = ugL.clone();
  ugR.position.x = 0.66;
  root.add(ugL, ugR);

  // Front aero splitter & intake bumper
  const splitter = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_DIM.width * 0.96, 0.08, 0.34),
    carbonMat,
  );
  splitter.position.set(0, -0.09, 0.98);
  root.add(splitter);

  // Sloped nose hood + raised hood intake scoop
  const nose = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_DIM.width * 0.76, 0.22, 0.78),
    bodyMat,
  );
  nose.position.set(0, 0.16, 0.66);
  nose.rotation.x = 0.24;
  nose.castShadow = true;
  root.add(nose);

  const scoop = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.11, 0.42),
    carbonMat,
  );
  scoop.position.set(0, 0.26, 0.52);
  scoop.rotation.x = 0.18;
  root.add(scoop);

  // Twin racing stripes along hood & roof
  const stripeGeo = new THREE.BoxGeometry(0.11, 0.03, CAR_DIM.length * 0.92);
  const stL = new THREE.Mesh(stripeGeo, accentMat);
  stL.position.set(-0.11, 0.22, 0.02);
  const stR = stL.clone();
  stR.position.x = 0.11;
  root.add(stL, stR);

  // Rear haunches / fender flares
  const fenderGeo = new THREE.BoxGeometry(0.22, 0.28, 0.66);
  const fRL = new THREE.Mesh(fenderGeo, bodyMat);
  fRL.position.set(-0.62, 0.14, -0.60);
  const fRR = fRL.clone();
  fRR.position.x = 0.62;
  root.add(fRL, fRR);

  // Sleek tapered cockpit canopy
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_DIM.width * 0.68, 0.30, 0.92),
    glassMat,
  );
  cabin.position.set(0, 0.33, -0.06);
  cabin.castShadow = true;
  root.add(cabin);

  // Angled windshield visor
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_DIM.width * 0.66, 0.28, 0.18),
    glassMat,
  );
  visor.position.set(0, 0.31, 0.42);
  visor.rotation.x = -0.58;
  root.add(visor);

  // Glossy roof cap
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_DIM.width * 0.62, 0.08, 0.60),
    accentMat,
  );
  roof.position.set(0, 0.50, -0.10);
  root.add(roof);

  // Rear sporty dual-strut wing spoiler w/ glowing endplates
  const strutGeo = new THREE.BoxGeometry(0.07, 0.34, 0.16);
  const sL = new THREE.Mesh(strutGeo, carbonMat);
  sL.position.set(-0.46, 0.34, -0.84);
  sL.rotation.x = -0.22;
  const sR = sL.clone();
  sR.position.x = 0.46;
  root.add(sL, sR);

  const wing = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_DIM.width * 0.98, 0.07, 0.32),
    bodyMat,
  );
  wing.position.set(0, 0.52, -0.92);
  wing.rotation.x = -0.18;
  wing.castShadow = true;
  root.add(wing);

  const epGeo = new THREE.BoxGeometry(0.05, 0.20, 0.36);
  const epL = new THREE.Mesh(epGeo, accentMat);
  epL.position.set(-0.74, 0.52, -0.92);
  const epR = epL.clone();
  epR.position.x = 0.74;
  root.add(epL, epR);

  // Rear carbon diffuser
  const diff = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_DIM.width * 0.80, 0.12, 0.18),
    carbonMat,
  );
  diff.position.set(0, -0.09, -0.98);
  root.add(diff);

  // Bright bloom-triggering LED headlights
  const hlMat = new THREE.MeshBasicMaterial({ color: '#e8fcff' });
  const hlGeo = new THREE.BoxGeometry(0.32, 0.09, 0.08);
  const hlL = new THREE.Mesh(hlGeo, hlMat);
  hlL.position.set(-0.44, 0.07, 1.03);
  const hlR = hlL.clone();
  hlR.position.x = 0.44;
  root.add(hlL, hlR);

  // Full-width glowing red LED taillight bar
  const tailMat = new THREE.MeshBasicMaterial({ color: '#ff2e4c' });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(CAR_DIM.width * 0.82, 0.07, 0.06), tailMat);
  tailBar.position.set(0, 0.14, -0.99);
  root.add(tailBar);

  // Dual angled chrome thruster exhausts
  const nozGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.28, 12);
  const nozL = new THREE.Mesh(nozGeo, chromeMat);
  nozL.rotation.x = Math.PI / 2;
  nozL.position.set(-0.30, 0.02, -1.06);
  const nozR = nozL.clone();
  nozR.position.x = 0.30;
  root.add(nozL, nozR);

  // Layered plasma boost flames
  const flameGroup = new THREE.Group();
  const flameMat = new THREE.MeshBasicMaterial({
    color: '#ff9500',
    transparent: true,
    opacity: 0.92,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: '#fff8cc',
    transparent: true,
    opacity: 0.98,
  });
  const createFlame = (x) => {
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.20, 1.65, 10), flameMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(x, 0.02, -1.92);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.10, 1.0, 8), coreMat);
    core.rotation.x = -Math.PI / 2;
    core.position.set(x, 0.02, -1.62);
    flameGroup.add(outer, core);
  };
  createFlame(-0.30);
  createFlame(0.30);
  flameGroup.visible = false;
  root.add(flameGroup);

  // Supersonic Mach shock-cone & aura ring
  const aura = new THREE.Group();
  const auraRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.02, 0.04, 10, 28),
    new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.85 }),
  );
  auraRing.position.set(0, 0.14, 0.25);
  const shockCone = new THREE.Mesh(
    new THREE.ConeGeometry(1.18, 2.2, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  shockCone.rotation.x = Math.PI / 2;
  shockCone.position.set(0, 0.14, 0.15);
  aura.add(auraRing, shockCone);
  aura.visible = false;
  root.add(aura);

  // 4 Sporty alloy wheels with glowing accent rim rings
  const wheelGeo = new THREE.CylinderGeometry(CAR_DIM.wheelRadius, CAR_DIM.wheelRadius, 0.27, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(CAR_DIM.wheelRadius * 0.62, CAR_DIM.wheelRadius * 0.62, 0.29, 10);
  rimGeo.rotateZ(Math.PI / 2);
  const ringRimGeo = new THREE.TorusGeometry(CAR_DIM.wheelRadius * 0.63, 0.026, 8, 18);
  ringRimGeo.rotateY(Math.PI / 2);

  const wheelPivots = [];
  const wheelMeshes = [];
  const wheelCoords = [
    { x: -0.71, y: -0.10, z: 0.66, front: true },
    { x: 0.71, y: -0.10, z: 0.66, front: true },
    { x: -0.73, y: -0.10, z: -0.64, front: false },
    { x: 0.73, y: -0.10, z: -0.64, front: false },
  ];
  for (const wc of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, wc.y, wc.z);
    const tire = new THREE.Mesh(wheelGeo, carbonMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, chromeMat);
    const glowRing = new THREE.Mesh(ringRimGeo, accentMat);
    glowRing.position.x = wc.x > 0 ? 0.14 : -0.14;
    tire.add(rim, glowRing);
    pivot.add(tire);
    root.add(pivot);
    wheelPivots.push({ pivot, front: wc.front });
    wheelMeshes.push(tire);
  }

  let nameObj = null;
  if (!isLocal) {
    nameObj = makeNameSprite(name, team);
    root.add(nameObj.sprite);
  }

  return {
    id,
    team,
    name,
    accentColor: initAccent,
    root,
    flameGroup,
    flameMat,
    aura,
    wheelPivots,
    wheelMeshes,
    bodyMat,
    accentMat,
    underglowMat,
    nameObj,
    setStyle(newTeam, newName, newAccent) {
      if (newTeam !== this.team) {
        this.team = newTeam;
        const tc = TEAM_COLORS[newTeam] || TEAM_COLORS[0];
        this.bodyMat.color.set(tc.primary);
      }
      if (newAccent && newAccent !== this.accentColor) {
        this.accentColor = newAccent;
        this.accentMat.color.set(newAccent);
        this.accentMat.emissive.set(newAccent);
        this.underglowMat.color.set(newAccent);
      }
      if (!isLocal && (newName !== this.name || this.nameObj?.team !== newTeam)) {
        this.name = newName;
        if (this.nameObj) {
          this.root.remove(this.nameObj.sprite);
          this.nameObj.tex.dispose();
        }
        this.nameObj = makeNameSprite(newName, this.team);
        this.root.add(this.nameObj.sprite);
      }
    },
    updateEffects(boostTier, wheelSteer, wheelSpin, time) {
      flameGroup.visible = boostTier >= 1;
      if (flameGroup.visible) {
        const s = (boostTier === 2 ? 1.48 : 1.05) + Math.sin(time * 52) * 0.2;
        flameGroup.scale.set(1, 1, s);
        flameMat.color.set(boostTier === 2 ? '#00e5ff' : '#ff8c00');
      }
      aura.visible = boostTier === 2;
      if (aura.visible) {
        const pulse = 1 + Math.sin(time * 28) * 0.09;
        aura.scale.set(pulse, pulse, 1);
      }
      for (const wp of wheelPivots) {
        if (wp.front) wp.pivot.rotation.y = -wheelSteer;
      }
      for (const wm of wheelMeshes) {
        wm.rotation.x = wheelSpin;
      }
    },
    dispose() {
      if (nameObj) nameObj.tex.dispose();
    },
  };
}
