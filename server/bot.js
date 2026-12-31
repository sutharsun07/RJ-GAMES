// Smart Rocket Arena AI bot controller (for 1vBot, filling 2v2/3v3 teams, and quick solo testing).

import { ARENA, BOOST_PADS, TEAM_BLUE } from '../shared/constants.js';
import { clamp, dot, getCarBasis, len } from '../shared/math.js';

export function computeBotInput(car, ball, padStates, time, phase, difficulty = 'pro') {
  const inp = {
    throttle: 0,
    steer: 0,
    airPitch: 0,
    boost: false,
    jump: false,
    jumpPressed: false,
    powerslide: false,
    airRoll: false,
  };

  if (car.controlsLocked || phase === 'kickoff' || phase === 'lobby' || phase === 'ended') {
    return inp;
  }

  const isChill = difficulty === 'chill';

  // Attacking goal (+Z for blue, -Z for orange)
  const attackDir = car.team === TEAM_BLUE ? 1 : -1;
  const enemyGoalZ = attackDir * (ARENA.halfLength + 1.5);
  const ownGoalZ = -attackDir * ARENA.halfLength;

  // Balanced ball prediction: tough & purposeful without robotic perfection
  const distToBall = Math.hypot(ball.pos.x - car.pos.x, ball.pos.z - car.pos.z);
  const lead = clamp(distToBall / 33, 0.06, isChill ? 0.22 : 0.40);
  const bx = clamp(ball.pos.x + ball.vel.x * lead, -ARENA.halfWidth + 2, ARENA.halfWidth - 2);
  const bz = clamp(ball.pos.z + ball.vel.z * lead, -ARENA.halfLength + 2, ARENA.halfLength - 2);
  const by = Math.max(0, ball.pos.y + ball.vel.y * lead - 0.5 * 9.2 * lead * lead);

  // Subtle human-like aim variation (small on pro so shots stay dangerous)
  const wobbleSeed = car.id ? car.id.charCodeAt(car.id.length - 1) : 1;
  const wobbleX = Math.sin(time * 0.9 + wobbleSeed) * (isChill ? 1.9 : 0.75);

  // Direction from predicted ball toward enemy goal
  let gdx = -(bx + wobbleX);
  let gdz = enemyGoalZ - bz;
  const gdLen = Math.hypot(gdx, gdz) || 1;
  gdx /= gdLen;
  gdz /= gdLen;

  // Default target: slightly behind the ball relative to enemy goal (for clean forward shots!)
  const isKickoff = Math.hypot(ball.pos.x, ball.pos.z) < 2.2 && Math.hypot(ball.vel.x, ball.vel.z) < 1.5;
  let tx = bx;
  let tz = bz;

  if (!isKickoff) {
    // Check if car is already on the wrong side of the ball (closer to enemy goal than the ball)
    const carAheadOfBall = (car.pos.z - bz) * attackDir > 1.5;
    const ballNearOwnGoal = (bz - ownGoalZ) * attackDir < 20;
    const offset = carAheadOfBall ? 6.5 : clamp(distToBall * 0.25, 0.9, 3.6);

    tx = bx - gdx * offset;
    tz = bz - gdz * offset;

    if (carAheadOfBall && !ballNearOwnGoal) {
      // Loop around wide rather than scoring an own goal!
      const side = car.pos.x >= bx ? 1 : -1;
      tx += side * 6.5;
      tz = bz - attackDir * 7.5;
    }

    // Opportunistically grab a nearby big boost pad if low and ball is safe
    if (car.boost < 24 && distToBall > 17 && !ballNearOwnGoal) {
      let bestPad = null;
      let bestScore = 17;
      for (let i = 0; i < BOOST_PADS.length; i++) {
        const p = BOOST_PADS[i];
        if (!p.big || !padStates[i]?.available) continue;
        const d = Math.hypot(p.x - car.pos.x, p.z - car.pos.z);
        if (d < bestScore) {
          bestScore = d;
          bestPad = p;
        }
      }
      if (bestPad) {
        tx = bestPad.x;
        tz = bestPad.z;
      }
    }
  }

  // Clamp target inside walls
  tx = clamp(tx, -ARENA.halfWidth + 2.5, ARENA.halfWidth - 2.5);
  tz = clamp(tz, -ARENA.halfLength + 2.5, ARENA.halfLength - 2.5);

  const { forward, right, up } = getCarBasis(car.quat);
  const toTarget = { x: tx - car.pos.x, y: 0, z: tz - car.pos.z };
  const tDist = Math.hypot(toTarget.x, toTarget.z) || 1;
  toTarget.x /= tDist;
  toTarget.z /= tDist;

  // Flat forward & right for clean ground steering
  const fwdLen = Math.hypot(forward.x, forward.z) || 1;
  const fx = forward.x / fwdLen, fz = forward.z / fwdLen;
  const rx = right.x, rz = right.z;

  const forwardDot = fx * toTarget.x + fz * toTarget.z;
  const rightDot = rx * toTarget.x + rz * toTarget.z;
  const angle = Math.atan2(rightDot, forwardDot);

  const speed = len(car.vel);

  if (car.grounded) {
    inp.steer = clamp(angle * (isChill ? 1.8 : 2.3), -1, 1);
    const maxThrottle = isChill ? 0.84 : 0.97;
    inp.throttle = forwardDot < -0.45 && tDist < 12 ? -0.82 : maxThrottle;

    // Powerslide on sharp turns in pro mode for quick recovery
    if (!isChill && Math.abs(angle) > 1.22 && speed > 11 && inp.throttle > 0) {
      inp.powerslide = true;
    }

    // Competitive boost usage (contests kickoffs & breaks, without nonstop supersonic)
    const boostCap = isChill ? 20.5 : 26.8;
    const boostMin = isChill ? 38 : 20;
    const burstWindow = Math.sin(time * 0.85 + wobbleSeed) > (isChill ? -0.15 : -0.55);
    const wantBoost = (isKickoff && !isChill && Math.abs(angle) < 0.3 && car.boost > 12)
      || (Math.abs(angle) < 0.26 && tDist > 9 && car.boost > boostMin && burstWindow)
      || (!isChill && Math.abs(angle) < 0.22 && distToBall < 13 && (bz - car.pos.z) * attackDir > 0 && car.boost > 15);
    inp.boost = wantBoost && speed < boostCap;

    // Purposeful front-flip shots when close and aligned (still keeps fair ground play)
    const ballDirX = (ball.pos.x - car.pos.x);
    const ballDirZ = (ball.pos.z - car.pos.z);
    const ballD = Math.hypot(ballDirX, ballDirZ);
    const alignedToBall = ballD > 0.1 && ((ballDirX / ballD) * fx + (ballDirZ / ballD) * fz) > (isChill ? 0.88 : 0.82);
    const hitWindow = isChill ? 3.5 : 5.0;
    const flipCooldown = isChill ? 3.8 : 2.0;

    if (ballD < hitWindow && alignedToBall && ball.pos.y < 3.2 && speed > 10.5 && (time - car.lastJumpTime) > flipCooldown) {
      inp.jump = true;
      inp.jumpPressed = true;
      inp.airPitch = 1;
    }

    // Escape if flipped upside-down near ground
    if (up.y < 0.2) {
      inp.jump = true;
      inp.jumpPressed = true;
    }
  } else {
    // Airborne: finish a crisp flip when close to the ball
    if (!isChill && car.flipAvailable && (time - car.lastJumpTime) > 0.18 && (time - car.lastJumpTime) < 0.5) {
      const ballD = Math.hypot(ball.pos.x - car.pos.x, ball.pos.z - car.pos.z);
      if (ballD < 4.8) {
        inp.jump = true;
        inp.jumpPressed = true;
        inp.throttle = 1;
        inp.airPitch = 1;
      }
    }
    // Keep nose roughly level
    inp.steer = clamp(rightDot * 1.6, -1, 1);
    inp.airPitch = up.y < 0.6 ? -0.6 : clamp((car.pos.y - by) * 0.14, -0.4, 0.4);
    inp.boost = false;
  }

  return inp;
}
