// Analytical arena collider with smooth floor-to-wall fillets, wall-to-ceiling fillets,
// corner bevels, and recessed goal pockets. Zero triangle mesh tunneling and silky wall rides!

import { ARENA, TEAM_BLUE, TEAM_ORANGE } from './constants.js';
import { clamp } from './math.js';

const {
  halfWidth: HW,
  halfLength: HL,
  height: H,
  goalHalfWidth: GW,
  goalHeight: GH,
  goalDepth: GD,
  cornerBevel: CB,
  floorFillet: FR,
  ceilingFillet: CR,
} = ARENA;

// Goal mouth opening check (used both for collision and scoring)
export function isInGoalMouthX(x, margin = 0) {
  return Math.abs(x) < GW - margin;
}

export function isInGoalMouthY(y, margin = 0) {
  return y < GH - margin;
}

// Check if ball center crossed a goal line completely -> returns scoring team index or -1.
// Blue (0) defends -Z and scores at +Z. Orange (1) defends +Z and scores at -Z.
export function checkGoalScored(pos, ballRadius) {
  if (Math.abs(pos.x) > GW) return -1;
  if (pos.y > GH) return -1;
  // Wait until more than 90% of the ball is past the goal line
  const threshold = HL + ballRadius * 0.85;
  if (pos.z > threshold) return TEAM_BLUE;
  if (pos.z < -threshold) return TEAM_ORANGE;
  return -1;
}

// Given a 2D point (x, z) inside the arena footprint (ignoring goal recess),
// resolve against the rounded octagonal wall boundary (4 walls + 4 diagonal corner bevels).
// Returns array of constraint hits: { nx, ny, nz, pen } where (nx, ny, nz) points INTO the arena.
function pushWallAndCornerConstraints(hits, x, y, z, radius, filletR, isFloorZone) {
  // Check if point is inside the goal mouth recess (so end walls open cleanly)
  const insideGoalX = Math.abs(x) < GW - radius * 0.35;
  const insideGoalY = y < GH - radius * 0.35;
  const inGoalOpening = insideGoalX && insideGoalY && Math.abs(z) > HL - Math.max(filletR, radius) - 0.5;

  // Signed inward distance to the horizontal octagonal boundary (ignoring fillet first)
  // Helper: evaluate a half-space plane (nx*x + nz*z >= d) -> inward signed dist = nx*x + nz*z - d
  const cornerDist = (HW + HL - CB) * Math.SQRT1_2;

  const planes = [
    { nx: 1, nz: 0, dist: x + HW },                                 // -X wall
    { nx: -1, nz: 0, dist: HW - x },                                // +X wall
    { nx: 0, nz: 1, dist: z + HL, goalSide: -1 },                   // -Z wall
    { nx: 0, nz: -1, dist: HL - z, goalSide: 1 },                   // +Z wall
    { nx: Math.SQRT1_2, nz: Math.SQRT1_2, dist: (x + z) * Math.SQRT1_2 + cornerDist },     // -X, -Z
    { nx: -Math.SQRT1_2, nz: Math.SQRT1_2, dist: (-x + z) * Math.SQRT1_2 + cornerDist },   // +X, -Z
    { nx: Math.SQRT1_2, nz: -Math.SQRT1_2, dist: (x - z) * Math.SQRT1_2 + cornerDist },    // -X, +Z
    { nx: -Math.SQRT1_2, nz: -Math.SQRT1_2, dist: (-x - z) * Math.SQRT1_2 + cornerDist },  // +X, +Z
  ];

  for (const p of planes) {
    // Allow passage straight through the goal mouth
    if (p.goalSide !== undefined && inGoalOpening && Math.sign(z) === p.goalSide) {
      continue;
    }

    // Apply smooth floor/ceiling fillet curve when near the end wall (outside goal opening)
    const canFillet = !(p.goalSide !== undefined && insideGoalX && y < GH + filletR);
    if (canFillet && filletR > 0) {
      if (isFloorZone && y < filletR && p.dist < filletR) {
        const dx = filletR - p.dist;
        const dy = filletR - y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 1e-6) {
          const pen = d - (filletR - radius);
          if (pen > 0) {
            const inv = 1 / d;
            hits.push({
              nx: p.nx * (dx * inv),
              ny: dy * inv,
              nz: p.nz * (dx * inv),
              pen,
              isFloor: false,
            });
          }
          continue;
        }
      }
      if (!isFloorZone && y > H - filletR && p.dist < filletR) {
        const dx = filletR - p.dist;
        const dy = y - (H - filletR);
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 1e-6) {
          const pen = d - (filletR - radius);
          if (pen > 0) {
            const inv = 1 / d;
            hits.push({
              nx: p.nx * (dx * inv),
              ny: -dy * inv,
              nz: p.nz * (dx * inv),
              pen,
              isFloor: false,
            });
          }
          continue;
        }
      }
    }

    // Straight vertical wall segment
    const pen = radius - p.dist;
    if (pen > 0) {
      hits.push({ nx: p.nx, ny: 0, nz: p.nz, pen, isFloor: false });
    }
  }
}

// Compute all active contact constraints between a sphere of given `radius` at `pos` and the arena.
// Set `allowWallCurve = false` for ground-only car physics so cars hit flat vertical walls
// instead of climbing up curved floor-to-wall fillets onto the ceiling.
export function getArenaContacts(pos, radius, allowWallCurve = true) {
  const hits = [];
  const x = pos.x, y = pos.y, z = pos.z;
  const wallR = allowWallCurve ? radius : Math.max(radius, 0.85);

  // Floor (always present, including inside goal pocket)
  if (y < radius) {
    hits.push({ nx: 0, ny: 1, nz: 0, pen: radius - y, isFloor: true });
  }

  // Inside goal pocket?
  if (Math.abs(z) > HL + radius * 0.25) {
    const signZ = z >= 0 ? 1 : -1;
    // Goal pocket side walls
    if (x < -GW + wallR) hits.push({ nx: 1, ny: 0, nz: 0, pen: (-GW + wallR) - x, isFloor: false });
    if (x > GW - wallR) hits.push({ nx: -1, ny: 0, nz: 0, pen: x - (GW - wallR), isFloor: false });
    // Goal pocket ceiling
    if (y > GH - radius) hits.push({ nx: 0, ny: -1, nz: 0, pen: y - (GH - radius), isFloor: false });
    // Goal pocket back wall
    const maxZ = HL + GD - wallR;
    if (Math.abs(z) > maxZ) {
      hits.push({ nx: 0, ny: 0, nz: -signZ, pen: Math.abs(z) - maxZ, isFloor: false });
    }
    return hits;
  }

  // Goalposts & crossbar rounding right at the goal mouth (z near ±HL)
  if (Math.abs(x) < GW + radius + 0.5 && y < GH + radius + 0.5) {
    for (const sZ of [-1, 1]) {
      const gz = sZ * HL;
      const dz = z - gz;
      if (Math.abs(dz) > radius + 0.6) continue;
      // Left and right posts
      if (y < GH) {
        for (const sX of [-1, 1]) {
          const px = sX * GW;
          const dx = x - px;
          const dSq = dx * dx + dz * dz;
          // Only push from post edge when sphere is overlapping post
          if (Math.abs(x) > GW - radius && dSq < radius * radius && dSq > 1e-8) {
            const d = Math.sqrt(dSq);
            hits.push({ nx: dx / d, ny: 0, nz: dz / d, pen: radius - d, isFloor: false });
          }
        }
      }
      // Crossbar
      if (Math.abs(x) < GW + radius) {
        const dy = y - GH;
        const dSq = dy * dy + dz * dz;
        if (y > GH - radius && dSq < radius * radius && dSq > 1e-8) {
          const d = Math.sqrt(dSq);
          hits.push({ nx: 0, ny: dy / d, nz: dz / d, pen: radius - d, isFloor: false });
        }
      }
    }
  }

  // Ceiling (inside main arena)
  if (y > H - radius) {
    hits.push({ nx: 0, ny: -1, nz: 0, pen: y - (H - radius), isFloor: false });
  }

  // Walls, corners, floor fillet, ceiling fillet (flat vertical walls when allowWallCurve is false)
  if (!allowWallCurve) {
    pushWallAndCornerConstraints(hits, x, y, z, wallR, 0, true);
  } else if (y < H * 0.5) {
    pushWallAndCornerConstraints(hits, x, y, z, radius, FR, true);
  } else {
    pushWallAndCornerConstraints(hits, x, y, z, radius, CR, false);
  }

  return hits;
}

// Ray/probe along car's own -Up direction to find nearest arena surface for grounding & wall-sticking.
// Returns { normal: {x,y,z}, dist } or null if beyond maxDist.
export function probeArenaSurface(pos, dir, maxDist) {
  const step = 0.18;
  const minR = 0.25;
  const p = { x: pos.x, y: pos.y, z: pos.z };
  for (let d = 0.05; d <= maxDist; d += step) {
    p.x = pos.x + dir.x * d;
    p.y = pos.y + dir.y * d;
    p.z = pos.z + dir.z * d;
    const hits = getArenaContacts(p, minR);
    if (hits.length > 0) {
      // Average normals of deepest contact(s) for smooth corner transitions
      let nx = 0, ny = 0, nz = 0;
      let bestPen = -1;
      for (const h of hits) {
        if (h.pen > bestPen) bestPen = h.pen;
      }
      for (const h of hits) {
        if (h.pen >= bestPen - 0.12) {
          nx += h.nx;
          ny += h.ny;
          nz += h.nz;
        }
      }
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l > 1e-6) {
        return {
          normal: { x: nx / l, y: ny / l, z: nz / l },
          dist: Math.max(0, d - Math.max(0, bestPen - minR)),
        };
      }
    }
  }
  return null;
}

// Convenience: clamp a point strictly inside the playable arena with margin.
export function clampInsideArena(pos, margin = 1.5) {
  pos.x = clamp(pos.x, -HW + margin, HW - margin);
  pos.y = clamp(pos.y, margin, H - margin);
  pos.z = clamp(pos.z, -HL + margin, HL - margin);
  return pos;
}
