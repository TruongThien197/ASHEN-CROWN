import { MAX_CONCURRENT_SFX, type AudioEnginePort, type AudioSettings } from './audio-port';

export interface WebAudioEngineOptions {
  readonly initialSettings?: AudioSettings;
  readonly audioContextFactory?: () => AudioContext | null;
  readonly nowSec?: () => number;
}

export interface WebAudioEngine extends AudioEnginePort {
  getActiveVoiceCount(): number;
  getSettings(): AudioSettings;
  getCurrentAmbienceZone(): string | null;
  isUnlocked(): boolean;
  isSupported(): boolean;
}

const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  master: 0.85,
  ambience: 0.65,
  sfx: 0.85,
  muted: false,
};

const SFX_PRIORITY_MAP: Readonly<Record<string, number>> = {
  'parry-perfect': 100,
  'boss-phase-shatter': 98,
  'boss-curse-pulse': 96,
  'unblockable-cue': 95,
  'boss-victory': 92,
  'parry-normal': 90,
  'enemy-telegraph': 85,
  'guard-break': 80,
  'ashen-strike': 75,
  'ember-shield': 75,
  'hit-heavy': 70,
  'hit-light': 65,
  'shortcut-open': 62,
  'guard-block': 60,
  'heal-flask': 55,
  'quest-update': 52,
  'shrine-rest': 50,
  'dodge-cloth': 45,
  'sword-swing': 40,
  'ui-click': 30,
  'footstep-armor': 25,
  'footstep-leather': 25,
  'ui-hover': 15,
};

export interface ZoneAmbienceProfile {
  readonly baseHz: number;
  readonly harmonicRatio: number;
  readonly oscAType: OscillatorType;
  readonly oscBType: OscillatorType;
  readonly droneGain: number;
  readonly filterType: BiquadFilterType;
  readonly filterFreqHz: number;
  readonly filterQ: number;
  readonly windGain: number;
}

const DEFAULT_AMBIENCE_PROFILE: ZoneAmbienceProfile = {
  baseHz: 54,
  harmonicRatio: 1.5,
  oscAType: 'sine',
  oscBType: 'triangle',
  droneGain: 0.052,
  filterType: 'lowpass',
  filterFreqHz: 240,
  filterQ: 0.8,
  windGain: 0.035,
};

const ZONE_AMBIENCE_PROFILES: Readonly<Record<string, ZoneAmbienceProfile>> = {
  'hub-last-hearth': {
    baseHz: 65.41,
    harmonicRatio: 1.5,
    oscAType: 'sine',
    oscBType: 'triangle',
    droneGain: 0.055,
    filterType: 'lowpass',
    filterFreqHz: 360,
    filterQ: 0.7,
    windGain: 0.04,
  },
  'subzone-village': {
    baseHz: 55.0,
    harmonicRatio: 1.498,
    oscAType: 'sine',
    oscBType: 'triangle',
    droneGain: 0.048,
    filterType: 'bandpass',
    filterFreqHz: 260,
    filterQ: 1.4,
    windGain: 0.042,
  },
  'subzone-woods': {
    baseHz: 51.91,
    harmonicRatio: 1.414,
    oscAType: 'sine',
    oscBType: 'sine',
    droneGain: 0.045,
    filterType: 'bandpass',
    filterFreqHz: 420,
    filterQ: 2.1,
    windGain: 0.048,
  },
  'subzone-chapel': {
    baseHz: 61.74,
    harmonicRatio: 1.5,
    oscAType: 'triangle',
    oscBType: 'sine',
    droneGain: 0.06,
    filterType: 'lowpass',
    filterFreqHz: 300,
    filterQ: 1.1,
    windGain: 0.032,
  },
  'dungeon-crypt': {
    baseHz: 43.65,
    harmonicRatio: 1.335,
    oscAType: 'sine',
    oscBType: 'sawtooth',
    droneGain: 0.062,
    filterType: 'lowpass',
    filterFreqHz: 185,
    filterQ: 1.8,
    windGain: 0.028,
  },
};

export function getZoneAmbienceProfile(zoneId: string): ZoneAmbienceProfile {
  return ZONE_AMBIENCE_PROFILES[zoneId] ?? DEFAULT_AMBIENCE_PROFILE;
}

const DEFAULT_SFX_PRIORITY = 30;

interface ActiveVoice {
  readonly id: string;
  readonly priority: number;
  readonly startedAtSec: number;
  readonly endsAtSec: number;
  stop(): void;
}

interface AmbienceHandle {
  readonly zoneId: string;
  stop(): void;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  return Math.max(-1, Math.min(1, pan));
}

function resolveBrowserAudioContextFactory(): (() => AudioContext | null) | null {
  if (typeof globalThis === 'undefined') {
    return null;
  }
  const g = globalThis as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  return () => new Ctor();
}

export function getSfxPriority(id: string): number {
  return SFX_PRIORITY_MAP[id] ?? DEFAULT_SFX_PRIORITY;
}

export function createWebAudioEngine(options: WebAudioEngineOptions = {}): WebAudioEngine {
  let settings: AudioSettings = {
    master: clamp01(options.initialSettings?.master ?? DEFAULT_AUDIO_SETTINGS.master),
    ambience: clamp01(options.initialSettings?.ambience ?? DEFAULT_AUDIO_SETTINGS.ambience),
    sfx: clamp01(options.initialSettings?.sfx ?? DEFAULT_AUDIO_SETTINGS.sfx),
    muted: Boolean(options.initialSettings?.muted ?? DEFAULT_AUDIO_SETTINGS.muted),
  };

  const contextFactory = options.audioContextFactory ?? resolveBrowserAudioContextFactory();
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let sfxGain: GainNode | null = null;
  let ambienceGain: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let disposed = false;
  let unlocked = false;
  let currentAmbienceZone: string | null = null;
  let activeAmbience: AmbienceHandle | null = null;
  let simulatedTimeSec = 0;

  const activeVoices: ActiveVoice[] = [];

  function getNowSec(): number {
    if (options.nowSec) {
      return options.nowSec();
    }
    if (ctx) {
      return ctx.currentTime;
    }
    simulatedTimeSec += 0.001;
    return simulatedTimeSec;
  }

  function applyBusGains(): void {
    if (!ctx || !masterGain || !sfxGain || !ambienceGain) {
      return;
    }
    const now = ctx.currentTime;
    const masterLevel = settings.muted ? 0 : settings.master;
    masterGain.gain.setValueAtTime(masterLevel, now);
    sfxGain.gain.setValueAtTime(settings.sfx, now);
    ambienceGain.gain.setValueAtTime(settings.ambience, now);
  }

  function ensureContext(): boolean {
    if (disposed) {
      return false;
    }
    if (ctx) {
      return true;
    }
    if (!contextFactory) {
      return false;
    }
    try {
      const created = contextFactory();
      if (!created) {
        return false;
      }
      ctx = created;
      masterGain = ctx.createGain();
      sfxGain = ctx.createGain();
      ambienceGain = ctx.createGain();

      sfxGain.connect(masterGain);
      ambienceGain.connect(masterGain);
      masterGain.connect(ctx.destination);

      // Build deterministic procedural white-noise buffer once (1.0s)
      const sampleRate = ctx.sampleRate || 44100;
      const length = Math.max(1024, Math.floor(sampleRate));
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const channelData = buffer.getChannelData(0);
      let seed = 0x13579bdf;
      for (let i = 0; i < length; i += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        channelData[i] = (seed / 0xffffffff) * 2 - 1;
      }
      noiseBuffer = buffer;
      applyBusGains();
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function pruneExpiredVoices(nowSec: number): void {
    for (let i = activeVoices.length - 1; i >= 0; i -= 1) {
      const voice = activeVoices[i];
      if (!voice || voice.endsAtSec <= nowSec) {
        activeVoices.splice(i, 1);
      }
    }
  }

  function findEvictionIndex(newPriority: number): number {
    let lowestIndex = -1;
    let lowestPriority = Number.POSITIVE_INFINITY;
    let oldestStart = Number.POSITIVE_INFINITY;

    for (let i = 0; i < activeVoices.length; i += 1) {
      const v = activeVoices[i];
      if (!v) continue;
      if (
        v.priority < lowestPriority ||
        (v.priority === lowestPriority && v.startedAtSec < oldestStart)
      ) {
        lowestPriority = v.priority;
        oldestStart = v.startedAtSec;
        lowestIndex = i;
      }
    }

    if (lowestIndex === -1) {
      return -1;
    }
    if (newPriority < lowestPriority) {
      return -1;
    }
    return lowestIndex;
  }

  function createDestinationChain(pan: number): {
    readonly input: AudioNode;
    cleanup(): void;
  } | null {
    if (!ctx || !sfxGain) {
      return null;
    }
    if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.01) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clampPan(pan), ctx.currentTime);
      panner.connect(sfxGain);
      return {
        input: panner,
        cleanup: () => {
          try {
            panner.disconnect();
          } catch {
            // ignore disconnect errors on closed nodes
          }
        },
      };
    }
    return {
      input: sfxGain,
      cleanup: () => undefined,
    };
  }

  function spawnOscillatorVoice(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    peakGain: number,
    output: AudioNode,
    startTime: number,
  ): () => void {
    if (!ctx) return () => undefined;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + durationSec);
    }
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
    osc.connect(env);
    env.connect(output);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
    return () => {
      try {
        osc.stop();
        osc.disconnect();
        env.disconnect();
      } catch {
        // already stopped
      }
    };
  }

  function spawnNoiseVoice(
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    durationSec: number,
    peakGain: number,
    output: AudioNode,
    startTime: number,
  ): () => void {
    if (!ctx || !noiseBuffer) return () => undefined;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, startFreq), startTime);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + durationSec);
    }
    filter.Q.setValueAtTime(q, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    src.connect(filter);
    filter.connect(env);
    env.connect(output);
    src.start(startTime);
    src.stop(startTime + durationSec + 0.02);

    return () => {
      try {
        src.stop();
        src.disconnect();
        filter.disconnect();
        env.disconnect();
      } catch {
        // already stopped
      }
    };
  }

  function synthesizeCue(id: string, intensity: number, pan: number): ActiveVoice {
    const nowSec = getNowSec();
    const priority = getSfxPriority(id);
    const level = clamp01(intensity);

    if (!ctx || !sfxGain) {
      return {
        id,
        priority,
        startedAtSec: nowSec,
        endsAtSec: nowSec + 0.15,
        stop: () => undefined,
      };
    }

    const startTime = ctx.currentTime;
    const chain = createDestinationChain(pan);
    const out = chain ? chain.input : sfxGain;
    const stoppers: Array<() => void> = [];
    let durationSec: number;

    switch (id) {
      case 'parry-perfect': {
        durationSec = 0.52;
        stoppers.push(
          spawnOscillatorVoice('sine', 1180, 1170, 0.5, 0.28 * level, out, startTime),
          spawnOscillatorVoice('triangle', 1770, 1755, 0.46, 0.22 * level, out, startTime),
          spawnOscillatorVoice('sine', 2650, 2610, 0.38, 0.16 * level, out, startTime),
          spawnNoiseVoice('highpass', 2400, 1800, 2.5, 0.08, 0.18 * level, out, startTime),
        );
        break;
      }
      case 'boss-phase-shatter': {
        durationSec = 0.78;
        stoppers.push(
          spawnOscillatorVoice('sine', 95, 32, 0.72, 0.36 * level, out, startTime),
          spawnOscillatorVoice('triangle', 740, 280, 0.45, 0.24 * level, out, startTime),
          spawnOscillatorVoice('sawtooth', 1180, 410, 0.36, 0.18 * level, out, startTime + 0.02),
          spawnNoiseVoice('bandpass', 2200, 520, 1.6, 0.42, 0.28 * level, out, startTime),
        );
        break;
      }
      case 'boss-curse-pulse': {
        durationSec = 0.65;
        stoppers.push(
          spawnOscillatorVoice('sawtooth', 155, 142, 0.58, 0.22 * level, out, startTime),
          spawnOscillatorVoice('triangle', 220, 208, 0.55, 0.18 * level, out, startTime),
          spawnOscillatorVoice('sine', 640, 960, 0.44, 0.2 * level, out, startTime + 0.06),
          spawnNoiseVoice('bandpass', 1100, 2100, 2.4, 0.4, 0.12 * level, out, startTime),
        );
        break;
      }
      case 'boss-victory': {
        durationSec = 1.25;
        stoppers.push(
          spawnOscillatorVoice('sine', 110, 110, 1.2, 0.24 * level, out, startTime),
          spawnOscillatorVoice('triangle', 165, 165, 1.15, 0.18 * level, out, startTime + 0.04),
          spawnOscillatorVoice('sine', 220, 220, 1.1, 0.16 * level, out, startTime + 0.08),
          spawnOscillatorVoice('sine', 277.18, 277.18, 1.0, 0.14 * level, out, startTime + 0.14),
          spawnOscillatorVoice('sine', 330, 330, 0.95, 0.12 * level, out, startTime + 0.2),
          spawnNoiseVoice('highpass', 1400, 2200, 1.2, 0.6, 0.06 * level, out, startTime + 0.1),
        );
        break;
      }
      case 'shortcut-open': {
        durationSec = 0.54;
        stoppers.push(
          spawnOscillatorVoice('triangle', 180, 75, 0.12, 0.24 * level, out, startTime),
          spawnOscillatorVoice('triangle', 195, 82, 0.12, 0.24 * level, out, startTime + 0.14),
          spawnOscillatorVoice('triangle', 165, 68, 0.16, 0.26 * level, out, startTime + 0.28),
          spawnNoiseVoice('bandpass', 520, 240, 1.8, 0.48, 0.2 * level, out, startTime),
        );
        break;
      }
      case 'quest-update': {
        durationSec = 0.48;
        stoppers.push(
          spawnNoiseVoice('bandpass', 1400, 900, 1.2, 0.14, 0.09 * level, out, startTime),
          spawnOscillatorVoice('sine', 587.33, 587.33, 0.38, 0.16 * level, out, startTime + 0.03),
          spawnOscillatorVoice('sine', 880, 880, 0.36, 0.12 * level, out, startTime + 0.09),
        );
        break;
      }
      case 'ui-hover': {
        durationSec = 0.035;
        stoppers.push(spawnOscillatorVoice('sine', 420, 300, 0.03, 0.05 * level, out, startTime));
        break;
      }
      case 'parry-normal': {
        durationSec = 0.26;
        stoppers.push(
          spawnOscillatorVoice('triangle', 920, 880, 0.25, 0.24 * level, out, startTime),
          spawnOscillatorVoice('sine', 1380, 1320, 0.22, 0.16 * level, out, startTime),
          spawnNoiseVoice('bandpass', 1800, 1100, 2.0, 0.07, 0.15 * level, out, startTime),
        );
        break;
      }
      case 'unblockable-cue': {
        durationSec = 0.34;
        stoppers.push(
          spawnOscillatorVoice('sawtooth', 190, 145, 0.32, 0.2 * level, out, startTime),
          spawnOscillatorVoice('sine', 880, 740, 0.28, 0.22 * level, out, startTime),
        );
        break;
      }
      case 'enemy-telegraph': {
        durationSec = 0.22;
        stoppers.push(
          spawnOscillatorVoice('triangle', 380, 680, 0.21, 0.18 * level, out, startTime),
          spawnNoiseVoice('bandpass', 900, 1600, 3.0, 0.18, 0.08 * level, out, startTime),
        );
        break;
      }
      case 'guard-break': {
        durationSec = 0.34;
        stoppers.push(
          spawnOscillatorVoice('sawtooth', 260, 62, 0.32, 0.28 * level, out, startTime),
          spawnNoiseVoice('bandpass', 1200, 300, 1.4, 0.28, 0.32 * level, out, startTime),
        );
        break;
      }
      case 'guard-block': {
        durationSec = 0.16;
        stoppers.push(
          spawnOscillatorVoice('triangle', 240, 85, 0.15, 0.25 * level, out, startTime),
          spawnOscillatorVoice('sine', 620, 420, 0.12, 0.14 * level, out, startTime),
          spawnNoiseVoice('lowpass', 1100, 450, 1.5, 0.09, 0.2 * level, out, startTime),
        );
        break;
      }
      case 'hit-heavy': {
        durationSec = 0.22;
        stoppers.push(
          spawnOscillatorVoice('triangle', 115, 36, 0.2, 0.36 * level, out, startTime),
          spawnNoiseVoice('lowpass', 1300, 260, 1.2, 0.17, 0.32 * level, out, startTime),
        );
        break;
      }
      case 'hit-light': {
        durationSec = 0.12;
        stoppers.push(
          spawnOscillatorVoice('triangle', 145, 55, 0.11, 0.28 * level, out, startTime),
          spawnNoiseVoice('lowpass', 1500, 420, 1.0, 0.09, 0.24 * level, out, startTime),
        );
        break;
      }
      case 'sword-swing': {
        durationSec = 0.14;
        stoppers.push(
          spawnNoiseVoice('bandpass', 950, 320, 1.8, 0.13, 0.2 * level, out, startTime),
        );
        break;
      }
      case 'dodge-cloth': {
        durationSec = 0.18;
        stoppers.push(
          spawnNoiseVoice('bandpass', 420, 820, 1.2, 0.17, 0.18 * level, out, startTime),
        );
        break;
      }
      case 'footstep-armor': {
        durationSec = 0.08;
        stoppers.push(
          spawnOscillatorVoice('sine', 210, 95, 0.06, 0.1 * level, out, startTime),
          spawnNoiseVoice('bandpass', 1200, 600, 2.2, 0.07, 0.1 * level, out, startTime),
        );
        break;
      }
      case 'footstep-leather': {
        durationSec = 0.07;
        stoppers.push(
          spawnNoiseVoice('lowpass', 360, 160, 1.0, 0.065, 0.12 * level, out, startTime),
        );
        break;
      }
      case 'heal-flask': {
        durationSec = 0.42;
        stoppers.push(
          spawnOscillatorVoice('sine', 440, 660, 0.4, 0.18 * level, out, startTime),
          spawnOscillatorVoice('sine', 660, 880, 0.35, 0.14 * level, out, startTime + 0.05),
          spawnNoiseVoice('highpass', 1600, 2600, 1.5, 0.24, 0.07 * level, out, startTime),
        );
        break;
      }
      case 'ashen-strike': {
        durationSec = 0.38;
        stoppers.push(
          spawnOscillatorVoice('sawtooth', 160, 52, 0.35, 0.3 * level, out, startTime),
          spawnNoiseVoice('bandpass', 1400, 380, 1.3, 0.34, 0.28 * level, out, startTime),
        );
        break;
      }
      case 'ember-shield': {
        durationSec = 0.42;
        stoppers.push(
          spawnOscillatorVoice('sine', 260, 390, 0.4, 0.18 * level, out, startTime),
          spawnOscillatorVoice('triangle', 390, 520, 0.38, 0.14 * level, out, startTime),
        );
        break;
      }
      case 'shrine-rest': {
        durationSec = 0.7;
        stoppers.push(
          spawnOscillatorVoice('sine', 220, 220, 0.68, 0.18 * level, out, startTime),
          spawnOscillatorVoice('sine', 330, 330, 0.65, 0.14 * level, out, startTime),
          spawnOscillatorVoice('sine', 440, 440, 0.6, 0.1 * level, out, startTime),
        );
        break;
      }
      case 'ui-click':
      default: {
        durationSec = 0.06;
        stoppers.push(spawnOscillatorVoice('sine', 520, 360, 0.045, 0.12 * level, out, startTime));
        break;
      }
    }

    return {
      id,
      priority,
      startedAtSec: nowSec,
      endsAtSec: nowSec + durationSec,
      stop: () => {
        for (const fn of stoppers) {
          fn();
        }
        chain?.cleanup();
      },
    };
  }

  return {
    async unlock(): Promise<void> {
      if (disposed) return;
      ensureContext();
      if (ctx && ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // Ignore headless AudioContext resume errors
        }
      }
      unlocked = true;
    },

    playSfx(id: string, intensity = 0.85, pan = 0): void {
      if (disposed) return;
      ensureContext();
      const nowSec = getNowSec();
      pruneExpiredVoices(nowSec);

      const priority = getSfxPriority(id);
      if (activeVoices.length >= MAX_CONCURRENT_SFX) {
        const evictIdx = findEvictionIndex(priority);
        if (evictIdx < 0) {
          return;
        }
        const victim = activeVoices[evictIdx];
        if (victim) {
          victim.stop();
        }
        activeVoices.splice(evictIdx, 1);
      }

      try {
        const voice = synthesizeCue(id, intensity, pan);
        activeVoices.push(voice);
      } catch {
        // Ignore headless WebAudio synthesis errors
      }
    },

    setAmbience(zoneId: string | null): void {
      if (disposed) return;
      if (currentAmbienceZone === zoneId) {
        return;
      }
      activeAmbience?.stop();
      activeAmbience = null;
      currentAmbienceZone = zoneId;

      if (zoneId === null) {
        return;
      }

      ensureContext();
      if (!ctx || !ambienceGain || !noiseBuffer) {
        return;
      }

      try {
        const now = ctx.currentTime;
        const profile = getZoneAmbienceProfile(zoneId);

        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        const droneGain = ctx.createGain();
        const windSrc = ctx.createBufferSource();
        const windFilter = ctx.createBiquadFilter();
        const windGain = ctx.createGain();

        oscA.type = profile.oscAType;
        oscA.frequency.setValueAtTime(profile.baseHz, now);
        oscB.type = profile.oscBType;
        oscB.frequency.setValueAtTime(profile.baseHz * profile.harmonicRatio, now);

        droneGain.gain.setValueAtTime(profile.droneGain, now);
        oscA.connect(droneGain);
        oscB.connect(droneGain);
        droneGain.connect(ambienceGain);

        windSrc.buffer = noiseBuffer;
        windSrc.loop = true;
        windFilter.type = profile.filterType;
        windFilter.frequency.setValueAtTime(profile.filterFreqHz, now);
        windFilter.Q.setValueAtTime(profile.filterQ, now);
        windGain.gain.setValueAtTime(profile.windGain, now);
        windSrc.connect(windFilter);
        windFilter.connect(windGain);
        windGain.connect(ambienceGain);

        oscA.start(now);
        oscB.start(now);
        windSrc.start(now);

        activeAmbience = {
          zoneId,
          stop: () => {
            try {
              oscA.stop();
              oscB.stop();
              windSrc.stop();
              oscA.disconnect();
              oscB.disconnect();
              droneGain.disconnect();
              windSrc.disconnect();
              windFilter.disconnect();
              windGain.disconnect();
            } catch {
              // already stopped
            }
          },
        };
      } catch {
        activeAmbience = null;
      }
    },

    applySettings(nextSettings: AudioSettings): void {
      settings = {
        master: clamp01(nextSettings.master),
        ambience: clamp01(nextSettings.ambience),
        sfx: clamp01(nextSettings.sfx),
        muted: Boolean(nextSettings.muted),
      };
      applyBusGains();
    },

    async suspend(): Promise<void> {
      if (disposed || !ctx) return;
      if (ctx.state === 'running') {
        try {
          await ctx.suspend();
        } catch {
          // Ignore headless AudioContext suspend errors
        }
      }
    },

    async resume(): Promise<void> {
      if (disposed || !ctx) return;
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // Ignore headless AudioContext resume errors
        }
      }
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const v of activeVoices) {
        v.stop();
      }
      activeVoices.length = 0;
      activeAmbience?.stop();
      activeAmbience = null;
      currentAmbienceZone = null;
      if (ctx && typeof ctx.close === 'function') {
        void ctx.close().catch(() => undefined);
      }
      ctx = null;
      masterGain = null;
      sfxGain = null;
      ambienceGain = null;
      noiseBuffer = null;
    },

    getActiveVoiceCount(): number {
      pruneExpiredVoices(getNowSec());
      return activeVoices.length;
    },

    getSettings(): AudioSettings {
      return { ...settings };
    },

    getCurrentAmbienceZone(): string | null {
      return currentAmbienceZone;
    },

    isUnlocked(): boolean {
      return unlocked;
    },

    isSupported(): boolean {
      return contextFactory !== null;
    },
  };
}
