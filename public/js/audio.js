// Procedural Web Audio API synthesizer — zero external audio files, works completely offline over WiFi!

export function createAudioEngine() {
  let ctx = null;
  let unlocked = false;
  let muted = false;

  let engineOsc = null;
  let engineGain = null;
  let boostGain = null;
  let boostFilter = null;

  function ensureUnlocked() {
    if (unlocked) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume();

      // Continuous subtle engine oscillator
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;

      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 260;

      engineGain = ctx.createGain();
      engineGain.gain.value = 0;

      engineOsc.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(ctx.destination);
      engineOsc.start();

      // Continuous filtered white noise for boost jet
      const bufSize = ctx.sampleRate * 1.5;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      const boostSrc = ctx.createBufferSource();
      boostSrc.buffer = noiseBuf;
      boostSrc.loop = true;

      boostFilter = ctx.createBiquadFilter();
      boostFilter.type = 'bandpass';
      boostFilter.frequency.value = 600;
      boostFilter.Q.value = 0.7;

      boostGain = ctx.createGain();
      boostGain.gain.value = 0;

      boostSrc.connect(boostFilter);
      boostFilter.connect(boostGain);
      boostGain.connect(ctx.destination);
      boostSrc.start();

      unlocked = true;
      return true;
    } catch {
      return false;
    }
  }

  function tone(freqStart, freqEnd, dur, type = 'sine', vol = 0.16) {
    if (muted || !unlocked || !ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    }
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function noiseBurst(dur, freq, vol = 0.2) {
    if (muted || !unlocked || !ctx) return;
    const t = ctx.currentTime;
    const n = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(120, t + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(f);
    f.connect(g);
    g.connect(ctx.destination);
    src.start(t);
  }

  return {
    unlock: ensureUnlocked,
    setMuted(m) {
      muted = m;
      if (muted && engineGain && boostGain && ctx) {
        engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
        boostGain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
      }
    },
    isMuted: () => muted,
    updateCar(speedNorm, boostTier, active) {
      if (!unlocked || !ctx || !engineOsc) return;
      const t = ctx.currentTime;
      if (muted || !active) {
        engineGain.gain.setTargetAtTime(0, t, 0.06);
        boostGain.gain.setTargetAtTime(0, t, 0.06);
        return;
      }
      engineOsc.frequency.setTargetAtTime(52 + speedNorm * 135, t, 0.05);
      engineGain.gain.setTargetAtTime(0.025 + speedNorm * 0.045, t, 0.06);

      const bVol = boostTier === 2 ? 0.14 : boostTier === 1 ? 0.1 : 0;
      boostGain.gain.setTargetAtTime(bVol, t, 0.04);
      boostFilter.frequency.setTargetAtTime(boostTier === 2 ? 1200 : 750, t, 0.05);
    },
    playJump() {
      tone(150, 320, 0.13, 'triangle', 0.14);
    },
    playFlip() {
      tone(220, 95, 0.18, 'sawtooth', 0.11);
      noiseBurst(0.14, 900, 0.12);
    },
    playSupersonic() {
      noiseBurst(0.28, 1800, 0.2);
      tone(180, 620, 0.25, 'sine', 0.12);
    },
    playStrike(power = 15, tier = 0) {
      const p = Math.min(1, power / 36);
      tone(135 + tier * 35, 48, 0.16, 'triangle', 0.16 + p * 0.18);
      noiseBurst(0.12, 800 + p * 1600, 0.12 + p * 0.16);
    },
    playPad(big) {
      if (big) {
        tone(520, 880, 0.18, 'sine', 0.13);
        setTimeout(() => tone(780, 1180, 0.22, 'sine', 0.1), 70);
      } else {
        tone(640, 880, 0.09, 'sine', 0.07);
      }
    },
    playCountdown(n) {
      tone(n === 0 ? 880 : 440, n === 0 ? 940 : 440, n === 0 ? 0.42 : 0.18, 'triangle', n === 0 ? 0.2 : 0.14);
    },
    playGoal() {
      // Big stadium blast + brassy horn chord
      noiseBurst(1.1, 1400, 0.34);
      tone(130.8, 128, 0.95, 'sawtooth', 0.14);
      tone(196.0, 194, 0.95, 'sawtooth', 0.12);
      tone(261.6, 258, 0.95, 'triangle', 0.12);
    },
    playWhistle() {
      tone(1750, 1880, 0.22, 'sine', 0.1);
      setTimeout(() => tone(1720, 1850, 0.35, 'sine', 0.1), 260);
    },
    playVictoryFanfare() {
      // Triumphant ascending stadium brass arpeggio + final chord
      const seq = [
        [261.6, 0, 0.18, 0.11],
        [329.6, 110, 0.18, 0.11],
        [392.0, 220, 0.22, 0.12],
        [523.3, 360, 0.72, 0.14],
        [659.3, 380, 0.7, 0.1],
        [392.0, 380, 0.7, 0.09],
      ];
      seq.forEach(([freq, delay, dur, vol]) => {
        setTimeout(() => tone(freq, freq * 1.008, dur, 'triangle', vol), delay);
      });
      setTimeout(() => noiseBurst(0.55, 1600, 0.16), 340);
    },
    playQuickChat() {
      tone(660, 880, 0.08, 'sine', 0.075);
      setTimeout(() => tone(990, 1080, 0.09, 'sine', 0.055), 55);
    },
  };
}
