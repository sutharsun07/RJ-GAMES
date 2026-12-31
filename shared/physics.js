// Shared authoritative physics simulation for cars, ball, boost pads, strikes, and explosions.
// Runs identically on the Node.js WiFi server and locally in the browser for Freeplay / Training!

import {
  ARENA,
  BALL_CFG,
  BOOST_PADS,
  CAR_CFG,
  CAR_DIM,
} from './constants.js';
import { getArenaContacts, probeArenaSurface } from './arena.js';
import {
  clamp,
  cross,
  dot,
  getCarBasis,
  invRotateVecByQuat,
  len,
  lerp,
  normalize,
  qFromYaw,
  qIntegrate,
  rotateVecByQuat,
  v3,
} from './math.js';

export function createEmptyInput() {
  return {
    throttle: 0,    // -1..1
    steer: 0,       // -1..1 (right = +1)
    airPitch: 0,    // -1..1 (nose down = +1, nose up = -1)
    boost: false,
    jump: false,
    jumpPressed: false, // edge trigger
    powerslide: false,
    airRoll: false,
  };
}

export function createBall(x = 0, y = BALL_CFG.radius + 0.05, z = 0) {
  return {
    pos: v3(x, y, z),
    vel: v3(0, 0, 0),
    angVel: v3(0, 0, 0),
    quat: { x: 0, y: 0, z: 0, w: 1 },
    radius: BALL_CFG.radius,
    visible: true,
    hovering: false,
    frozen: false,
    lastHitTeam: -1,
    lastHitId: null,
  };
}

export function createCar(id, team, name, color, isBot = false) {
  return {
    id,
    team,
    name,
    color,
    isBot,
    pos: v3(0, CAR_DIM.halfH + 0.08, 0),
    vel: v3(0, 0, 0),
    angVel: v3(0, 0, 0),
    quat: qFromYaw(0),
    boost: CAR_CFG.startingBoost,
    grounded: true,
    stuck: false,
    groundNormal: v3(0, 1, 0),
    lastGroundedTime: 0,
    lastJumpTime: -10,
    lastStrikeTime: -10,
    hasJumped: false,
    flipAvailable: true,
    dodging: false,
    dodgeCancelled: false,
    ceilingDrop: false,
    dodgeStartTime: -10,
    dodgeStopUntil: -10,
    dodgeAxis: v3(0, 0, 0),
    dodgeLocalDir: { x: 0, y: 0 }, // x=forward/back, y=right/left
    recoveryEndTime: -10,
    prevJumpHeld: false,
    boostTier: 0, // 0 = None, 1 = Boosting, 2 = Supersonic
    supersonic: false,
    sliding: false,
    wheelSteer: 0,
    wheelSpin: 0,
    input: createEmptyInput(),
    controlsLocked: false,
    score: 0,
    goals: 0,
    shots: 0,
    lastTouchTime: -10,
  };
}

export function resetCar(car, x, y, z, yaw, boostAmount = CAR_CFG.startingBoost) {
  car.pos.x = x;
  car.pos.y = y;
  car.pos.z = z;
  car.vel.x = 0; car.vel.y = 0; car.vel.z = 0;
  car.angVel.x = 0; car.angVel.y = 0; car.angVel.z = 0;
  car.quat = qFromYaw(yaw);
  car.boost = boostAmount;
  car.grounded = true;
  car.stuck = false;
  car.groundNormal.x = 0; car.groundNormal.y = 1; car.groundNormal.z = 0;
  car.lastGroundedTime = 0;
  car.lastJumpTime = -10;
  car.hasJumped = false;
  car.flipAvailable = true;
  car.dodging = false;
  car.dodgeCancelled = false;
  car.ceilingDrop = false;
  car.dodgeStartTime = -10;
  car.dodgeStopUntil = -10;
  car.recoveryEndTime = -10;
  car.prevJumpHeld = false;
  car.boostTier = 0;
  car.supersonic = false;
  car.sliding = false;
  car.wheelSteer = 0;
}

export function resetBall(ball, x = 0, y = BALL_CFG.radius + 0.05, z = 0) {
  ball.pos.x = x;
  ball.pos.y = y;
  ball.pos.z = z;
  ball.vel.x = 0; ball.vel.y = 0; ball.vel.z = 0;
  ball.angVel.x = 0; ball.angVel.y = 0; ball.angVel.z = 0;
  ball.quat.x = 0; ball.quat.y = 0; ball.quat.z = 0; ball.quat.w = 1;
  ball.visible = true;
  ball.hovering = false;
  ball.frozen = false;
}

export function createBoostPadStates() {
  return BOOST_PADS.map((p) => ({ id: p.id, available: true, timer: 0 }));
}

// Rocket League ground curvature turning table (scaled from RocketCarPawn_Ground.cpp)
function maxYawRateForSpeed(speed) {
  const s = clamp(speed / CAR_CFG.maxBoostSpeed, 0, 1);
  // RL peak rate sits around 43% of max boost speed
  const speeds = [0.0, 0.22, 0.43, 0.65, 0.76, 1.0];
  const rates =  [0.0, 1.99, 2.35, 2.06, 1.92, 2.02];
  let rate = rates[rates.length - 1];
  for (let i = 1; i < speeds.length; i++) {
    if (s <= speeds[i]) {
      const a = (s - speeds[i - 1]) / (speeds[i] - speeds[i - 1]);
      rate = lerp(rates[i - 1], rates[i], a);
      break;
    }
  }
  return rate * (CAR_CFG.maxGroundYawRate / 2.35);
}

// Smoothly torque car's up vector toward targetNormal
function alignToSurface(car, up, targetNormal, torque, damping, dt) {
  const axis = cross({ x: 0, y: 0, z: 0 }, up, targetNormal);
  // axis magnitude is sin(angle). If completely upside down, nudge around forward.
  const axisLen = len(axis);
  if (axisLen < 1e-4 && dot(up, targetNormal) < 0) {
    const fwd = rotateVecByQuat({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, car.quat);
    axis.x = fwd.x; axis.y = fwd.y; axis.z = fwd.z;
  }
  car.angVel.x += (axis.x * torque - car.angVel.x * damping) * dt;
  car.angVel.y += (axis.y * torque - car.angVel.y * damping) * dt;
  car.angVel.z += (axis.z * torque - car.angVel.z * damping) * dt;
}

function clampAngSpeed(angVel, maxW) {
  const l = len(angVel);
  if (l > maxW) {
    const s = maxW / l;
    angVel.x *= s;
    angVel.y *= s;
    angVel.z *= s;
  }
}

export function applyExplosionToCar(car, origin, strength = CAR_CFG.explosionStrength, radius = CAR_CFG.explosionRadius) {
  const dx = car.pos.x - origin.x;
  const dy = car.pos.y - origin.y;
  const dz = car.pos.z - origin.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist >= radius) return;
  const falloff = 1 - dist / radius;
  const dir = dist > 1e-3 ? { x: dx / dist, y: dy / dist, z: dz / dist } : { x: 0, y: 1, z: 0 };
  dir.y += CAR_CFG.explosionUpwardBias;
  normalize(dir, dir);
  const impulse = strength * falloff;
  car.vel.x += dir.x * impulse;
  car.vel.y += dir.y * impulse;
  car.vel.z += dir.z * impulse;
  car.grounded = false;
  car.stuck = false;
  // Tumble
  const spin = CAR_CFG.explosionSpin * falloff;
  car.angVel.x += (Math.random() - 0.5) * 2 * spin;
  car.angVel.y += (Math.random() - 0.5) * 2 * spin;
  car.angVel.z += (Math.random() - 0.5) * 2 * spin;
}

export function stepCar(car, dt, time, events) {
  const inp = car.controlsLocked
    ? { throttle: 0, steer: 0, airPitch: 0, boost: false, jump: false, jumpPressed: false, powerslide: false, airRoll: false }
    : car.input;

  const { forward, up, right } = getCarBasis(car.quat);

  // Jump edge detection
  const jumpJustPressed = inp.jumpPressed || (inp.jump && !car.prevJumpHeld);
  car.prevJumpHeld = !!inp.jump;
  if (inp.jumpPressed) inp.jumpPressed = false;

  const justJumped = time - car.lastJumpTime < (car.ceilingDrop ? 0.55 : CAR_CFG.stickReleaseAfterJumpSeconds);

  // --- Ground-only check (always world-down so tilted/nose-up cars can NEVER lose ground!) ---
  const speed = len(car.vel);
  const wasGrounded = car.grounded;
  const onFloor = !justJumped && car.pos.y <= CAR_DIM.halfH + CAR_CFG.groundTraceMargin + 0.38;

  if (onFloor) {
    car.grounded = true;
    car.stuck = false;
    car.groundNormal = { x: 0, y: 1, z: 0 };
    car.lastGroundedTime = time;
  } else {
    car.grounded = false;
    car.stuck = false;
  }

  // Landing resets jump/flip state
  if (car.grounded && !justJumped) {
    if (!wasGrounded) {
      events?.push({ type: 'land', id: car.id, x: car.pos.x, y: car.pos.y, z: car.pos.z });
    }
    car.hasJumped = false;
    car.flipAvailable = true;
    car.dodging = false;
    car.dodgeCancelled = false;
    car.ceilingDrop = false;
  }

  // --- Gravity ---
  car.vel.y -= CAR_CFG.gravity * dt;

  // --- Ground / wall driving ---
  car.sliding = false;
  const forwardSpeed = dot(car.vel, forward);
  const lateralSpeed = dot(car.vel, right);

  const boostingWanted = !!inp.boost && car.boost > 0.05;
  const effectiveThrottle = boostingWanted ? 1 : clamp(inp.throttle, -1, 1);

  if (car.grounded) {
    // Downforce & strong self-righting so cars never get wedged nose-up or flipped in corners
    car.vel.y -= CAR_CFG.groundDownforce * dt;
    const tiltBoost = up.y < 0.88 ? 2.6 : 1.0;
    alignToSurface(
      car,
      up,
      car.groundNormal,
      CAR_CFG.groundAlignTorque * tiltBoost,
      CAR_CFG.groundAlignDamping * (up.y < 0.88 ? 1.2 : 1.0),
      dt,
    );

    // Throttle / brake / coast
    const stoppingDecel = Math.abs(forwardSpeed) / Math.max(dt, 1e-4);
    if (Math.abs(effectiveThrottle) < 0.02) {
      const decel = Math.min(CAR_CFG.coastStopDecel, stoppingDecel);
      const s = Math.sign(forwardSpeed);
      car.vel.x -= forward.x * s * decel * dt;
      car.vel.y -= forward.y * s * decel * dt;
      car.vel.z -= forward.z * s * decel * dt;
    } else if (effectiveThrottle * forwardSpeed < 0 && Math.abs(forwardSpeed) > CAR_CFG.brakeEngageSpeed) {
      const decel = Math.min(CAR_CFG.brakeForce, stoppingDecel);
      const s = Math.sign(effectiveThrottle);
      car.vel.x += forward.x * s * decel * dt;
      car.vel.y += forward.y * s * decel * dt;
      car.vel.z += forward.z * s * decel * dt;
    } else if (!(effectiveThrottle > 0 && forwardSpeed >= CAR_CFG.maxDriveSpeed) && !(effectiveThrottle < 0 && forwardSpeed <= -CAR_CFG.maxDriveSpeed * 0.72)) {
      const frac = clamp(Math.abs(forwardSpeed) / CAR_CFG.maxDriveSpeed, 0, 1);
      const auth = CAR_CFG.driveForce * lerp(CAR_CFG.launchDriveScale, CAR_CFG.topSpeedDriveScale, frac);
      // Project forward along ground normal so ramps feel natural
      const dDot = dot(forward, car.groundNormal);
      const driveDir = {
        x: forward.x - car.groundNormal.x * dDot,
        y: forward.y - car.groundNormal.y * dDot,
        z: forward.z - car.groundNormal.z * dDot,
      };
      if (len(driveDir) < 1e-4) {
        driveDir.x = forward.x; driveDir.y = forward.y; driveDir.z = forward.z;
      } else {
        normalize(driveDir, driveDir);
      }
      car.vel.x += driveDir.x * effectiveThrottle * auth * dt;
      car.vel.y += driveDir.y * effectiveThrottle * auth * dt;
      car.vel.z += driveDir.z * effectiveThrottle * auth * dt;
    }

    // Steering (around world +Y when on flat ground; allows turning away from walls even at low/zero speed!)
    const steer = clamp(inp.steer, -1, 1);
    const reverseSign = forwardSpeed < -1.2 ? -1 : 1;
    if (Math.abs(steer) > 0.01) {
      const rampIn = clamp(speed / CAR_CFG.steerRampUpSpeed, 0.5, 1);
      const taper = lerp(1, CAR_CFG.highSpeedSteerScale, clamp((speed - CAR_CFG.steerRampUpSpeed) / (CAR_CFG.maxDriveSpeed - CAR_CFG.steerRampUpSpeed), 0, 1));
      const yawTorque = -steer * reverseSign * CAR_CFG.steerTorque * rampIn * taper;
      car.angVel.y += yawTorque * dt;

      const yawCap = Math.max(1.35, maxYawRateForSpeed(speed));
      if (Math.abs(car.angVel.y) > yawCap) {
        car.angVel.y = Math.sign(car.angVel.y) * yawCap;
      }
    } else {
      // Crisp centering of yaw spin when not steering
      car.angVel.y *= Math.exp(-12 * dt);
    }

    // Lateral grip / powerslide (both stiffness and ceiling scale on powerslide!)
    if (Math.abs(lateralSpeed) > 1e-3) {
      let stiff = CAR_CFG.lateralGrip;
      let ceiling = CAR_CFG.maxLateralGrip;
      if (inp.powerslide) {
        stiff *= CAR_CFG.powerslideGripScale;
        ceiling *= CAR_CFG.powerslideGripScale;
      }
      const demanded = stiff * Math.abs(lateralSpeed);
      car.sliding = !!inp.powerslide || demanded > ceiling * 0.85;
      const maxStop = Math.abs(lateralSpeed) / Math.max(dt, 1e-4);
      const decel = Math.min(demanded, ceiling, maxStop);
      const s = Math.sign(lateralSpeed);
      car.vel.x -= right.x * s * decel * dt;
      car.vel.y -= right.y * s * decel * dt;
      car.vel.z -= right.z * s * decel * dt;
    }
  }

  // --- Jump, ceiling drop, recovery jump, double jump, and directional dodge/flip ---
  if (jumpJustPressed) {
    const groundedWithGrace = car.grounded || (time - car.lastGroundedTime <= CAR_CFG.groundedGracePeriod);
    const onCeiling = car.pos.y > ARENA.height - 4.2 && (up.y < -0.25 || car.stuck);
    const highAirInverted = !car.grounded && car.pos.y > ARENA.height - 5.2 && up.y < -0.2;

    if (onCeiling || highAirInverted) {
      // Drop straight down off the ceiling and smoothly flip back onto wheels!
      car.vel.y = Math.min(car.vel.y, 0) - Math.max(CAR_CFG.jumpImpulse * 1.5, 9.8);
      const axis = cross({ x: 0, y: 0, z: 0 }, up, { x: 0, y: 1, z: 0 });
      if (len(axis) < 1e-4) {
        axis.x = forward.x; axis.y = forward.y; axis.z = forward.z;
      } else {
        normalize(axis, axis);
      }
      car.angVel.x = axis.x * CAR_CFG.recoveryInitialRoll;
      car.angVel.y = axis.y * CAR_CFG.recoveryInitialRoll;
      car.angVel.z = axis.z * CAR_CFG.recoveryInitialRoll;
      car.recoveryEndTime = time + CAR_CFG.recoverySeconds;
      car.hasJumped = true;
      car.flipAvailable = true;
      car.grounded = false;
      car.stuck = false;
      car.ceilingDrop = true;
      car.lastJumpTime = time;
      events?.push({ type: 'jump', id: car.id, x: car.pos.x, y: car.pos.y, z: car.pos.z });
    } else if (!car.hasJumped && groundedWithGrace) {
      // First jump along car's own up (so jumping off a wall pushes away from the wall)
      car.vel.x += up.x * CAR_CFG.jumpImpulse;
      car.vel.y += up.y * CAR_CFG.jumpImpulse;
      car.vel.z += up.z * CAR_CFG.jumpImpulse;
      car.hasJumped = true;
      car.flipAvailable = true;
      car.grounded = false;
      car.stuck = false;
      car.ceilingDrop = false;
      car.lastJumpTime = time;
      events?.push({ type: 'jump', id: car.id, x: car.pos.x, y: car.pos.y, z: car.pos.z });
    } else if (!car.grounded && up.y < 0.5 && car.pos.y < CAR_DIM.length * 0.9) {
      // Recovery jump when flipped on roof/flank near the floor
      car.vel.y += CAR_CFG.jumpImpulse * 0.95;
      const axis = cross({ x: 0, y: 0, z: 0 }, up, { x: 0, y: 1, z: 0 });
      if (len(axis) < 1e-4) {
        axis.x = forward.x; axis.y = forward.y; axis.z = forward.z;
      } else {
        normalize(axis, axis);
      }
      car.angVel.x = axis.x * CAR_CFG.recoveryInitialRoll;
      car.angVel.y = axis.y * CAR_CFG.recoveryInitialRoll;
      car.angVel.z = axis.z * CAR_CFG.recoveryInitialRoll;
      car.recoveryEndTime = time + CAR_CFG.recoverySeconds;
      car.hasJumped = true;
      car.flipAvailable = true;
      car.lastJumpTime = time;
      events?.push({ type: 'jump', id: car.id, x: car.pos.x, y: car.pos.y, z: car.pos.z });
    } else if (car.flipAvailable && (time - car.lastJumpTime <= CAR_CFG.doubleJumpWindow)) {
      // Directional input: forward/back from airPitch or throttle, side from steer
      const dirF = Math.abs(inp.airPitch) > 0.1 ? inp.airPitch : inp.throttle;
      const dirR = inp.steer;
      const dirLen = Math.hypot(dirF, dirR);
      if (dirLen < CAR_CFG.dodgeDeadzone) {
        // Plain double jump
        car.vel.x += up.x * CAR_CFG.jumpImpulse;
        car.vel.y += up.y * CAR_CFG.jumpImpulse;
        car.vel.z += up.z * CAR_CFG.jumpImpulse;
        car.flipAvailable = false;
        events?.push({ type: 'jump', id: car.id, x: car.pos.x, y: car.pos.y, z: car.pos.z });
      } else {
        // Dodge / Flip!
        const nf = dirF / dirLen;
        const nr = dirR / dirLen;
        // Project car's forward and right onto world horizontal plane
        const hFwd = { x: forward.x, y: 0, z: forward.z };
        const hRight = { x: right.x, y: 0, z: right.z };
        if (len(hFwd) > 1e-3 && len(hRight) > 1e-3) {
          normalize(hFwd, hFwd);
          normalize(hRight, hRight);

          const fSpd = dot(car.vel, hFwd);
          const spdFrac = clamp(Math.abs(fSpd) / CAR_CFG.maxBoostSpeed, 0, 1);
          const spdGain = 1 + CAR_CFG.dodgeSpeedScale * spdFrac;
          const against = nf < 0 && fSpd > 0;
          const fPart = nf * (against ? CAR_CFG.dodgeBackwardScale : spdGain);
          const sPart = nr * spdGain * CAR_CFG.dodgeSideScale;

          // Kill downward velocity on dodge just like Rocket League (makes flips feel crisp!)
          if (car.vel.y < 0) car.vel.y *= 0.25;

          car.vel.x += (hFwd.x * fPart + hRight.x * sPart) * CAR_CFG.flipImpulse;
          car.vel.z += (hFwd.z * fPart + hRight.z * sPart) * CAR_CFG.flipImpulse;

          const dodgeWorld = {
            x: hFwd.x * nf + hRight.x * nr,
            y: 0,
            z: hFwd.z * nf + hRight.z * nr,
          };
          normalize(dodgeWorld, dodgeWorld);
          const spinAxis = cross({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, dodgeWorld);
          normalize(spinAxis, spinAxis);

          car.angVel.x = spinAxis.x * CAR_CFG.dodgeInitialSpin;
          car.angVel.y = spinAxis.y * CAR_CFG.dodgeInitialSpin;
          car.angVel.z = spinAxis.z * CAR_CFG.dodgeInitialSpin;
          car.dodgeAxis = spinAxis;
          car.dodgeLocalDir = { x: nf, y: nr };
          car.dodging = true;
          car.dodgeCancelled = false;
          car.dodgeStartTime = time;
          car.dodgeStopUntil = -10;
          car.flipAvailable = false;
          events?.push({ type: 'flip', id: car.id, x: car.pos.x, y: car.pos.y, z: car.pos.z });
        }
      }
    }
  }

  // Jump hold upward thrust (disabled when dropping off the ceiling so holding Space never pins you up!)
  if (inp.jump && car.hasJumped && !car.ceilingDrop && (time - car.lastJumpTime) <= CAR_CFG.jumpHoldSeconds) {
    car.vel.y += CAR_CFG.jumpHoldForce * dt;
  }

  // --- Boost ---
  let thrusting = false;
  if (boostingWanted) {
    const cost = CAR_CFG.boostCostPerSecond * dt;
    if (car.boost >= cost * 0.5) {
      car.boost = Math.max(0, car.boost - cost);
      thrusting = true;
      if (len(car.vel) < CAR_CFG.maxBoostSpeed) {
        car.vel.x += forward.x * CAR_CFG.boostForce * dt;
        car.vel.y += forward.y * CAR_CFG.boostForce * dt;
        car.vel.z += forward.z * CAR_CFG.boostForce * dt;
      }
    }
  }

  // --- Airborne dodge update, recovery, and RL air control ---
  if (!car.grounded) {
    if (car.dodging) {
      const elapsed = time - car.dodgeStartTime;
      // Flip cancel if player pulls pitch strongly opposite to forward dodge
      if (Math.abs(car.dodgeLocalDir.x) > 0.5) {
        const pitchInput = Math.abs(inp.airPitch) > 0.1 ? inp.airPitch : inp.throttle;
        if (pitchInput * car.dodgeLocalDir.x < -0.5) {
          car.dodgeCancelled = true;
        }
      }
      if (car.dodgeCancelled) {
        const d = Math.exp(-CAR_CFG.flipCancelDamping * dt);
        car.angVel.x *= d; car.angVel.y *= d; car.angVel.z *= d;
      }
      if (elapsed >= CAR_CFG.flipTorqueSeconds) {
        car.dodging = false;
        car.dodgeStopUntil = time + CAR_CFG.dodgeStopSeconds;
      }
    } else if (time < car.recoveryEndTime) {
      if (up.y >= 0.9) {
        car.recoveryEndTime = -10;
      } else {
        alignToSurface(car, up, { x: 0, y: 1, z: 0 }, CAR_CFG.recoveryAlignTorque, CAR_CFG.recoveryAlignDamping, dt);
        clampAngSpeed(car.angVel, CAR_CFG.maxAngularSpeed);
      }
    } else {
      // Stop residual dodge spin smoothly
      if (time < car.dodgeStopUntil) {
        const d = Math.exp(-CAR_CFG.dodgeStopRate * dt);
        car.angVel.x *= d; car.angVel.y *= d; car.angVel.z *= d;
      }

      // Rocket League air control: Pitch, Yaw, Roll (with asymmetric damping!)
      const pitchIn = clamp(inp.airPitch, -1, 1);
      const yawIn = inp.airRoll ? 0 : clamp(inp.steer, -1, 1);
      const rollIn = inp.airRoll ? clamp(inp.steer, -1, 1) : 0;

      // Decompose current angular velocity into local pitch (-right), yaw (+up), roll (+forward)
      const localW = {
        pitch: -dot(car.angVel, right), // + = nose down
        yaw: -dot(car.angVel, up),      // + = turn right
        roll: dot(car.angVel, forward), // + = roll right
      };

      localW.pitch += pitchIn * CAR_CFG.pitchTorque * dt;
      if (Math.abs(pitchIn) < 0.05) localW.pitch *= Math.exp(-CAR_CFG.pitchDamping * dt);

      localW.yaw += yawIn * CAR_CFG.yawTorque * dt;
      localW.yaw *= Math.exp(-CAR_CFG.yawDamping * dt); // RL always damps yaw

      localW.roll += rollIn * CAR_CFG.rollTorque * dt;
      if (Math.abs(rollIn) < 0.05) localW.roll *= Math.exp(-CAR_CFG.rollDamping * dt);

      car.angVel.x = -right.x * localW.pitch - up.x * localW.yaw + forward.x * localW.roll;
      car.angVel.y = -right.y * localW.pitch - up.y * localW.yaw + forward.y * localW.roll;
      car.angVel.z = -right.z * localW.pitch - up.z * localW.yaw + forward.z * localW.roll;

      clampAngSpeed(car.angVel, CAR_CFG.maxAngularSpeed);
    }
  }

  // Clamp max linear speed slightly above maxBoostSpeed
  const curSpeed = len(car.vel);
  const hardCap = CAR_CFG.maxBoostSpeed * 1.18;
  if (curSpeed > hardCap) {
    const s = hardCap / curSpeed;
    car.vel.x *= s; car.vel.y *= s; car.vel.z *= s;
  }

  // Integrate position and rotation
  car.pos.x += car.vel.x * dt;
  car.pos.y += car.vel.y * dt;
  car.pos.z += car.vel.z * dt;
  qIntegrate(car.quat, car.angVel, dt);

  // --- Arena collision resolution for car (flat vertical walls, smooth bounce/slide, no wedging!) ---
  const carColRadius = CAR_DIM.halfH;
  const contacts = getArenaContacts(car.pos, carColRadius, false);
  for (const c of contacts) {
    car.pos.x += c.nx * c.pen;
    car.pos.y += c.ny * c.pen;
    car.pos.z += c.nz * c.pen;
    const vn = car.vel.x * c.nx + car.vel.y * c.ny + car.vel.z * c.nz;
    if (vn < 0) {
      // Zero restitution on floor so landing feels planted; slight rebound on walls so corners never wedge cars
      const restitution = c.isFloor ? 0 : 0.22;
      car.vel.x -= c.nx * vn * (1 + restitution);
      car.vel.y -= c.ny * vn * (1 + restitution);
      car.vel.z -= c.nz * vn * (1 + restitution);
    }
    if (!c.isFloor && c.ny === 0 && car.pos.y < 1.8) {
      // Prevent wall contacts from pitching or rolling the car vertical into a corner
      car.angVel.x *= 0.65;
      car.angVel.z *= 0.65;
    }
    if (c.isFloor && !justJumped) {
      car.grounded = true;
      car.groundNormal = { x: 0, y: 1, z: 0 };
      car.lastGroundedTime = time;
    }
  }

  // Safety clamp in case of crazy explosion glitch
  if (car.pos.y < carColRadius) car.pos.y = carColRadius;
  if (car.pos.y > ARENA.height - carColRadius) car.pos.y = ARENA.height - carColRadius;

  // --- Boost tier & supersonic hysteresis ---
  const finalSpeed = len(car.vel);
  const wasSupersonic = car.supersonic;
  if (finalSpeed >= CAR_CFG.supersonicSpeed) {
    car.supersonic = true;
  } else if (finalSpeed < CAR_CFG.supersonicSpeed - CAR_CFG.supersonicExitBand) {
    car.supersonic = false;
  }
  car.boostTier = car.supersonic ? 2 : thrusting ? 1 : 0;
  if (car.supersonic && !wasSupersonic) {
    events?.push({ type: 'supersonic', id: car.id, x: car.pos.x, y: car.pos.y, z: car.pos.z });
  }

  // Visual wheel animation state
  const targetSteer = clamp(inp.steer, -1, 1) * 0.52;
  car.wheelSteer = lerp(car.wheelSteer, targetSteer, clamp(dt * 12, 0, 1));
  car.wheelSpin += (forwardSpeed / CAR_DIM.wheelRadius) * dt;
}

export function stepBall(ball, dt) {
  if (ball.frozen) return;

  if (!ball.hovering) {
    ball.vel.y -= BALL_CFG.gravity * dt;
  }

  // RL air resistance (linear & angular damping)
  const ld = Math.exp(-BALL_CFG.linearDamping * dt);
  const ad = Math.exp(-BALL_CFG.angularDamping * dt);
  ball.vel.x *= ld; ball.vel.y *= ld; ball.vel.z *= ld;
  ball.angVel.x *= ad; ball.angVel.y *= ad; ball.angVel.z *= ad;

  // Subtle Magnus curve force from spin so curved shots visibly bend!
  const magnus = cross({ x: 0, y: 0, z: 0 }, ball.angVel, ball.vel);
  ball.vel.x += magnus.x * 0.018 * dt;
  ball.vel.y += magnus.y * 0.008 * dt;
  ball.vel.z += magnus.z * 0.018 * dt;

  // Speed caps
  const spd = len(ball.vel);
  if (spd > BALL_CFG.maxSpeed) {
    const s = BALL_CFG.maxSpeed / spd;
    ball.vel.x *= s; ball.vel.y *= s; ball.vel.z *= s;
  }
  clampAngSpeed(ball.angVel, BALL_CFG.maxAngularSpeed);

  // Integrate
  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;
  qIntegrate(ball.quat, ball.angVel, dt);

  // Arena contact resolution
  const contacts = getArenaContacts(ball.pos, ball.radius);
  for (const c of contacts) {
    ball.hovering = false;
    ball.pos.x += c.nx * c.pen;
    ball.pos.y += c.ny * c.pen;
    ball.pos.z += c.nz * c.pen;

    const vn = ball.vel.x * c.nx + ball.vel.y * c.ny + ball.vel.z * c.nz;
    if (vn < 0) {
      const rest = c.isFloor ? BALL_CFG.restitutionFloor : BALL_CFG.restitutionWall;
      const fric = c.isFloor ? BALL_CFG.frictionFloor : BALL_CFG.frictionWall;
      ball.vel.x -= (1 + rest) * vn * c.nx;
      ball.vel.y -= (1 + rest) * vn * c.ny;
      ball.vel.z -= (1 + rest) * vn * c.nz;

      // Tangential friction + spin roll coupling
      const tx = ball.vel.x - (dot(ball.vel, c) * 0); // compute cleanly below
      void tx;
      const vDotN = ball.vel.x * c.nx + ball.vel.y * c.ny + ball.vel.z * c.nz;
      const vtx = ball.vel.x - vDotN * c.nx;
      const vty = ball.vel.y - vDotN * c.ny;
      const vtz = ball.vel.z - vDotN * c.nz;

      const damp = clamp(fric * Math.abs(vn) * 0.09, 0, 0.35);
      ball.vel.x -= vtx * damp;
      ball.vel.y -= vty * damp;
      ball.vel.z -= vtz * damp;

      // Rolling spin from tangential motion
      const nVec = { x: c.nx, y: c.ny, z: c.nz };
      const rollAxis = cross({ x: 0, y: 0, z: 0 }, nVec, { x: vtx, y: vty, z: vtz });
      ball.angVel.x = lerp(ball.angVel.x, rollAxis.x / ball.radius, 0.14);
      ball.angVel.y = lerp(ball.angVel.y, rollAxis.y / ball.radius, 0.14);
      ball.angVel.z = lerp(ball.angVel.z, rollAxis.z / ball.radius, 0.14);
    }
  }
}

// Resolve car hitbox (oriented box) vs ball (sphere) + RocketCarPawn_Strike.cpp shot formula!
export function resolveCarBallCollision(car, ball, time, events) {
  if (ball.frozen || !ball.visible) return;

  // Transform ball center into car's local space (local +Z = fwd, +Y = up, -X = right)
  const relWorld = {
    x: ball.pos.x - car.pos.x,
    y: ball.pos.y - car.pos.y,
    z: ball.pos.z - car.pos.z,
  };
  const local = invRotateVecByQuat({ x: 0, y: 0, z: 0 }, relWorld, car.quat);

  // Closest point on car hitbox OBB to ball center
  const cx = clamp(local.x, -CAR_DIM.halfW, CAR_DIM.halfW);
  const cy = clamp(local.y, -CAR_DIM.halfH, CAR_DIM.halfH);
  const cz = clamp(local.z, -CAR_DIM.halfL, CAR_DIM.halfL);

  const dx = local.x - cx;
  const dy = local.y - cy;
  const dz = local.z - cz;
  const distSq = dx * dx + dy * dy + dz * dz;
  const r = ball.radius;

  if (distSq >= r * r) return;

  ball.hovering = false;

  const dist = Math.sqrt(distSq);
  const localNormal = dist > 1e-5
    ? { x: dx / dist, y: dy / dist, z: dz / dist }
    : { x: 0, y: 1, z: 0 };
  const worldNormal = rotateVecByQuat({ x: 0, y: 0, z: 0 }, localNormal, car.quat);
  const pen = r - dist;

  // Separate ball (mostly) and car (slightly) based on mass ratio (180 vs 30)
  ball.pos.x += worldNormal.x * pen * 0.92;
  ball.pos.y += worldNormal.y * pen * 0.92;
  ball.pos.z += worldNormal.z * pen * 0.92;
  car.pos.x -= worldNormal.x * pen * 0.08;
  car.pos.y -= worldNormal.y * pen * 0.08;
  car.pos.z -= worldNormal.z * pen * 0.08;

  // Zone-based strike matching RocketCarPawn_Strike.cpp
  const onCooldown = (time - car.lastStrikeTime) < CAR_CFG.strikeCooldown;
  const relVel = {
    x: car.vel.x - ball.vel.x,
    y: car.vel.y - ball.vel.y,
    z: car.vel.z - ball.vel.z,
  };
  const approachSpeed = Math.max(0, dot(relVel, worldNormal));

  if (!onCooldown) {
    const rawDir = normalize({ x: 0, y: 0, z: 0 }, relWorld);
    const { up } = getCarBasis(car.quat);
    const flatDot = dot(rawDir, up) * CAR_CFG.shotFlattenFraction;
    const shotDir = normalize(
      { x: 0, y: 0, z: 0 },
      { x: rawDir.x - up.x * flatDot, y: Math.max(rawDir.y - up.y * flatDot, 0.04), z: rawDir.z - up.z * flatDot },
    );

    // Resolve strike zone: Front / Roof / Side
    const absL = Math.abs(local.x) / CAR_DIM.halfW;
    const absH = Math.abs(local.y) / CAR_DIM.halfH;
    const absF = Math.abs(local.z) / CAR_DIM.halfL;

    let zone = 'Side';
    let mult = CAR_CFG.sideMultiplier;
    if (local.z > 0.35 && absF >= absL * 0.9) {
      zone = 'Front';
      mult = CAR_CFG.frontMultiplier;
    } else if (local.y > 0.25 && absH >= absL * 0.85) {
      zone = 'Roof';
      mult = CAR_CFG.roofMultiplier;
    }

    const tierBonus = car.boostTier === 2
      ? CAR_CFG.supersonicBonus
      : car.boostTier === 1
        ? CAR_CFG.boostBonus
        : 0;

    // Dodging adds a satisfying power-shot punch!
    const dodgeBonus = car.dodging ? 5.2 : 0;

    const power = (CAR_CFG.baseImpulse + approachSpeed * CAR_CFG.speedTransfer + tierBonus + dodgeBonus) * mult;

    // Apply strike impulse blended with physical reflection so soft touches dribble smoothly
    const curVn = dot(ball.vel, shotDir);
    if (curVn < power) {
      const add = Math.max(power - Math.max(curVn, 0) * 0.65, approachSpeed * 0.7);
      ball.vel.x += shotDir.x * add;
      ball.vel.y += shotDir.y * add + (car.dodging ? 2.2 : 1.4);
      ball.vel.z += shotDir.z * add;
    }

    // Off-center lateral curve spin
    const localRightOffset = -clamp(local.x / CAR_DIM.halfW, -1, 1);
    ball.angVel.y += localRightOffset * CAR_CFG.curveTorque;
    const spinCross = cross({ x: 0, y: 0, z: 0 }, shotDir, { x: 0, y: 1, z: 0 });
    ball.angVel.x += spinCross.x * (power * 0.06);
    ball.angVel.z += spinCross.z * (power * 0.06);

    car.lastStrikeTime = time;
    car.lastTouchTime = time;
    ball.lastHitTeam = car.team;
    ball.lastHitId = car.id;

    events?.push({
      type: 'strike',
      id: car.id,
      team: car.team,
      zone,
      tier: car.boostTier,
      power: Math.round(power),
      x: ball.pos.x - worldNormal.x * r * 0.8,
      y: ball.pos.y - worldNormal.y * r * 0.8,
      z: ball.pos.z - worldNormal.z * r * 0.8,
    });
  } else {
    // Pure soft bounce while on cooldown so car doesn't pass through ball
    const vn = dot(relVel, worldNormal);
    if (vn > 0) {
      ball.vel.x += worldNormal.x * vn * 1.15;
      ball.vel.y += worldNormal.y * vn * 1.15;
      ball.vel.z += worldNormal.z * vn * 1.15;
    }
  }
}

// Resolve car-vs-car collisions (bumps!)
export function resolveCarCarCollision(a, b, events) {
  const dx = b.pos.x - a.pos.x;
  const dy = b.pos.y - a.pos.y;
  const dz = b.pos.z - a.pos.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  const minDist = CAR_DIM.halfW * 2.05;
  if (distSq >= minDist * minDist || distSq < 1e-6) return;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist, ny = dy / dist, nz = dz / dist;
  const overlap = minDist - dist;

  a.pos.x -= nx * overlap * 0.5;
  a.pos.y -= ny * overlap * 0.5;
  a.pos.z -= nz * overlap * 0.5;
  b.pos.x += nx * overlap * 0.5;
  b.pos.y += ny * overlap * 0.5;
  b.pos.z += nz * overlap * 0.5;

  const rvx = b.vel.x - a.vel.x;
  const rvy = b.vel.y - a.vel.y;
  const rvz = b.vel.z - a.vel.z;
  const vn = rvx * nx + rvy * ny + rvz * nz;
  if (vn < 0) {
    const j = -(1 + CAR_CFG.carBounceRestitution) * vn * 0.5;
    a.vel.x -= nx * j; a.vel.y -= ny * j; a.vel.z -= nz * j;
    b.vel.x += nx * j; b.vel.y += ny * j; b.vel.z += nz * j;
    if (Math.abs(vn) > 7) {
      events?.push({
        type: 'bump',
        x: (a.pos.x + b.pos.x) * 0.5,
        y: (a.pos.y + b.pos.y) * 0.5,
        z: (a.pos.z + b.pos.z) * 0.5,
        power: Math.abs(vn),
      });
    }
  }
}

export function stepBoostPads(pads, cars, dt, events) {
  for (let i = 0; i < BOOST_PADS.length; i++) {
    const state = pads[i];
    if (!state.available) {
      state.timer -= dt;
      if (state.timer <= 0) {
        state.available = true;
        state.timer = 0;
      }
      continue;
    }
    const def = BOOST_PADS[i];
    const rSq = def.radius * def.radius;
    for (const car of cars) {
      if (car.boost >= CAR_CFG.maxBoost - 0.5) continue;
      if (car.pos.y > 2.4) continue;
      const dx = car.pos.x - def.x;
      const dz = car.pos.z - def.z;
      if (dx * dx + dz * dz <= rSq) {
        car.boost = Math.min(CAR_CFG.maxBoost, car.boost + def.amount);
        state.available = false;
        state.timer = def.respawn;
        events?.push({
          type: 'pad',
          padId: def.id,
          id: car.id,
          big: def.big,
          x: def.x,
          y: 0.3,
          z: def.z,
        });
        break;
      }
    }
  }
}
