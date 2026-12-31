// Authoritative multiplayer match room for RJ Arena.
// Runs at 60 Hz physics, broadcasts 30 Hz compact state snapshots, records a 3-second
// ring buffer for slow-motion goal replays (0.4x), manages kickoffs, overtime, bots & freeplay.

import {
  BOOST_PADS,
  CAR_ACCENTS,
  CAR_CFG,
  CAR_DIM,
  KICKOFF_SPAWNS,
  MATCH_CFG,
  QUICK_CHATS,
  TEAM_BLUE,
  TEAM_ORANGE,
  pickRandomFootballer,
} from '../shared/constants.js';
import { checkGoalScored } from '../shared/arena.js';
import { qCopy, round2, round3 } from '../shared/math.js';
import {
  applyExplosionToCar,
  createBall,
  createBoostPadStates,
  createCar,
  createEmptyInput,
  resetBall,
  resetCar,
  resolveCarBallCollision,
  resolveCarCarCollision,
  stepBall,
  stepBoostPads,
  stepCar,
} from '../shared/physics.js';
import { computeBotInput } from './bot.js';

const BOT_NAMES = ['ATLAS-BOT', 'NOVA-BOT', 'APEX-BOT', 'BOLT-BOT', 'ORBIT-BOT', 'PULSE-BOT'];
const IDLE_CLOSE_MS = 5 * 60 * 1000;
const POST_GAME_SECONDS = 30;

export class GameRoom {
  constructor(broadcastFn, sendToFn, meta = {}) {
    this.broadcast = broadcastFn;
    this.sendTo = sendToFn;
    this.id = meta.id || 'ROOM';
    this.name = meta.name || 'Arena';
    this.hasPassword = !!meta.hasPassword;
    this.passwordHash = meta.passwordHash || null;
    this.maxPlayers = Math.max(2, Math.min(6, Number(meta.maxPlayers) || 6));
    this.hostId = meta.hostId || null;
    this.onChange = meta.onChange || null;
    this.onIdleClose = meta.onIdleClose || null;
    this.lastActivityAt = Date.now();
    this.postGameTimer = 0;

    this.mode = 'match'; // 'match' | 'freeplay'
    this.phase = 'lobby'; // 'lobby' | 'kickoff' | 'playing' | 'goal' | 'replay' | 'ended'
    this.matchDuration = MATCH_CFG.defaultDuration;
    this.timeRemaining = this.matchDuration;
    this.overtime = false;
    this.scores = [0, 0];
    this.lastScorer = null;
    this.winner = -1;
    this.endReason = 'normal';
    this.hadHumansOnTeam = [false, false];

    this.simTime = 0;
    this.phaseTimer = 0;
    this.lastKickoffTick = -1;
    this.tickCount = 0;
    this.eventsQueue = [];

    this.clients = new Map(); // clientId -> { id, ws, name, team, color, ready }
    this.cars = new Map();    // carId -> car state
    this.ball = createBall();
    this.padStates = createBoostPadStates();

    // Goal replay ring buffer (last 3 seconds at 30 Hz)
    this.replayBuffer = [];
    this.replayFrames = [];
    this.replayElapsed = 0;
    this.replayCenter = { x: 0, y: 2, z: 0 };
    this.replayScoringTeam = TEAM_BLUE;

    this.botCounter = 0;
    this.botDifficulty = 'pro';

    // Always start with 1 bot on each side? No — start empty in lobby so players choose
    // "Play vs Bot" or invite friends on WiFi. Keep freeplay snappy.
    this.interval = null;
    this.lastStepAt = Date.now();
    this.accumulator = 0;
  }

  startLoop() {
    if (this.interval) return;
    this.lastStepAt = Date.now();
    this.interval = setInterval(() => this.loop(), 1000 / 60);
  }

  stopLoop() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  loop() {
    const now = Date.now();
    const elapsed = Math.min((now - this.lastStepAt) / 1000, 0.08);
    this.lastStepAt = now;
    this.accumulator += elapsed;

    const fixedDt = 1 / MATCH_CFG.tickRate;
    while (this.accumulator >= fixedDt) {
      this.tick(fixedDt);
      this.accumulator -= fixedDt;
    }

    // Send snapshots at 30 Hz
    if (this.tickCount % 2 === 0) {
      this.broadcastSnapshot();
    }
  }

  isColorTaken(color, excludeId = null) {
    for (const [id, car] of this.cars) {
      if (id !== excludeId && car.color === color) return true;
    }
    return false;
  }

  pickFreeColor(preferred, team, excludeId = null) {
    if (CAR_ACCENTS.includes(preferred) && !this.isColorTaken(preferred, excludeId)) {
      return preferred;
    }
    const defaultStart = team === TEAM_BLUE ? 0 : 6;
    for (let i = 0; i < CAR_ACCENTS.length; i++) {
      const c = CAR_ACCENTS[(defaultStart + i) % CAR_ACCENTS.length];
      if (!this.isColorTaken(c, excludeId)) return c;
    }
    return CAR_ACCENTS[defaultStart % CAR_ACCENTS.length];
  }

  addPlayer(clientId, profile = {}) {
    const existing = this.clients.get(clientId);
    const blueCount = this.countTeam(TEAM_BLUE, false);
    const orangeCount = this.countTeam(TEAM_ORANGE, false);
    const autoTeam = blueCount <= orangeCount ? TEAM_BLUE : TEAM_ORANGE;
    const team = profile.team === 0 || profile.team === 1 ? profile.team : autoTeam;
    const name = (profile.name || existing?.name || pickRandomFootballer()).slice(0, 16).trim() || pickRandomFootballer();
    const color = this.pickFreeColor(profile.color, team, clientId);
    const trophies = Math.max(0, Math.min(999999, Math.round(Number(profile.trophies) || 0)));

    this.clients.set(clientId, { id: clientId, name, team, color, ready: false, trophies, lastChatAt: 0 });
    if (!this.hostId || !this.clients.has(this.hostId)) {
      this.hostId = clientId;
    }
    this.lastActivityAt = Date.now();

    const car = createCar(clientId, team, name, color, false);
    car.trophies = trophies;
    this.cars.set(clientId, car);
    this.placeCarAtSpawn(car, this.getTeamSlot(car));
    car.controlsLocked = this.phase === 'kickoff' || this.phase === 'ended';

    this.broadcastLobbyState();
    return car;
  }

  updatePlayer(clientId, patch = {}) {
    const client = this.clients.get(clientId);
    const car = this.cars.get(clientId);
    if (!client || !car) return;

    if (typeof patch.name === 'string') {
      const clean = patch.name.slice(0, 16).trim();
      if (clean) {
        client.name = clean;
        car.name = clean;
      }
    }
    if (patch.team === 0 || patch.team === 1) {
      client.team = patch.team;
      car.team = patch.team;
      if (this.phase === 'lobby') {
        this.placeCarAtSpawn(car, this.getTeamSlot(car));
      }
    }
    if (CAR_ACCENTS.includes(patch.color)) {
      if (this.isColorTaken(patch.color, clientId)) {
        this.sendTo(clientId, {
          type: 'room_error',
          error: 'That color is already taken by another player.',
        });
      } else {
        client.color = patch.color;
        car.color = patch.color;
      }
    }
    if (typeof patch.ready === 'boolean') {
      client.ready = patch.ready;
    }
    if (patch.trophies !== undefined) {
      const tr = Math.max(0, Math.min(999999, Math.round(Number(patch.trophies) || 0)));
      client.trophies = tr;
      car.trophies = tr;
    }
    this.broadcastLobbyState();
  }

  broadcastQuickChat(clientId, chatId) {
    const client = this.clients.get(clientId);
    const car = this.cars.get(clientId);
    if (!client || !car) return;
    const now = Date.now();
    if (now - (client.lastChatAt || 0) < 900) return; // gentle anti-spam cooldown
    const item = QUICK_CHATS.find((q) => q.id === Number(chatId));
    if (!item) return;
    client.lastChatAt = now;
    this.lastActivityAt = now;
    this.broadcast({
      type: 'quick_chat',
      id: clientId,
      name: car.name,
      team: car.team,
      chatId: item.id,
      text: item.text,
      emoji: item.emoji,
      ts: now,
    });
  }

  removePlayer(clientId) {
    this.clients.delete(clientId);
    this.cars.delete(clientId);
    if (this.hostId === clientId) {
      const next = this.clients.keys().next();
      this.hostId = next.done ? null : next.value;
    }
    this.lastActivityAt = Date.now();
    // If no humans remain, reset to lobby cleanly and clear bots
    if (this.clients.size === 0) {
      this.clearBots();
      this.phase = 'lobby';
      this.mode = 'match';
      this.scores = [0, 0];
      this.overtime = false;
      this.endReason = 'normal';
      this.hadHumansOnTeam = [false, false];
      this.timeRemaining = this.matchDuration;
      resetBall(this.ball);
    } else if (
      this.mode === 'match'
      && ['kickoff', 'playing', 'goal', 'replay'].includes(this.phase)
    ) {
      // If all opponents on a team left a human-vs-human match, auto-win for the remaining team!
      const blueHumans = this.countTeam(TEAM_BLUE, false);
      const orangeHumans = this.countTeam(TEAM_ORANGE, false);
      if (this.hadHumansOnTeam[TEAM_ORANGE] && orangeHumans === 0 && blueHumans > 0) {
        this.finishMatch(TEAM_BLUE, 'forfeit');
        return;
      }
      if (this.hadHumansOnTeam[TEAM_BLUE] && blueHumans === 0 && orangeHumans > 0) {
        this.finishMatch(TEAM_ORANGE, 'forfeit');
        return;
      }
    }
    this.broadcastLobbyState();
  }

  touchActivity() {
    this.lastActivityAt = Date.now();
  }

  setInput(clientId, rawInput) {
    const car = this.cars.get(clientId);
    if (!car || car.isBot) return;
    const inp = car.input;
    inp.throttle = Math.max(-1, Math.min(1, Number(rawInput.throttle) || 0));
    inp.steer = Math.max(-1, Math.min(1, Number(rawInput.steer) || 0));
    inp.airPitch = Math.max(-1, Math.min(1, Number(rawInput.airPitch) || 0));
    inp.boost = !!rawInput.boost;
    inp.jump = !!rawInput.jump;
    if (rawInput.jumpPressed) inp.jumpPressed = true;
    inp.powerslide = !!rawInput.powerslide;
    inp.airRoll = !!rawInput.airRoll;
  }

  addBot(team = null) {
    const perTeamMax = Math.max(1, Math.floor(this.maxPlayers / 2));
    const blueCount = this.countTeam(TEAM_BLUE, true);
    const orangeCount = this.countTeam(TEAM_ORANGE, true);
    const targetTeam = team === 0 || team === 1 ? team : (orangeCount < blueCount ? TEAM_ORANGE : TEAM_BLUE);
    if (this.countTeam(targetTeam, true) >= perTeamMax) return null;

    const id = `bot-${++this.botCounter}`;
    const name = BOT_NAMES[(this.botCounter - 1) % BOT_NAMES.length];
    const color = this.pickFreeColor(targetTeam === TEAM_BLUE ? '#38bdf8' : '#ffd000', targetTeam, id);
    const car = createCar(id, targetTeam, name, color, true);
    this.cars.set(id, car);
    this.placeCarAtSpawn(car, this.getTeamSlot(car));
    car.controlsLocked = this.phase === 'kickoff' || this.phase === 'ended';
    this.broadcastLobbyState();
    return car;
  }

  fillBots() {
    const perTeamMax = Math.max(1, Math.floor(this.maxPlayers / 2));
    let added = 0;
    while (this.countTeam(TEAM_BLUE, true) < perTeamMax) {
      if (!this.addBot(TEAM_BLUE)) break;
      added++;
    }
    while (this.countTeam(TEAM_ORANGE, true) < perTeamMax) {
      if (!this.addBot(TEAM_ORANGE)) break;
      added++;
    }
    return added;
  }

  removeBot(team = null) {
    const bots = [...this.cars.values()].filter((c) => c.isBot && (team === null || c.team === team));
    if (bots.length === 0) return;
    const last = bots[bots.length - 1];
    this.cars.delete(last.id);
    this.broadcastLobbyState();
  }

  clearBots() {
    for (const [id, car] of this.cars) {
      if (car.isBot) this.cars.delete(id);
    }
  }

  startMatch(options = {}) {
    const requestedMode = options.mode === 'freeplay' ? 'freeplay' : 'match';
    if (requestedMode === 'match') {
      const blueNow = this.countTeam(TEAM_BLUE, true);
      const orangeNow = this.countTeam(TEAM_ORANGE, true);
      if (options.autoFillBot) {
        if (blueNow === 0) this.addBot(TEAM_BLUE);
        if (orangeNow === 0) this.addBot(TEAM_ORANGE);
      } else if (blueNow === 0 || orangeNow === 0) {
        return {
          ok: false,
          code: 'NEED_PLAYERS',
          error: 'Not enough players — add a bot or wait for an opponent to join.',
        };
      }
    }

    this.lastActivityAt = Date.now();
    this.postGameTimer = 0;
    if (typeof options.duration === 'number' && options.duration >= 60 && options.duration <= 600) {
      this.matchDuration = options.duration;
    }
    if (options.difficulty === 'chill' || options.difficulty === 'pro') {
      this.botDifficulty = options.difficulty;
    }
    this.mode = requestedMode;
    this.scores = [0, 0];
    this.timeRemaining = this.matchDuration;
    this.overtime = false;
    this.winner = -1;
    this.endReason = 'normal';
    this.lastScorer = null;
    this.hadHumansOnTeam = [
      this.countTeam(TEAM_BLUE, false) > 0,
      this.countTeam(TEAM_ORANGE, false) > 0,
    ];

    for (const car of this.cars.values()) {
      car.score = 0;
      car.goals = 0;
      car.shots = 0;
    }

    this.replayBuffer = [];
    if (this.mode === 'freeplay') {
      this.resetAllPositions(100);
      this.phase = 'playing';
      this.setCarsLocked(false);
    } else {
      this.beginKickoff();
    }
    this.broadcastLobbyState();
    return { ok: true };
  }

  returnToLobby() {
    this.phase = 'lobby';
    this.mode = 'match';
    this.overtime = false;
    this.timeRemaining = this.matchDuration;
    this.resetAllPositions(CAR_CFG.startingBoost);
    this.setCarsLocked(false);
    this.broadcastLobbyState();
  }

  resetFreeplayBall() {
    if (this.mode !== 'freeplay') return;
    resetBall(this.ball, 0, this.ball.radius + 0.05, 0);
  }

  countTeam(team, includeBots) {
    let n = 0;
    for (const c of this.cars.values()) {
      if (c.team === team && (includeBots || !c.isBot)) n++;
    }
    return n;
  }

  getTeamSlot(car) {
    const mates = [...this.cars.values()].filter((c) => c.team === car.team);
    const idx = mates.indexOf(car);
    return Math.max(0, idx) % 3;
  }

  placeCarAtSpawn(car, slot, boostAmount = CAR_CFG.startingBoost) {
    const list = KICKOFF_SPAWNS[car.team] || KICKOFF_SPAWNS[TEAM_BLUE];
    const sp = list[slot % list.length];
    resetCar(car, sp.x, CAR_DIM.halfH + 0.1, sp.z, sp.yaw, boostAmount);
  }

  resetAllPositions(boostAmount = CAR_CFG.startingBoost) {
    resetBall(this.ball, 0, this.ball.radius + 0.05, 0);
    for (const p of this.padStates) {
      p.available = true;
      p.timer = 0;
    }
    const slotCount = [0, 0];
    for (const car of this.cars.values()) {
      const slot = slotCount[car.team]++;
      this.placeCarAtSpawn(car, slot, boostAmount);
    }
  }

  setCarsLocked(locked) {
    for (const car of this.cars.values()) {
      car.controlsLocked = locked;
      if (locked) car.input = createEmptyInput();
    }
  }

  beginKickoff() {
    this.resetAllPositions(CAR_CFG.startingBoost);
    this.phase = 'kickoff';
    this.phaseTimer = MATCH_CFG.kickoffDelay;
    this.lastKickoffTick = -1;
    this.setCarsLocked(true);
    this.replayBuffer = [];
    this.eventsQueue.push({ type: 'kickoff_start', seconds: MATCH_CFG.kickoffDelay });
  }

  triggerGoal(scoringTeam) {
    this.scores[scoringTeam]++;
    const ballPos = { x: this.ball.pos.x, y: this.ball.pos.y, z: this.ball.pos.z };
    this.ball.visible = false;
    this.ball.frozen = true;

    // Attribute scorer (last hitting player on scoring team, else own goal)
    let scorerName = scoringTeam === TEAM_BLUE ? 'BLUE TEAM' : 'ORANGE TEAM';
    if (this.ball.lastHitId && this.cars.has(this.ball.lastHitId)) {
      const hitter = this.cars.get(this.ball.lastHitId);
      if (hitter.team === scoringTeam) {
        hitter.goals++;
        hitter.score += 100;
        scorerName = hitter.name;
      } else {
        scorerName = `${hitter.name} (OG)`;
      }
    }
    this.lastScorer = { name: scorerName, team: scoringTeam };

    // Shove every car radially away from the exploding ball (RocketArena MatchManagerActor!)
    for (const car of this.cars.values()) {
      applyExplosionToCar(car, ballPos, CAR_CFG.explosionStrength, CAR_CFG.explosionRadius);
    }

    this.replayCenter = ballPos;
    this.replayScoringTeam = scoringTeam;
    this.replayFrames = this.replayBuffer.slice();
    this.replayElapsed = 0;

    this.phase = 'goal';
    this.phaseTimer = MATCH_CFG.goalExplosionHold;

    this.eventsQueue.push({
      type: 'goal',
      team: scoringTeam,
      scorer: scorerName,
      scores: [...this.scores],
      x: ballPos.x,
      y: ballPos.y,
      z: ballPos.z,
      speed: Math.round(Math.hypot(this.ball.vel.x, this.ball.vel.y, this.ball.vel.z) * 3.6), // km/h feel
    });
    this.broadcastLobbyState();
  }

  recordReplaySample() {
    const carsSnap = {};
    for (const [id, car] of this.cars) {
      carsSnap[id] = {
        p: [round2(car.pos.x), round2(car.pos.y), round2(car.pos.z)],
        q: [round3(car.quat.x), round3(car.quat.y), round3(car.quat.z), round3(car.quat.w)],
        b: car.boostTier,
      };
    }
    this.replayBuffer.push({
      t: this.simTime,
      ball: {
        p: [round2(this.ball.pos.x), round2(this.ball.pos.y), round2(this.ball.pos.z)],
        q: [round3(this.ball.quat.x), round3(this.ball.quat.y), round3(this.ball.quat.z), round3(this.ball.quat.w)],
        v: this.ball.visible,
      },
      cars: carsSnap,
    });
    const maxSamples = Math.ceil(MATCH_CFG.replaySeconds * MATCH_CFG.replaySampleRate) + 4;
    if (this.replayBuffer.length > maxSamples) {
      this.replayBuffer.splice(0, this.replayBuffer.length - maxSamples);
    }
  }

  tick(dt) {
    this.tickCount++;
    this.simTime += dt;

    // Phase timers
    if (this.phase === 'kickoff') {
      this.phaseTimer -= dt;
      const whole = Math.ceil(this.phaseTimer);
      if (whole > 0 && whole !== this.lastKickoffTick) {
        this.lastKickoffTick = whole;
        this.eventsQueue.push({ type: 'countdown', value: whole });
      }
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.setCarsLocked(false);
        this.eventsQueue.push({ type: 'kickoff_go' });
      }
    } else if (this.phase === 'goal') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (this.mode === 'freeplay') {
          this.resetFreeplayBall();
          this.phase = 'playing';
        } else if (this.replayFrames.length > 10) {
          this.phase = 'replay';
          this.replayElapsed = 0;
          const totalReplayDuration = (this.replayFrames.length / MATCH_CFG.replaySampleRate) / MATCH_CFG.replaySpeed;
          this.phaseTimer = totalReplayDuration + MATCH_CFG.replayHoldAfterGoal;
          this.eventsQueue.push({
            type: 'replay_start',
            team: this.replayScoringTeam,
            scorer: this.lastScorer?.name || '',
            cx: this.replayCenter.x,
            cy: this.replayCenter.y,
            cz: this.replayCenter.z,
          });
        } else {
          this.afterGoalSequence();
        }
      }
    } else if (this.phase === 'replay') {
      this.replayElapsed += dt;
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.eventsQueue.push({ type: 'replay_end' });
        this.afterGoalSequence();
      }
    } else if (this.phase === 'ended') {
      if (this.postGameTimer > 0) {
        this.postGameTimer -= dt;
        if (this.postGameTimer <= 0) {
          this.returnToLobby();
          return;
        }
      }
    } else if (this.phase === 'lobby') {
      if (this.clients.size > 0 && Date.now() - this.lastActivityAt > IDLE_CLOSE_MS) {
        this.onIdleClose?.();
        return;
      }
    } else if (this.phase === 'playing' && this.mode === 'match') {
      if (this.overtime) {
        this.timeRemaining += dt; // counts UP in overtime
      } else {
        this.timeRemaining = Math.max(0, this.timeRemaining - dt);
        // End match on zero (golden goal / tie -> overtime!)
        if (this.timeRemaining <= 0) {
          // Wait until ball touches floor for classic Rocket League zero-second drama!
          const ballOnGround = this.ball.pos.y <= this.ball.radius + 0.25;
          if (ballOnGround) {
            if (this.scores[0] === this.scores[1]) {
              this.overtime = true;
              this.timeRemaining = 0;
              this.eventsQueue.push({ type: 'overtime' });
            } else {
              this.finishMatch();
            }
          }
        }
      }
    }

    // Don't simulate physics during replay playback
    if (this.phase === 'replay') return;

    // Bot decisions
    const carList = [...this.cars.values()];
    for (const car of carList) {
      if (car.isBot) {
        car.input = computeBotInput(car, this.ball, this.padStates, this.simTime, this.phase, this.botDifficulty);
      }
    }

    // Step cars
    for (const car of carList) {
      stepCar(car, dt, this.simTime, this.eventsQueue);
    }

    // Car vs Car bumps
    for (let i = 0; i < carList.length; i++) {
      for (let j = i + 1; j < carList.length; j++) {
        resolveCarCarCollision(carList[i], carList[j], this.eventsQueue);
      }
    }

    // Ball & car-ball strikes
    stepBall(this.ball, dt);
    const evStart = this.eventsQueue.length;
    for (const car of carList) {
      resolveCarBallCollision(car, this.ball, this.simTime, this.eventsQueue);
    }
    // Award +10 points for clean ball touches (like Rocket League touches/shots!)
    for (let i = evStart; i < this.eventsQueue.length; i++) {
      const ev = this.eventsQueue[i];
      if (ev.type === 'strike' && ev.id && this.cars.has(ev.id)) {
        const hitter = this.cars.get(ev.id);
        hitter.score += ev.power >= 18 ? 10 : 4;
      }
    }

    // Boost pads
    stepBoostPads(this.padStates, carList, dt, this.eventsQueue);

    // Goal detection (in playing or freeplay mode)
    if ((this.phase === 'playing') && this.ball.visible) {
      const scored = checkGoalScored(this.ball.pos, this.ball.radius);
      if (scored !== -1) {
        this.triggerGoal(scored);
      }
    }

    // Record replay sample at 30 Hz during live play
    if (this.tickCount % 2 === 0 && (this.phase === 'playing' || this.phase === 'goal')) {
      this.recordReplaySample();
    }
  }

  afterGoalSequence() {
    if (this.overtime) {
      this.finishMatch();
    } else if (this.timeRemaining <= 0 && this.scores[0] !== this.scores[1]) {
      this.finishMatch();
    } else {
      this.beginKickoff();
    }
  }

  finishMatch(forcedWinner = null, reason = 'normal') {
    this.phase = 'ended';
    this.postGameTimer = POST_GAME_SECONDS;
    this.lastActivityAt = Date.now();
    this.endReason = reason;
    this.winner = forcedWinner !== null
      ? forcedWinner
      : (this.scores[0] > this.scores[1] ? 0 : this.scores[1] > this.scores[0] ? 1 : -1);
    this.setCarsLocked(true);
    this.eventsQueue.push({
      type: 'match_end',
      winner: this.winner,
      reason: this.endReason,
      scores: [...this.scores],
      postGameSeconds: POST_GAME_SECONDS,
    });
    this.broadcastLobbyState();
  }

  getReplayFrameAtPlayback() {
    if (this.replayFrames.length === 0) return null;
    const fIdx = Math.min(
      this.replayFrames.length - 1,
      Math.floor(this.replayElapsed * MATCH_CFG.replaySpeed * MATCH_CFG.replaySampleRate),
    );
    return this.replayFrames[fIdx];
  }

  broadcastSnapshot() {
    const events = this.eventsQueue.length > 0 ? this.eventsQueue.splice(0) : null;

    if (this.phase === 'replay') {
      const rf = this.getReplayFrameAtPlayback();
      if (rf) {
        this.broadcast({
          type: 'state',
          t: round2(this.simTime),
          phase: 'replay',
          mode: this.mode,
          scores: this.scores,
          clock: Math.round(this.timeRemaining),
          ot: this.overtime,
          ball: rf.ball,
          cars: Object.fromEntries(
            Object.entries(rf.cars).map(([id, c]) => {
              const live = this.cars.get(id);
              return [id, {
                ...c,
                ws: 0,
                sp: 0,
                boost: 100,
                sl: false,
                team: live?.team ?? 0,
                name: live?.name ?? '',
                color: live?.color ?? '#00f0ff',
                goals: live?.goals ?? 0,
                score: live?.score ?? 0,
              }];
            }),
          ),
          pads: this.padStates.map((p) => (p.available ? 1 : 0)),
          replay: {
            cx: this.replayCenter.x,
            cy: this.replayCenter.y,
            cz: this.replayCenter.z,
            team: this.replayScoringTeam,
            scorer: this.lastScorer?.name || '',
            progress: Math.min(1, this.replayElapsed / Math.max(0.1, (this.replayFrames.length / MATCH_CFG.replaySampleRate) / MATCH_CFG.replaySpeed)),
          },
          events,
        });
        return;
      }
    }

    const cars = {};
    for (const [id, car] of this.cars) {
      cars[id] = {
        p: [round2(car.pos.x), round2(car.pos.y), round2(car.pos.z)],
        v: [round2(car.vel.x), round2(car.vel.y), round2(car.vel.z)],
        q: [round3(car.quat.x), round3(car.quat.y), round3(car.quat.z), round3(car.quat.w)],
        ws: round2(car.wheelSteer),
        sp: round2(car.wheelSpin),
        b: car.boostTier,
        boost: Math.round(car.boost),
        sl: car.sliding,
        st: car.stuck,
        team: car.team,
        name: car.name,
        color: car.color,
        bot: car.isBot,
        goals: car.goals,
        score: car.score,
        trophies: car.trophies || 0,
      };
    }

    this.broadcast({
      type: 'state',
      t: round2(this.simTime),
      phase: this.phase,
      mode: this.mode,
      scores: this.scores,
      clock: Math.round(this.timeRemaining),
      ot: this.overtime,
      winner: this.phase === 'ended' ? this.winner : -1,
      endReason: this.phase === 'ended' ? this.endReason : 'normal',
      postGame: this.phase === 'ended' ? Math.max(0, Math.ceil(this.postGameTimer)) : 0,
      ball: {
        p: [round2(this.ball.pos.x), round2(this.ball.pos.y), round2(this.ball.pos.z)],
        v: [round2(this.ball.vel.x), round2(this.ball.vel.y), round2(this.ball.vel.z)],
        q: [round3(this.ball.quat.x), round3(this.ball.quat.y), round3(this.ball.quat.z), round3(this.ball.quat.w)],
        vis: this.ball.visible,
      },
      cars,
      pads: this.padStates.map((p) => (p.available ? 1 : 0)),
      events,
    });
  }

  getSummary() {
    return {
      id: this.id,
      name: this.name,
      phase: this.phase,
      mode: this.mode,
      scores: [...this.scores],
      humans: this.clients.size,
      totalCars: this.cars.size,
      maxPlayers: this.maxPlayers,
      hasPassword: this.hasPassword,
      hostName: this.clients.get(this.hostId)?.name || '',
    };
  }

  getLobbyPayload() {
    const players = [...this.cars.values()].map((c) => ({
      id: c.id,
      name: c.name,
      team: c.team,
      color: c.color,
      isBot: c.isBot,
      isHost: c.id === this.hostId,
      ready: this.clients.get(c.id)?.ready ?? c.isBot,
      goals: c.goals,
      score: c.score,
      trophies: c.trophies || 0,
    }));
    return {
      type: 'lobby',
      roomId: this.id,
      roomName: this.name,
      hostId: this.hostId,
      hasPassword: this.hasPassword,
      maxPlayers: this.maxPlayers,
      phase: this.phase,
      mode: this.mode,
      duration: this.matchDuration,
      difficulty: this.botDifficulty,
      scores: this.scores,
      winner: this.winner,
      players,
    };
  }

  broadcastLobbyState() {
    this.broadcast(this.getLobbyPayload());
    this.onChange?.();
  }
}
