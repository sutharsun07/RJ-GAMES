// Shared arena dimensions, physics tuning (adapted from gallmerci/rocket-arena / Rocket League
// proportions, scaled cleanly to a punchy LAN arena where 1 unit = 1 meter), boost pads, and drills.

// Team 0 = Blue (defends -Z goal, attacks +Z goal)
// Team 1 = Orange (defends +Z goal, attacks -Z goal)
export const TEAM_BLUE = 0;
export const TEAM_ORANGE = 1;

export const TEAM_COLORS = [
  { name: 'BLUE', primary: '#1e90ff', accent: '#00f0ff', dark: '#0b2c5e' },
  { name: 'ORANGE', primary: '#ff7b1c', accent: '#ffd000', dark: '#632806' },
];

// Scale factor relative to Rocket League cm -> our snappy arena meters:
// Octane length 1.20m -> 2.10m (1.75x car visual scale in a tight 86x60m pitch for crisp LAN action).
// Speeds use exact RL ratios scaled naturally so driving feels blistering, aerials reach the ceiling,
// and every corner/wall ride feels effortless.
export const ARENA = {
  halfLength: 43,       // Z from -43 to +43 (86m long)
  halfWidth: 30,        // X from -30 to +30 (60m wide)
  height: 18,           // Y from 0 to 18 (18m tall ceiling)
  goalHalfWidth: 7.4,   // 14.8m wide goal mouth
  goalHeight: 6.4,      // 6.4m tall goal mouth
  goalDepth: 6.5,       // 6.5m deep pocket behind goal line
  cornerBevel: 9.5,     // Smooth diagonal corner bevel size
  floorFillet: 3.4,     // Rounded floor-to-wall transition radius (smooth wall climb!)
  ceilingFillet: 3.2,   // Rounded wall-to-ceiling transition radius
};

export const CAR_DIM = {
  length: 2.10,
  width: 1.48,
  height: 0.64,
  halfL: 1.05,
  halfW: 0.74,
  halfH: 0.32,
  wheelRadius: 0.30,
};

export const BALL_CFG = {
  radius: 1.48,
  mass: 30,
  gravity: 9.2,           // Matches HangTimeScale snappy feel
  linearDamping: 0.0305,  // Exact RL figure
  angularDamping: 0.0305, // Exact RL figure
  maxSpeed: 58,
  maxAngularSpeed: 7.5,
  restitutionWall: 0.62,
  restitutionFloor: 0.60,
  frictionWall: 0.22,
  frictionFloor: 0.30,
};

// Physics tuning faithfully adapted from gallmerci/rocket-arena (RocketCarPawn.h)
// HangTimeScale = 0.83 baked in so jump apex/distance stay true with snappy non-floaty hang time.
export const CAR_CFG = {
  mass: 180,
  gravity: 11.4,

  // Driving (m/s, m/s^2)
  driveForce: 22.0,
  launchDriveScale: 1.8,
  topSpeedDriveScale: 0.35,
  maxDriveSpeed: 19.8,
  brakeForce: 46.0,
  brakeEngageSpeed: 0.5,
  coastStopDecel: 7.6,

  // Steering (rad/s, rad/s^2)
  steerTorque: 42.0,
  maxGroundYawRate: 2.45,
  steerRampUpSpeed: 3.2,
  highSpeedSteerScale: 0.62,

  // Grip / powerslide
  lateralGrip: 9.0,
  maxLateralGrip: 48.0,
  powerslideGripScale: 0.16,

  // Ground contact
  groundTraceMargin: 0.24,
  groundedGracePeriod: 0.12,
  groundDownforce: 16.0,
  groundAlignTorque: 120.0,
  groundAlignDamping: 7.5,

  // Boost & Supersonic
  maxBoost: 100,
  startingBoost: 33,
  boostForce: 16.5,
  boostCostPerSecond: 33.3,
  maxBoostSpeed: 32.0,
  supersonicSpeed: 29.8,
  supersonicExitBand: 1.5,

  // Jump, double jump, hold
  jumpImpulse: 6.4,
  jumpHoldForce: 21.5,
  jumpHoldSeconds: 0.20,
  doubleJumpWindow: 1.35,

  // Recovery jump (on roof/side)
  recoveryInitialRoll: 4.5,
  recoveryAlignTorque: 65.0,
  recoveryAlignDamping: 4.5,
  recoverySeconds: 0.85,

  // Dodge / Flip
  flipImpulse: 10.6,
  dodgeInitialSpin: 11.5,
  flipTorqueSeconds: 0.58,
  dodgeDeadzone: 0.35,
  dodgeSpeedScale: 0.88,
  dodgeBackwardScale: 2.1,
  dodgeSideScale: 1.45,
  dodgeStopRate: 22.0,
  dodgeStopSeconds: 0.30,
  flipCancelDamping: 12.0,

  // Rocket League air control ratios (Pitch : Yaw : Roll)
  pitchTorque: 14.5,
  yawTorque: 10.8,
  rollTorque: 36.0,
  pitchDamping: 3.4,
  yawDamping: 2.4,
  rollDamping: 5.2,
  maxAngularSpeed: 5.8,

  // Wall driving
  stickForce: 34.0,
  minStickSpeed: 8.5,
  stickGracePeriod: 0.25,
  stickReleaseAfterJumpSeconds: 0.30,
  alignTorque: 125.0,
  alignDamping: 7.0,

  // Strike zones (RocketCarPawn_Strike.cpp)
  baseImpulse: 4.2,
  speedTransfer: 1.42,
  shotFlattenFraction: 0.42,
  boostBonus: 3.2,
  supersonicBonus: 6.8,
  frontMultiplier: 1.0,
  sideMultiplier: 0.52,
  roofMultiplier: 0.38,
  curveTorque: 3.6,
  strikeCooldown: 0.12,

  // Goal explosion blast on cars
  explosionRadius: 34.0,
  explosionStrength: 34.0,
  explosionUpwardBias: 0.65,
  explosionSpin: 6.5,

  // Car vs Car bump
  carBounceRestitution: 0.35,
};

// Match rules (shorter default 3:00 for exciting WiFi sessions; configurable in lobby)
export const MATCH_CFG = {
  defaultDuration: 180,
  kickoffDelay: 3.0,
  goalExplosionHold: 1.2,
  replaySeconds: 3.0,
  replaySpeed: 0.4,
  replayHoldAfterGoal: 1.1,
  replaySampleRate: 30,
  replayMargin: 0.35,
  tickRate: 60,
  snapshotRate: 30,
};

// Boost pads (symmetric layout: 6 big 100-boost corner/mid pads + 16 small 12-boost pads)
export const BOOST_PADS = (() => {
  const pads = [];
  let id = 0;
  const add = (x, z, big) => {
    pads.push({
      id: id++,
      x,
      z,
      big,
      amount: big ? 100 : 12,
      respawn: big ? 10.0 : 4.0,
      radius: big ? 2.15 : 1.35,
    });
  };
  // 4 corner big pads + 2 midfield big pads
  add(-24.5, -34.5, true);
  add(24.5, -34.5, true);
  add(-24.5, 34.5, true);
  add(24.5, 34.5, true);
  add(-25.5, 0, true);
  add(25.5, 0, true);

  // Small pads along kickoff lanes & center diamond
  for (const s of [-1, 1]) {
    add(0, s * 16, false);
    add(-11, s * 22, false);
    add(11, s * 22, false);
    add(-15, s * 9, false);
    add(15, s * 9, false);
    add(-7.5, s * 32, false);
    add(7.5, s * 32, false);
    add(0, s * 35.5, false);
  }
  return pads;
})();

// Kickoff spawn positions per team (index = slot 0..2). Team 0 spawns at -Z facing +Z.
export const KICKOFF_SPAWNS = {
  [TEAM_BLUE]: [
    { x: -13.5, z: -20.5, yaw: Math.atan2(13.5, 20.5) },   // diagonal left
    { x: 13.5, z: -20.5, yaw: Math.atan2(-13.5, 20.5) },   // diagonal right
    { x: 0, z: -34.5, yaw: 0 },                            // goalie
  ],
  [TEAM_ORANGE]: [
    { x: 13.5, z: 20.5, yaw: Math.PI + Math.atan2(13.5, 20.5) },
    { x: -13.5, z: 20.5, yaw: Math.PI + Math.atan2(-13.5, 20.5) },
    { x: 0, z: 34.5, yaw: Math.PI },
  ],
};

// Car body palette options for players in lobby
export const CAR_ACCENTS = [
  '#00f0ff', '#ff2e63', '#ffd000', '#39ff14', '#a855f7', '#ffffff', '#ff7b1c', '#38bdf8',
];

// Iconic footballer names used for random default player nicknames
export const FOOTBALLER_NAMES = [
  'Messi', 'Ronaldo', 'Neymar', 'Mbappe', 'Haaland', 'Zidane', 'Ronaldinho', 'Modric',
  'Bellingham', 'Salah', 'De Bruyne', 'Pedri', 'Yamal', 'Kane', 'Saka', 'Iniesta',
  'Xavi', 'Beckham', 'Buffon', 'Neuer', 'Ramos', 'Maldini', 'Pele', 'Maradona',
  'Benzema', 'Griezmann', 'Son', 'Chhetri', 'Lewandowski', 'Pirlo', 'Kaka', 'Cruyff',
  'Henry', 'Rooney', 'Drogba', 'Suarez', 'Bale', 'Kroos', 'Rodri', 'Palmer',
  'Foden', 'Musiala', 'Vini Jr', 'Casillas', 'Puyol', 'Roberto Carlos', 'Rivaldo',
];

export function pickRandomFootballer() {
  return FOOTBALLER_NAMES[Math.floor(Math.random() * FOOTBALLER_NAMES.length)];
}

// Timed Training Drills (inspired by gallmerci/rocket-arena's Training map)
export const TRAINING_DRILLS = [
  {
    id: 'straight-shot',
    name: 'Power Shot',
    desc: 'Roll in fast and blast it straight into the Orange net.',
    timeLimit: 8,
    boost: 100,
    car: { x: 0, y: 0.4, z: -12, yaw: 0 },
    ball: { x: 0, y: 1.5, z: 10, vx: 0, vy: 2.2, vz: 6 },
  },
  {
    id: 'angled-finish',
    name: 'Cross Finish',
    desc: 'The ball swings across the box — meet it mid-flight.',
    timeLimit: 8,
    boost: 100,
    car: { x: -14, y: 0.4, z: 2, yaw: 0.52 },
    ball: { x: 16, y: 4.5, z: 28, vx: -13, vy: 4.2, vz: 2 },
  },
  {
    id: 'high-aerial',
    name: 'High Aerial',
    desc: 'Jump and boost into the sky to redirect a lofted lob!',
    timeLimit: 9,
    boost: 100,
    car: { x: 0, y: 0.4, z: -8, yaw: 0 },
    ball: { x: 0, y: 2.2, z: 22, vx: 0, vy: 12.2, vz: 1.5 },
  },
  {
    id: 'wall-roll',
    name: 'Corner Bounce',
    desc: 'Read the corner rebound and slot it home.',
    timeLimit: 10,
    boost: 100,
    car: { x: 10, y: 0.4, z: 4, yaw: -0.25 },
    ball: { x: -24, y: 3.0, z: 24, vx: 11, vy: 4.0, vz: 12 },
  },
  {
    id: 'breakaway',
    name: 'Fast Break',
    desc: 'Supersonic dribble from midfield with a flip finish.',
    timeLimit: 8,
    boost: 66,
    car: { x: -6, y: 0.4, z: -26, yaw: 0.2 },
    ball: { x: -1.5, y: 1.6, z: -14, vx: 1.2, vy: 1.8, vz: 14 },
  },
];

// Quick Chat callouts (keys 1–6 on laptop, tap 💬 drawer on mobile)
export const QUICK_CHATS = [
  { id: 1, key: '1', text: 'Nice Shot!', emoji: '🔥' },
  { id: 2, key: '2', text: 'What a Save!', emoji: '🧤' },
  { id: 3, key: '3', text: 'Sorry!', emoji: '😅' },
  { id: 4, key: '4', text: 'Defending...', emoji: '🛡️' },
  { id: 5, key: '5', text: 'Great Pass!', emoji: '⚡' },
  { id: 6, key: '6', text: 'GG!', emoji: '🏆' },
];

// Trophy Rank Tiers (Bronze → Silver → Gold → Diamond → Legend)
export const RANK_TIERS = [
  { name: 'Bronze', short: 'BRZ', min: 0, max: 100, icon: '🥉', color: '#e5a365', bg: 'rgba(180, 83, 9, 0.28)', border: 'rgba(217, 119, 6, 0.65)' },
  { name: 'Silver', short: 'SLV', min: 100, max: 250, icon: '🥈', color: '#e2e8f0', bg: 'rgba(100, 116, 139, 0.30)', border: 'rgba(203, 213, 225, 0.65)' },
  { name: 'Gold', short: 'GLD', min: 250, max: 500, icon: '🥇', color: '#fde047', bg: 'rgba(161, 98, 7, 0.32)', border: 'rgba(250, 204, 21, 0.72)' },
  { name: 'Diamond', short: 'DIA', min: 500, max: 900, icon: '💎', color: '#7dd3fc', bg: 'rgba(3, 105, 161, 0.34)', border: 'rgba(56, 189, 248, 0.78)' },
  { name: 'Legend', short: 'LGD', min: 900, max: null, icon: '👑', color: '#f5d0fe', bg: 'rgba(134, 25, 143, 0.38)', border: 'rgba(232, 121, 249, 0.85)' },
];

export function getRankTier(trophies = 0) {
  const t = Math.max(0, Number(trophies) || 0);
  let tier = RANK_TIERS[0];
  for (const r of RANK_TIERS) {
    if (t >= r.min) tier = r;
  }
  const progress = tier.max === null
    ? 100
    : Math.max(0, Math.min(100, Math.round(((t - tier.min) / (tier.max - tier.min)) * 100)));
  return { ...tier, trophies: t, progress };
}
