// Upgraded Three.js Championship Stadium Scene for RJ Arena.
// Includes: PMREM studio reflections, UnrealBloomPass post-processing, twilight sky dome + stars,
// volumetric floodlight shafts, animated LED ribbon boards, detailed turf w/ bump map,
// metallic rocket ball w/ bump/roughness maps, holographic boost pads w/ light pillars,
// and dynamic goal-flash lighting — 100% procedural & offline!

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ARENA, BALL_CFG, BOOST_PADS, TEAM_COLORS } from '/shared/constants.js';

function makePitchTextures() {
  const w = 1024, h = 1024;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');

  // Lush sunlit emerald mowed turf stripes
  const stripes = 16;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2fb858' : '#249c49';
    ctx.fillRect(0, (i / stripes) * h, w, h / stripes + 1);
  }

  // Subtle diagonal mow sheen crosshatch
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let x = 0; x < w; x += 48) {
    ctx.fillRect(x, 0, 22, h);
  }

  // Turf grain micro-detail
  for (let i = 0; i < 10000; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,40,10,0.04)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 3);
  }

  // Light airy team end-zone tints
  const blueGrad = ctx.createLinearGradient(0, 0, 0, h * 0.30);
  blueGrad.addColorStop(0, 'rgba(30, 144, 255, 0.24)');
  blueGrad.addColorStop(1, 'rgba(30, 144, 255, 0)');
  ctx.fillStyle = blueGrad;
  ctx.fillRect(0, 0, w, h * 0.30);

  const orangeGrad = ctx.createLinearGradient(0, h, 0, h * 0.70);
  orangeGrad.addColorStop(0, 'rgba(255, 130, 28, 0.24)');
  orangeGrad.addColorStop(1, 'rgba(255, 130, 28, 0)');
  ctx.fillStyle = orangeGrad;
  ctx.fillRect(0, h * 0.70, w, h * 0.30);

  // Subtle sunlit center glow
  const rad = ctx.createRadialGradient(w / 2, h / 2, h * 0.1, w / 2, h / 2, h * 0.65);
  rad.addColorStop(0, 'rgba(255,255,230,0.10)');
  rad.addColorStop(1, 'rgba(0,0,0,0.05)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, w, h);

  // Crisp bright white pitch markings
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.lineWidth = 8;
  ctx.strokeRect(26, 26, w - 52, h - 52);

  // Centerline & layered emblem
  ctx.beginPath();
  ctx.moveTo(26, h / 2);
  ctx.lineTo(w - 26, h / 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 138, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(0, 229, 255, 0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 120, Math.PI, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 140, 36, 0.55)';
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 120, 0, Math.PI);
  ctx.stroke();

  // Center hex badge
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k - Math.PI / 6;
    const px = w / 2 + Math.cos(a) * 58;
    const py = h / 2 + Math.sin(a) * 58;
    if (k === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(240, 250, 255, 0.9)';
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 13, 0, Math.PI * 2);
  ctx.fill();

  // Penalty boxes & arcs
  ctx.strokeStyle = 'rgba(232, 248, 255, 0.78)';
  ctx.lineWidth = 6;
  ctx.strokeRect(w * 0.24, 26, w * 0.52, 168);
  ctx.strokeRect(w * 0.24, h - 194, w * 0.52, 168);
  ctx.strokeRect(w * 0.36, 26, w * 0.28, 72);
  ctx.strokeRect(w * 0.36, h - 98, w * 0.28, 72);

  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(w / 2, 194, 68, 0, Math.PI, false);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w / 2, h - 194, 68, Math.PI, 0, false);
  ctx.stroke();

  const colorMap = new THREE.CanvasTexture(c);
  colorMap.anisotropy = 8;
  colorMap.colorSpace = THREE.SRGBColorSpace;

  // Grass bump map
  const bc = document.createElement('canvas');
  bc.width = 512; bc.height = 512;
  const bctx = bc.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 20000; i++) {
    const v = 90 + Math.floor(Math.random() * 80);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(6, 8);

  return { colorMap, bumpMap };
}

function makeHexWallTexture() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(0, 0, s, s);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 2.4;

  const r = 32;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);
  for (let row = -1; row < s / dy + 2; row++) {
    for (let col = -1; col < s / dx + 2; col++) {
      const cx = col * dx;
      const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 2.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawRJEmblem(ctx, cx, cy, scale, emissiveOnly) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Dark hex/pentagon backdrop behind the emblem so RJ pops cleanly
  if (!emissiveOnly) {
    ctx.fillStyle = '#0f141e';
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (Math.PI * 2 * k) / 5;
      const px = Math.cos(a) * 102;
      const py = Math.sin(a) * 92;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#00e5ff';
    ctx.stroke();

    // Subtle pebbled dot grain inside pentagon
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 160; i++) {
      ctx.fillRect((Math.random() - 0.5) * 130, (Math.random() - 0.5) * 115, 2, 2);
    }
  } else {
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (Math.PI * 2 * k) / 5;
      const px = Math.cos(a) * 102;
      const py = Math.sin(a) * 92;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#00e5ff';
    ctx.stroke();
  }

  // Sweeping electric cyan -> purple swoosh arc around RJ
  const swooshGrad = ctx.createLinearGradient(-95, 45, 95, -45);
  swooshGrad.addColorStop(0, '#00e5ff');
  swooshGrad.addColorStop(0.55, '#3b82f6');
  swooshGrad.addColorStop(1, '#c026d3');
  ctx.strokeStyle = swooshGrad;
  ctx.lineWidth = emissiveOnly ? 9 : 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(0, 8, 86, 30, -0.32, 0.25, Math.PI * 1.12);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 6, 84, 28, -0.32, Math.PI * 1.38, Math.PI * 2.08);
  ctx.stroke();

  // Glowing cyan Crown directly above RJ
  ctx.fillStyle = '#00e5ff';
  ctx.beginPath();
  ctx.moveTo(-26, -34);
  ctx.lineTo(-32, -56);
  ctx.lineTo(-12, -45);
  ctx.lineTo(0, -64);
  ctx.lineTo(12, -45);
  ctx.lineTo(32, -56);
  ctx.lineTo(26, -34);
  ctx.closePath();
  ctx.fill();
  // Crown jewels
  ctx.beginPath(); ctx.arc(-32, -58, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(0, -66, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(32, -58, 3.5, 0, Math.PI * 2); ctx.fill();

  // Bold metallic italic "RJ" lettering
  if (!emissiveOnly) {
    ctx.font = 'italic 900 76px system-ui, -apple-system, Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#0284c7';
    ctx.strokeText('RJ', 0, 8);
    const txtGrad = ctx.createLinearGradient(0, -32, 0, 42);
    txtGrad.addColorStop(0, '#ffffff');
    txtGrad.addColorStop(0.55, '#e2e8f0');
    txtGrad.addColorStop(1, '#93c5fd');
    ctx.fillStyle = txtGrad;
    ctx.fillText('RJ', 0, 8);
  } else {
    ctx.font = 'italic 900 76px system-ui, -apple-system, Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#38bdf8';
    ctx.strokeText('RJ', 0, 8);
  }

  ctx.restore();
}

function makeBallTextures() {
  const w = 1024, h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');

  const bumpC = document.createElement('canvas');
  bumpC.width = w; bumpC.height = h;
  const bctx = bumpC.getContext('2d');

  const ec = document.createElement('canvas');
  ec.width = w; ec.height = h;
  const ectx = ec.getContext('2d');

  // Crisp off-white scuffed soccer leather base
  ctx.fillStyle = '#edf2f7';
  ctx.fillRect(0, 0, w, h);
  bctx.fillStyle = '#e0e0e0';
  bctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  // Subtle leather grain + match scuffs
  for (let i = 0; i < 4500; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(15,23,42,0.035)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 4, 1.5);
  }

  // Hexagonal soccer paneling with alternating dark pebbled pentagon-style panels & cyan-purple glowing seams
  const r = 56;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);
  const seamGrad = ctx.createLinearGradient(0, 0, w, h);
  seamGrad.addColorStop(0, '#00e5ff');
  seamGrad.addColorStop(0.35, '#2563eb');
  seamGrad.addColorStop(0.65, '#a855f7');
  seamGrad.addColorStop(1, '#00e5ff');

  for (let row = -1; row < h / dy + 2; row++) {
    for (let col = -1; col < w / dx + 2; col++) {
      const cx = col * dx;
      const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
      const isDark = (row + col) % 3 === 0;

      const tracePoly = (target) => {
        target.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k;
          const px = cx + Math.cos(a) * r;
          const py = cy + Math.sin(a) * r;
          if (k === 0) target.moveTo(px, py);
          else target.lineTo(px, py);
        }
        target.closePath();
      };

      if (isDark) {
        tracePoly(ctx);
        ctx.fillStyle = '#151b26';
        ctx.fill();
        // Pebbled carbon texture on dark panels
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        for (let p = 0; p < 18; p++) {
          ctx.fillRect(cx + (Math.random() - 0.5) * r * 1.1, cy + (Math.random() - 0.5) * r * 1.0, 2, 2);
        }
      }

      // Recessed dark groove + glowing neon inner seam
      tracePoly(ctx);
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#090d16';
      ctx.stroke();

      tracePoly(ctx);
      ctx.lineWidth = 3;
      ctx.strokeStyle = seamGrad;
      ctx.stroke();

      tracePoly(bctx);
      bctx.lineWidth = 10;
      bctx.strokeStyle = '#202020';
      bctx.stroke();

      tracePoly(ectx);
      ectx.lineWidth = 3.2;
      ectx.strokeStyle = isDark ? '#00e5ff' : '#3b82f6';
      ectx.stroke();
    }
  }

  // Subtle dark polar caps with glowing cyan rim
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, w, 34);
  ctx.fillRect(0, h - 34, w, 34);
  ectx.fillStyle = '#00e5ff';
  ectx.fillRect(0, 32, w, 5);
  ectx.fillRect(0, h - 37, w, 5);

  // Two prominent RJ Crown logo emblems on opposite faces of the ball!
  drawRJEmblem(ctx, w * 0.25, h * 0.5, 1.05, false);
  drawRJEmblem(ctx, w * 0.75, h * 0.5, 1.05, false);
  drawRJEmblem(ectx, w * 0.25, h * 0.5, 1.05, true);
  drawRJEmblem(ectx, w * 0.75, h * 0.5, 1.05, true);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bumpMap = new THREE.CanvasTexture(bumpC);
  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap, emissiveMap };
}

function makeNetTexture(colorHex) {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 3.5;
  for (let i = -s; i <= s * 2; i += 22) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + s, s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i + s, 0); ctx.lineTo(i, s); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRibbonBannerTexture() {
  const w = 1024, h = 96;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');

  // Sleek dark metallic LED backing with bright cyan top/bottom trim
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0b1e48');
  bg.addColorStop(0.5, '#071430');
  bg.addColorStop(1, '#0b1e48');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(0, 0, w, 4);
  ctx.fillRect(0, h - 4, w, 4);

  // Glowing electric cyan directional chevron arrows (>>>)
  const drawChevron = (cx, col) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx - 18, 16);
    ctx.lineTo(cx + 8, 16);
    ctx.lineTo(cx + 28, h / 2);
    ctx.lineTo(cx + 8, h - 16);
    ctx.lineTo(cx - 18, h - 16);
    ctx.lineTo(cx + 2, h / 2);
    ctx.closePath();
    ctx.fill();
  };

  for (let x = 32; x < w; x += 256) {
    drawChevron(x, '#00b4ff');
    drawChevron(x + 42, '#00e5ff');
    drawChevron(x + 84, '#38bdf8');
    // Subtle orange energy accent pulse between chevron groups
    ctx.fillStyle = 'rgba(255, 136, 28, 0.88)';
    ctx.beginPath();
    ctx.moveTo(x + 150, 14);
    ctx.lineTo(x + 198, 14);
    ctx.lineTo(x + 184, h - 14);
    ctx.lineTo(x + 136, h - 14);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeJumbotronTexture() {
  const w = 1024, h = 384;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');

  // Deep electric esports blue gradient
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#0b1e54');
  bg.addColorStop(0.5, '#0c2e82');
  bg.addColorStop(1, '#081845');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Diagonal neon slash beams
  ctx.fillStyle = 'rgba(0, 212, 255, 0.34)';
  ctx.beginPath();
  ctx.moveTo(150, 0); ctx.lineTo(250, 0); ctx.lineTo(130, h); ctx.lineTo(30, h);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(w - 250, 0); ctx.lineTo(w - 150, 0); ctx.lineTo(w - 30, h); ctx.lineTo(w - 130, h);
  ctx.closePath(); ctx.fill();

  ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.beginPath();
  ctx.moveTo(w * 0.28, 0); ctx.lineTo(w * 0.72, 0); ctx.lineTo(w * 0.60, h); ctx.lineTo(w * 0.40, h);
  ctx.closePath(); ctx.fill();

  // Outer glowing border trim
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // Gold Crown Emblem
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 74, 152);
  ctx.lineTo(w / 2 - 90, 74);
  ctx.lineTo(w / 2 - 36, 114);
  ctx.lineTo(w / 2, 54);
  ctx.lineTo(w / 2 + 36, 114);
  ctx.lineTo(w / 2 + 90, 74);
  ctx.lineTo(w / 2 + 74, 152);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(w / 2 - 70, 158, 140, 14);

  // Giant bold italic RJ wordmark
  ctx.font = 'italic 900 176px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#0ea5e9';
  ctx.strokeText('RJ', w / 2, 272);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('RJ', w / 2, 272);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSideBannerTexture(isRight) {
  const w = 1024, h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, w, 0);
  if (isRight) {
    bg.addColorStop(0, '#0b2566');
    bg.addColorStop(0.62, '#133180');
    bg.addColorStop(1, '#ea580c');
  } else {
    bg.addColorStop(0, '#0284c7');
    bg.addColorStop(0.45, '#1d4ed8');
    bg.addColorStop(1, '#081845');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Bold geometric stripes
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.moveTo(140, 0); ctx.lineTo(260, 0); ctx.lineTo(180, h); ctx.lineTo(60, h);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = isRight ? 'rgba(251, 146, 60, 0.45)' : 'rgba(0, 229, 255, 0.42)';
  ctx.beginPath();
  ctx.moveTo(w - 180, 0); ctx.lineTo(w - 100, 0); ctx.lineTo(w - 180, h); ctx.lineTo(w - 260, h);
  ctx.closePath(); ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  if (isRight) {
    ctx.font = 'italic 900 84px system-ui, sans-serif';
    ctx.fillText('RJ', w / 2, 92);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('ARENA', w / 2, 174);
  } else {
    ctx.font = 'italic 900 92px system-ui, sans-serif';
    ctx.fillText('PLAY', w / 2, 90);
    ctx.fillText('BIGGER', w / 2, 176);
  }

  ctx.strokeStyle = isRight ? '#fb923c' : '#38bdf8';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildStadiumEnvironmentMap(renderer) {
  // Bright sunny sky reflection environment map
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#9ad4ff');

  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const topRing = new THREE.Mesh(new THREE.RingGeometry(12, 16, 32), ringMat);
  topRing.rotation.x = Math.PI / 2;
  topRing.position.y = 18;
  envScene.add(topRing);

  const bPanel = new THREE.Mesh(new THREE.PlaneGeometry(36, 12), new THREE.MeshBasicMaterial({ color: '#38bdf8', side: THREE.DoubleSide }));
  bPanel.position.set(0, 5, -24);
  envScene.add(bPanel);

  const oPanel = new THREE.Mesh(new THREE.PlaneGeometry(36, 12), new THREE.MeshBasicMaterial({ color: '#fb923c', side: THREE.DoubleSide }));
  oPanel.position.set(0, 5, 24);
  envScene.add(oPanel);

  const gFloor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: '#2ea853' }));
  gFloor.rotation.x = -Math.PI / 2;
  gFloor.position.y = -4;
  envScene.add(gFloor);

  const envRT = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return envRT.texture;
}

export function createStadiumScene(canvas) {
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1 : 1.25));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = isMobile ? THREE.BasicShadowMap : THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b8e2ff');
  scene.fog = new THREE.FogExp2('#cfeaff', 0.0022);

  // Crisp PMREM reflections for cars, metallic ball & arena chrome
  scene.environment = buildStadiumEnvironmentMap(renderer);

  const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.3, 480);

  // Optional half-res UnrealBloom (OFF by default for silky 60+ FPS on laptops/phones; toggleable!)
  let bloomEnabled = false;
  let composer = null;
  let bloomPass = null;
  function ensureBloom() {
    if (composer) return true;
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(window.innerWidth / 2)), Math.max(1, Math.floor(window.innerHeight / 2))),
        0.38,
        0.35,
        0.88,
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
      return true;
    } catch {
      composer = null;
      return false;
    }
  }

  // --- Bright Daytime Sky Dome + Sun ---
  const skyGeo = new THREE.SphereGeometry(240, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#2580e8') },
      midColor: { value: new THREE.Color('#74c2ff') },
      horizonColor: { value: new THREE.Color('#e8f6ff') },
      glowColor: { value: new THREE.Color('#fff5c0') },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 glowColor;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.30, h));
        col = mix(col, topColor, smoothstep(0.25, 0.88, h));
        vec3 sunDir = normalize(vec3(0.38, 0.58, 0.42));
        float sunAmt = max(0.0, dot(dir, sunDir));
        col += glowColor * pow(sunAmt, 14.0) * 0.45;
        col += vec3(1.0, 0.98, 0.9) * pow(sunAmt, 180.0) * 1.1;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // Soft fluffy white daytime clouds
  const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.72 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = 135 + Math.random() * 40;
    const cloud = new THREE.Mesh(new THREE.BoxGeometry(18 + Math.random() * 14, 4 + Math.random() * 3, 10 + Math.random() * 8), cloudMat);
    cloud.position.set(Math.cos(a) * r, 55 + Math.random() * 24, Math.sin(a) * r);
    cloud.lookAt(0, cloud.position.y, 0);
    scene.add(cloud);
  }

  // Light airy distant skyline
  const skylineMat = new THREE.MeshBasicMaterial({ color: '#b4d4ee' });
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const bw = 9 + Math.random() * 14;
    const bh = 16 + Math.random() * 32;
    const r = 128 + Math.random() * 16;
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw * 0.7), skylineMat);
    b.position.set(Math.cos(a) * r, bh / 2 - 4, Math.sin(a) * r);
    b.lookAt(0, bh / 2 - 4, 0);
    scene.add(b);
  }

  // --- Bright Daytime Lighting Rig ---
  const hemi = new THREE.HemisphereLight('#e8f6ff', '#3d9950', 1.75);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#fff8e8', 2.2);
  sun.position.set(32, 62, 24);
  sun.castShadow = true;
  const shadowRes = isMobile ? 512 : 1024;
  sun.shadow.mapSize.set(shadowRes, shadowRes);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 165;
  sun.shadow.camera.left = -52;
  sun.shadow.camera.right = 52;
  sun.shadow.camera.top = 56;
  sun.shadow.camera.bottom = -56;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // Subtle rim lights matching each end zone
  const blueLight = new THREE.PointLight('#38bdf8', 35, 58, 1.3);
  blueLight.position.set(0, 7.5, -ARENA.halfLength + 1);
  scene.add(blueLight);

  const orangeLight = new THREE.PointLight('#fb923c', 35, 58, 1.3);
  orangeLight.position.set(0, 7.5, ARENA.halfLength - 1);
  scene.add(orangeLight);

  // Goal explosion flash light (bursts brightly on goals!)
  const flashLight = new THREE.PointLight('#ffffff', 0, 120, 1.1);
  scene.add(flashLight);
  let flashIntensity = 0;

  // --- Pitch Floor (color + bump detail) ---
  const { halfWidth: HW, halfLength: HL, height: H, goalHalfWidth: GW, goalHeight: GH, goalDepth: GD, cornerBevel: CB } = ARENA;
  const pitchTex = makePitchTextures();
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(HW * 2, HL * 2),
    new THREE.MeshStandardMaterial({
      map: pitchTex.colorMap,
      bumpMap: pitchTex.bumpMap,
      bumpScale: 0.06,
      roughness: 0.78,
      metalness: 0.02,
    }),
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;
  scene.add(pitch);

  // Bright light concrete outer stadium apron
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(320, 320),
    new THREE.MeshStandardMaterial({ color: '#d7e2ec', roughness: 0.9, metalness: 0.05 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.08;
  scene.add(apron);

  // Glowing side neon floor edge rails (blue on -Z half, orange on +Z half)
  // Curved ramp skirts removed so visual wall boundaries exactly match ground-only car physics!
  const addEdgeRail = (x, z, len, colorHex) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.16, len),
      new THREE.MeshBasicMaterial({ color: colorHex }),
    );
    m.position.set(x, 0.12, z);
    scene.add(m);
  };
  const halfSideLen = HL - CB;
  addEdgeRail(-HW + 0.15, -halfSideLen / 2, halfSideLen, '#00d4ff');
  addEdgeRail(HW - 0.15, -halfSideLen / 2, halfSideLen, '#00d4ff');
  addEdgeRail(-HW + 0.15, halfSideLen / 2, halfSideLen, '#ff8524');
  addEdgeRail(HW - 0.15, halfSideLen / 2, halfSideLen, '#ff8524');

  // --- Translucent Hex Arena Walls ---
  const hexTex = makeHexWallTexture();
  const wallMat = new THREE.MeshStandardMaterial({
    map: hexTex,
    color: '#e0f2fe',
    transparent: true,
    opacity: 0.22,
    roughness: 0.12,
    metalness: 0.15,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const addWall = (w, h, x, y, z, rotY) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    scene.add(m);
    return m;
  };
  addWall((HL - CB) * 2, H, -HW, H / 2, 0, Math.PI / 2);
  addWall((HL - CB) * 2, H, HW, H / 2, 0, -Math.PI / 2);

  const buildEndWall = (signZ, trimColor) => {
    const z = signZ * HL;
    const rotY = signZ > 0 ? Math.PI : 0;
    const sideW = HW - CB - GW;
    if (sideW > 0) {
      addWall(sideW, H, -(GW + sideW / 2), H / 2, z, rotY);
      addWall(sideW, H, GW + sideW / 2, H / 2, z, rotY);
    }
    addWall(GW * 2, H - GH, 0, GH + (H - GH) / 2, z, rotY);

    // Bright bloom-ready neon top & lower end wall trims
    const bandMat = new THREE.MeshBasicMaterial({ color: trimColor });
    const topBand = new THREE.Mesh(new THREE.BoxGeometry((HW - CB) * 2, 0.42, 0.42), bandMat);
    topBand.position.set(0, H - 0.2, z);
    scene.add(topBand);

    const lowBandL = new THREE.Mesh(new THREE.BoxGeometry(sideW, 0.28, 0.28), bandMat);
    lowBandL.position.set(-(GW + sideW / 2), 0.2, z);
    scene.add(lowBandL);
    const lowBandR = lowBandL.clone();
    lowBandR.position.x = GW + sideW / 2;
    scene.add(lowBandR);
  };
  buildEndWall(-1, '#00e5ff');
  buildEndWall(1, '#ff8822');

  // 4 Diagonal corner bevel walls & metallic corner stanchions
  const bevelLen = CB * Math.SQRT2;
  const corners = [
    { x: -HW + CB / 2, z: -HL + CB / 2, rot: Math.PI * 0.25 },
    { x: HW - CB / 2, z: -HL + CB / 2, rot: -Math.PI * 0.25 },
    { x: -HW + CB / 2, z: HL - CB / 2, rot: Math.PI * 0.75 },
    { x: HW - CB / 2, z: HL - CB / 2, rot: -Math.PI * 0.75 },
  ];
  for (const c of corners) {
    addWall(bevelLen, H, c.x, H / 2, c.z, c.rot);
  }

  // Bright white-steel ceiling structural arches
  const girderMat = new THREE.MeshStandardMaterial({ color: '#eef4fa', metalness: 0.45, roughness: 0.35 });
  const neonArchMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.28 });
  for (let z = -HL + 10; z <= HL - 10; z += 15) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(HW * 1.92, 0.28, 0.42), girderMat);
    beam.position.set(0, H + 0.14, z);
    scene.add(beam);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(HW * 1.5, 0.08, 0.16), neonArchMat);
    strip.position.set(0, H - 0.02, z);
    scene.add(strip);
  }

  // --- Illuminated Goal Cages ---
  const goalFieldMaterials = [];
  const buildGoal = (signZ, colorHex, accentHex) => {
    const g = new THREE.Group();
    const zMouth = signZ * HL;
    const zMid = zMouth + signZ * (GD / 2);

    const floorMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.3,
    });
    const gFloor = new THREE.Mesh(new THREE.PlaneGeometry(GW * 2, GD), floorMat);
    gFloor.rotation.x = -Math.PI / 2;
    gFloor.position.set(0, 0.03, zMid);
    g.add(gFloor);

    // Bright bloom goal line
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(GW * 2, 0.46),
      new THREE.MeshBasicMaterial({ color: accentHex }),
    );
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.05, zMouth);
    g.add(line);

    // Glowing tubular posts & crossbar
    const postMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: colorHex,
      emissiveIntensity: 1.5,
      metalness: 0.5,
      roughness: 0.15,
    });
    const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, GH, 14), postMat);
    postL.position.set(-GW, GH / 2, zMouth);
    g.add(postL);
    const postR = postL.clone();
    postR.position.x = GW;
    g.add(postR);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, GW * 2 + 0.6, 14), postMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, GH, zMouth);
    g.add(bar);

    // Subtle shimmering energy curtain across goal mouth
    const fieldMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    goalFieldMaterials.push(fieldMat);
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(GW * 2, GH), fieldMat);
    curtain.position.set(0, GH / 2, zMouth);
    g.add(curtain);

    // Diagonal illuminated diamond net
    const netMat = new THREE.MeshBasicMaterial({
      map: makeNetTexture(accentHex),
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(GW * 2, GH), netMat);
    back.position.set(0, GH / 2, zMouth + signZ * GD);
    g.add(back);
    const sideL = new THREE.Mesh(new THREE.PlaneGeometry(GD, GH), netMat);
    sideL.rotation.y = Math.PI / 2;
    sideL.position.set(-GW, GH / 2, zMid);
    g.add(sideL);
    const sideR = sideL.clone();
    sideR.position.x = GW;
    g.add(sideR);
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(GW * 2, GD), netMat);
    roof.rotation.x = Math.PI / 2;
    roof.position.set(0, GH, zMid);
    g.add(roof);

    scene.add(g);
  };
  buildGoal(-1, TEAM_COLORS[0].primary, TEAM_COLORS[0].accent);
  buildGoal(1, TEAM_COLORS[1].primary, TEAM_COLORS[1].accent);

  // --- Animated LED Perimeter Ribbon Boards ---
  const ribbonTex = makeRibbonBannerTexture();
  const ribbonMat = new THREE.MeshBasicMaterial({ map: ribbonTex });
  const addRibbon = (w, x, y, z, rotY) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.55), ribbonMat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    scene.add(m);
  };
  addRibbon(88, -HW - 6.2, 6.2, 0, Math.PI / 2);
  addRibbon(88, HW + 6.2, 6.2, 0, -Math.PI / 2);
  addRibbon(72, 0, 6.2, -HL - 8.8, 0);
  addRibbon(72, 0, 6.2, HL + 8.8, Math.PI);

  // --- Giant RJ Crown End-Zone Jumbotrons & Side Billboards ---
  const jumboTex = makeJumbotronTexture();
  const jumboFrameMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.6, roughness: 0.35 });
  const jumboScreenMat = new THREE.MeshBasicMaterial({ map: jumboTex });
  const addJumbotron = (z, rotY) => {
    const jg = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(27, 10.6, 1.4), jumboFrameMat);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(25.2, 9.2), jumboScreenMat);
    screen.position.z = 0.74;
    jg.add(frame, screen);
    jg.position.set(0, 17.8, z);
    jg.rotation.y = rotY;
    scene.add(jg);
  };
  addJumbotron(-HL - 14.5, 0);
  addJumbotron(HL + 14.5, Math.PI);

  const leftBannerMat = new THREE.MeshBasicMaterial({ map: makeSideBannerTexture(false) });
  const rightBannerMat = new THREE.MeshBasicMaterial({ map: makeSideBannerTexture(true) });
  const sbLeft = new THREE.Mesh(new THREE.PlaneGeometry(34, 8.2), leftBannerMat);
  sbLeft.position.set(-HW - 11.5, 16.5, 0);
  sbLeft.rotation.y = Math.PI / 2;
  scene.add(sbLeft);
  const sbRight = new THREE.Mesh(new THREE.PlaneGeometry(34, 8.2), rightBannerMat);
  sbRight.position.set(HW + 11.5, 16.5, 0);
  sbRight.rotation.y = -Math.PI / 2;
  scene.add(sbRight);

  // --- Subtle Distant Daytime City Skyline Silhouettes ---
  const citySkylineMat = new THREE.MeshBasicMaterial({ color: '#5c8ec4', transparent: true, opacity: 0.42 });
  const towerDefs = [
    [-42, -96, 9, 44], [-22, -104, 11, 56], [28, -98, 8, 48], [46, -94, 10, 38],
    [-44, 96, 10, 42], [-20, 104, 9, 54], [26, 100, 11, 46], [48, 94, 8, 36],
  ];
  for (const [bx, bz, bw, bh] of towerDefs) {
    const bld = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw * 0.8), citySkylineMat);
    bld.position.set(bx, bh / 2 - 4, bz);
    scene.add(bld);
  }

  // --- Gently Drifting Stadium Blimp ---
  const blimp = new THREE.Group();
  const blimpHullMat = new THREE.MeshStandardMaterial({ color: '#2b4b80', metalness: 0.35, roughness: 0.45 });
  const blimpHull = new THREE.Mesh(new THREE.SphereGeometry(4.2, 16, 12), blimpHullMat);
  blimpHull.scale.set(2.4, 0.88, 0.88);
  const blimpPod = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.3, 1.5), blimpHullMat);
  blimpPod.position.y = -3.5;
  const blimpStripe = new THREE.Mesh(
    new THREE.TorusGeometry(3.55, 0.22, 6, 18),
    new THREE.MeshBasicMaterial({ color: '#00e5ff' }),
  );
  blimpStripe.rotation.y = Math.PI / 2;
  blimpStripe.position.x = -1.2;
  blimp.add(blimpHull, blimpPod, blimpStripe);
  blimp.position.set(42, 46, -68);
  scene.add(blimp);

  // --- Clean Daytime Stadium Light Towers (no dark night cones!) ---
  const towerPositions = [
    [-46, -52], [46, -52], [-46, 52], [46, 52], [-46, 0], [46, 0],
  ];
  for (const [tx, tz] of towerPositions) {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.8, 36, 8),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.45, roughness: 0.35 }),
    );
    pole.position.set(tx, 18, tz);
    scene.add(pole);

    const lampHead = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 2.5, 1.3),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
    );
    lampHead.position.set(tx, 35.5, tz);
    lampHead.lookAt(0, 0, 0);
    scene.add(lampHead);
  }

  // --- Bright Architectural Grandstands + Colorful Crowd ---
  const standMat = new THREE.MeshStandardMaterial({ color: '#dce6f0', roughness: 0.78, metalness: 0.08 });
  const addStand = (w, h, d, x, y, z) => {
    const s = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), standMat);
    s.position.set(x, y, z);
    scene.add(s);
  };
  addStand(12, 13, 94, -HW - 12.5, 5.5, 0);
  addStand(12, 13, 94, HW + 12.5, 5.5, 0);
  addStand(82, 13, 12, 0, 5.5, -HL - 15);
  addStand(82, 13, 12, 0, 5.5, HL + 15);

  const crowdGeo = new THREE.BufferGeometry();
  const cPos = [];
  const cCol = [];
  for (let i = 0; i < 950; i++) {
    const side = i % 4;
    let x = 0, y = 1.6 + Math.random() * 10.5, z = 0;
    if (side === 0) { x = -HW - 6.6 - (y * 0.25); z = (Math.random() - 0.5) * 88; }
    else if (side === 1) { x = HW + 6.6 + (y * 0.25); z = (Math.random() - 0.5) * 88; }
    else if (side === 2) { z = -HL - 9.2 - (y * 0.2); x = (Math.random() - 0.5) * 74; }
    else { z = HL + 9.2 + (y * 0.2); x = (Math.random() - 0.5) * 74; }
    cPos.push(x, y, z);
    const col = new THREE.Color(
      z < 0
        ? (Math.random() < 0.72 ? '#38bdf8' : '#e0f2fe')
        : (Math.random() < 0.72 ? '#fb923c' : '#fde047'),
    );
    cCol.push(col.r, col.g, col.b);
  }
  crowdGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
  crowdGeo.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
  const crowdPts = new THREE.Points(
    crowdGeo,
    new THREE.PointsMaterial({ size: 0.78, vertexColors: true, transparent: true, opacity: 0.85 }),
  );
  scene.add(crowdPts);

  // --- Upgraded Holographic Boost Pads ---
  const padMeshes = [];
  for (const p of BOOST_PADS) {
    const group = new THREE.Group();
    group.position.set(p.x, 0.06, p.z);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(p.big ? 1.25 : 0.72, p.big ? 1.48 : 0.86, 0.16, 18),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.5, roughness: 0.35 }),
    );
    group.add(base);

    let orb = null;
    let pillar = null;
    let ring = null;
    if (p.big) {
      orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.68, 1),
        new THREE.MeshStandardMaterial({
          color: '#ffe066',
          emissive: '#ffaa00',
          emissiveIntensity: 1.9,
          metalness: 0.3,
          roughness: 0.1,
        }),
      );
      orb.position.y = 1.1;
      group.add(orb);

      ring = new THREE.Mesh(
        new THREE.RingGeometry(0.88, 1.18, 28),
        new THREE.MeshBasicMaterial({ color: '#ffbe0b', side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.1;
      group.add(ring);

      // Soft vertical holographic beam on full-boost pads
      pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.92, 4.2, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#ffbe0b',
          transparent: true,
          opacity: 0.14,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      pillar.position.y = 2.1;
      group.add(pillar);
    } else {
      orb = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.48, 0.12, 14),
        new THREE.MeshBasicMaterial({ color: '#ffcf33' }),
      );
      orb.position.y = 0.1;
      group.add(orb);
    }

    scene.add(group);
    padMeshes.push({ group, orb, pillar, ring, big: p.big });
  }

  // --- RJ Crown RJ Arena Soccer Ball + Orbiting Cyan Swirl Arcs ---
  const ballTex = makeBallTextures();
  const ballMat = new THREE.MeshStandardMaterial({
    map: ballTex.map,
    bumpMap: ballTex.bumpMap,
    bumpScale: 0.11,
    emissive: '#ffffff',
    emissiveMap: ballTex.emissiveMap,
    emissiveIntensity: 1.05,
    metalness: 0.25,
    roughness: 0.34,
  });
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_CFG.radius, 36, 26), ballMat);
  ballMesh.castShadow = true;
  ballMesh.receiveShadow = true;
  scene.add(ballMesh);

  // Sleek orbiting cyan energy swirl arcs around the ball (matches reference art!)
  const ballSwirlGroup = new THREE.Group();
  const swirlArcMat1 = new THREE.MeshBasicMaterial({
    color: '#00e5ff',
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const swirlArcMat2 = new THREE.MeshBasicMaterial({
    color: '#8b5cf6',
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const arc1 = new THREE.Mesh(new THREE.TorusGeometry(BALL_CFG.radius * 1.18, 0.055, 8, 36, Math.PI * 0.95), swirlArcMat1);
  arc1.rotation.set(0.45, 0.3, 0.35);
  const arc2 = new THREE.Mesh(new THREE.TorusGeometry(BALL_CFG.radius * 1.24, 0.045, 8, 36, Math.PI * 0.78), swirlArcMat2);
  arc2.rotation.set(-0.55, 2.2, -0.28);
  ballSwirlGroup.add(arc1, arc2);
  scene.add(ballSwirlGroup);

  // Subtle floor ground target ring + vertical height stem
  const indicatorGroup = new THREE.Group();
  const indRing = new THREE.Mesh(
    new THREE.RingGeometry(BALL_CFG.radius * 0.86, BALL_CFG.radius * 1.12, 36),
    new THREE.MeshBasicMaterial({ color: '#e0f7ff', side: THREE.DoubleSide, transparent: true, opacity: 0.55 }),
  );
  indRing.rotation.x = -Math.PI / 2;
  indRing.position.y = 0.06;
  indicatorGroup.add(indRing);

  const indDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.32, 16),
    new THREE.MeshBasicMaterial({ color: '#00e5ff', side: THREE.DoubleSide, transparent: true, opacity: 0.8 }),
  );
  indDot.rotation.x = -Math.PI / 2;
  indDot.position.y = 0.07;
  indicatorGroup.add(indDot);
  scene.add(indicatorGroup);

  const handleResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (composer) composer.setSize(w, h);
    if (bloomPass) bloomPass.resolution.set(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
  };
  window.addEventListener('resize', handleResize);

  return {
    renderer,
    scene,
    camera,
    ballMesh,
    indicatorGroup,
    indRing,
    padMeshes,
    setBloom(enabled) {
      bloomEnabled = !!enabled && ensureBloom();
      return bloomEnabled;
    },
    isBloom: () => bloomEnabled,
    triggerGoalFlash(x, y, z, team) {
      flashLight.position.set(x, Math.max(4, y), z);
      flashLight.color.set(team === 0 ? '#00e5ff' : '#ff8c24');
      flashIntensity = 180;
    },
    render(time, dt) {
      // Animate ribbon LEDs & shimmering goal energy curtain
      ribbonTex.offset.x = (time * 0.08) % 1;
      // Gently drift stadium blimp across the skyline
      blimp.position.x = 36 + Math.sin(time * 0.07) * 28;
      blimp.position.y = 46 + Math.sin(time * 0.35) * 1.4;
      for (let i = 0; i < goalFieldMaterials.length; i++) {
        goalFieldMaterials[i].opacity = 0.055 + Math.sin(time * 2.8 + i * Math.PI) * 0.025;
      }
      // Subtle crowd camera-flash shimmer
      crowdPts.material.opacity = 0.78 + Math.sin(time * 5.2) * 0.09;

      // Sync & gently spin the glowing cyan/purple energy swirl arcs around the ball
      ballSwirlGroup.visible = ballMesh.visible;
      if (ballMesh.visible) {
        ballSwirlGroup.position.copy(ballMesh.position);
        ballSwirlGroup.rotation.y = time * 1.9;
        ballSwirlGroup.rotation.z = Math.sin(time * 1.2) * 0.35;
      }

      // Decay goal explosion flash light
      if (flashIntensity > 0.5) {
        flashLight.intensity = flashIntensity;
        flashIntensity *= Math.exp(-3.4 * dt);
      } else {
        flashLight.intensity = 0;
      }

      if (bloomEnabled && composer) composer.render();
      else renderer.render(scene, camera);
    },
    dispose() {
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
    },
    updatePads(padStates, time) {
      for (let i = 0; i < padMeshes.length; i++) {
        const pm = padMeshes[i];
        const available = padStates ? !!padStates[i] : true;
        pm.orb.visible = available;
        if (pm.pillar) pm.pillar.visible = available;
        if (pm.ring) pm.ring.material.opacity = available ? 0.85 : 0.16;
        if (available && pm.big) {
          pm.orb.rotation.y = time * 2.6;
          pm.orb.rotation.x = Math.sin(time * 1.8 + i) * 0.35;
          pm.orb.position.y = 1.08 + Math.sin(time * 3.8 + i) * 0.16;
        }
      }
    },
    updateBallIndicator(ballPos, visible) {
      indicatorGroup.visible = visible;
      if (!visible) return;
      indicatorGroup.position.set(ballPos.x, 0, ballPos.z);
      const heightFrac = Math.min(1, ballPos.y / 14);
      const s = 1 - heightFrac * 0.45;
      indRing.scale.set(s, s, 1);
      indRing.material.opacity = 0.25 + (1 - heightFrac) * 0.45;
    },
  };
}
