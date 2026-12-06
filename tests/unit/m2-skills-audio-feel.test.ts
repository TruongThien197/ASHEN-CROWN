import { describe, expect, it } from 'vitest';
import { MAX_CONCURRENT_SFX } from '../../src/core/audio/audio-port';
import { createWebAudioEngine, getSfxPriority } from '../../src/core/audio/web-audio-engine';
import { msToTicks } from '../../src/core/clock/simulation-clock';
import { loadValidatedData } from '../../src/data';
import {
  createActionAckTracker,
  createEmberShieldTracker,
  createFlaskHealController,
  createHitStopController,
  resolveAshenSkillActivation,
} from '../../src/game/combat/skills-and-heal';

const bundle = loadValidatedData().bundle;
const tuning = bundle.combatTuning;
const skillsCatalog = bundle.skills;

function createMockAudioContext(): {
  readonly ctx: AudioContext;
  readonly state: { value: AudioContextState };
  readonly calls: { suspend: number; resume: number; close: number };
  readonly masterGainValues: number[];
} {
  const state: { value: AudioContextState } = { value: 'suspended' };
  const calls = { suspend: 0, resume: 0, close: 0 };
  const masterGainValues: number[] = [];
  let gainNodeCount = 0;

  const makeAudioParam = (recordMaster = false) => ({
    value: 1,
    setValueAtTime(v: number) {
      if (recordMaster) masterGainValues.push(v);
    },
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });

  const ctx = {
    get state() {
      return state.value;
    },
    currentTime: 1.0,
    sampleRate: 44100,
    destination: {} as AudioDestinationNode,
    createGain() {
      gainNodeCount += 1;
      const isMaster = gainNodeCount === 1;
      return {
        gain: makeAudioParam(isMaster),
        connect() {},
        disconnect() {},
      } as unknown as GainNode;
    },
    createOscillator() {
      return {
        type: 'sine',
        frequency: makeAudioParam(),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      } as unknown as OscillatorNode;
    },
    createBuffer(_channels: number, length: number) {
      const data = new Float32Array(length);
      return {
        getChannelData: () => data,
      } as unknown as AudioBuffer;
    },
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      } as unknown as AudioBufferSourceNode;
    },
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: makeAudioParam(),
        Q: makeAudioParam(),
        connect() {},
        disconnect() {},
      } as unknown as BiquadFilterNode;
    },
    createStereoPanner() {
      return {
        pan: makeAudioParam(),
        connect() {},
        disconnect() {},
      } as unknown as StereoPannerNode;
    },
    resume(): Promise<void> {
      calls.resume += 1;
      state.value = 'running';
      return Promise.resolve();
    },
    suspend(): Promise<void> {
      calls.suspend += 1;
      state.value = 'suspended';
      return Promise.resolve();
    },
    close(): Promise<void> {
      calls.close += 1;
      state.value = 'closed';
      return Promise.resolve();
    },
  } as unknown as AudioContext;

  return { ctx, state, calls, masterGainValues };
}

describe('M2-04 Ember Shield, Flask Heal, Ashen Skills, Hit-Stop, Ack Latency & Web Audio', () => {
  it('manages Ember Shield 35 absorb / 240 ticks (4s) cleanly without duplicate deduction and expires at 0 ticks', () => {
    const shield = createEmberShieldTracker(tuning, skillsCatalog);
    expect(shield.getState().active).toBe(false);

    const activated = shield.activate();
    expect(activated.active).toBe(true);
    expect(activated.absorbRemaining).toBe(35);
    expect(activated.remainingTicks).toBe(240);

    // Partial absorb then overflow absorb
    const hit1 = shield.absorbDamage(20);
    expect(hit1.absorbed).toBe(20);
    expect(hit1.damageAfterShield).toBe(0);
    expect(hit1.remainingAbsorb).toBe(15);

    const hit2 = shield.absorbDamage(25);
    expect(hit2.absorbed).toBe(15);
    expect(hit2.damageAfterShield).toBe(10);
    expect(hit2.remainingAbsorb).toBe(0);
    expect(shield.getState().active).toBe(false);

    // Depleted shield absorbs 0 on subsequent hits
    const hit3 = shield.absorbDamage(15);
    expect(hit3.absorbed).toBe(0);
    expect(hit3.damageAfterShield).toBe(15);

    // Duration expiry at 240 ticks
    shield.activate();
    for (let i = 1; i < 240; i += 1) {
      const s = shield.stepTick();
      expect(s.active).toBe(true);
      expect(s.remainingTicks).toBe(240 - i);
    }
    const expired = shield.stepTick();
    expect(expired.active).toBe(false);
    expect(expired.absorbRemaining).toBe(0);
    expect(expired.remainingTicks).toBe(0);
  });

  it('enforces atomic Flask Heal (+45 + W2 +8), spam rejection, safe interrupt, refillAll, and single-use balm (+25)', () => {
    const heal = createFlaskHealController(3, tuning);
    expect(heal.getState().flaskCharges).toBe(3);

    // Start heal, spam blocked, interrupt BEFORE active apply tick wastes 0 charges
    const start1 = heal.startHeal('heal-flask', 8); // W2 +8 bonus
    expect(start1.started).toBe(true);
    const spam = heal.startHeal('heal-flask', 8);
    expect(spam.started).toBe(false);
    expect(spam.reason).toBe('already-healing');

    heal.stepTick(40, 100); // tick 1 (startup)
    heal.interrupt();
    expect(heal.getState().inProgress).toBe(false);
    expect(heal.getState().flaskCharges).toBe(3);

    // Complete full heal: applies exactly once at healApplyTick with +45 + 8 = +53 HP
    expect(heal.startHeal('heal-flask', 8).started).toBe(true);
    let hp = 30;
    let appliedCount = 0;
    const totalTicks = heal.getState().totalTicks;
    for (let t = 1; t <= totalTicks; t += 1) {
      const res = heal.stepTick(hp, 100);
      if (res.healApplied) {
        appliedCount += 1;
        expect(t).toBe(heal.getState().healApplyTick);
        expect(res.hpRestored).toBe(53);
        hp = res.newHp;
      }
    }
    expect(appliedCount).toBe(1);
    expect(hp).toBe(83);
    expect(heal.getState().flaskCharges).toBe(2);

    // Spend remaining 2 charges, verify 4th fails, then refillAll() restores 3
    for (let use = 0; use < 2; use += 1) {
      expect(heal.startHeal('heal-flask').started).toBe(true);
      for (let t = 1; t <= totalTicks; t += 1) {
        heal.stepTick(50, 100);
      }
    }
    expect(heal.getState().flaskCharges).toBe(0);
    const emptyStart = heal.startHeal('heal-flask');
    expect(emptyStart.started).toBe(false);
    expect(emptyStart.reason).toBe('no-charges');

    heal.refillAll();
    expect(heal.getState().flaskCharges).toBe(3);

    // Single-use balm +25 HP
    heal.setBalmCharges(1);
    expect(heal.startHeal('heal-balm').started).toBe(true);
    let balmHp = 50;
    for (let t = 1; t <= totalTicks; t += 1) {
      const r = heal.stepTick(balmHp, 100);
      if (r.healApplied) {
        balmHp = r.newHp;
      }
    }
    expect(balmHp).toBe(75);
    expect(heal.getState().balmCharges).toBe(0);
    expect(heal.startHeal('heal-balm').reason).toBe('no-charges');
  });

  it('resolves Ashen Strike & Ember Shield costs (40/50 minus A3 -5), stamina, WILL + A4 bonus, and unlock enforcement', () => {
    // Locked skill rejected
    const locked = resolveAshenSkillActivation({
      skillId: 'ashen-strike',
      unlockedSkills: [],
      currentStamina: 100,
      currentResonance: 100,
      skillsCatalog,
      tuning,
    });
    expect(locked.ok).toBe(false);
    if (!locked.ok) {
      expect(locked.reason).toBe('LOCKED');
    }

    // Insufficient resonance / stamina rejected
    const lowRes = resolveAshenSkillActivation({
      skillId: 'ashen-strike',
      unlockedSkills: ['ashen-strike'],
      currentStamina: 100,
      currentResonance: 30,
      skillsCatalog,
      tuning,
    });
    expect(lowRes.ok).toBe(false);
    if (!lowRes.ok) {
      expect(lowRes.reason).toBe('INSUFFICIENT_RESONANCE');
    }

    const lowStam = resolveAshenSkillActivation({
      skillId: 'ashen-strike',
      unlockedSkills: ['ashen-strike'],
      currentStamina: 10,
      currentResonance: 60,
      skillsCatalog,
      tuning,
    });
    expect(lowStam.ok).toBe(false);
    if (!lowStam.ok) {
      expect(lowStam.reason).toBe('INSUFFICIENT_STAMINA');
    }

    // Ashen Strike with A3 (-5 resonance cost) + WILL=5 (+30%) + A4 (+10%)
    const ashenOk = resolveAshenSkillActivation({
      skillId: 'ashen-strike',
      unlockedSkills: ['skill-v4'],
      currentStamina: 50,
      currentResonance: 40,
      willStat: 5,
      skillDamageBonusPct: 10,
      skillResonanceCostReduction: 5,
      skillsCatalog,
      tuning,
    });
    expect(ashenOk.ok).toBe(true);
    if (ashenOk.ok) {
      expect(ashenOk.resonanceCost).toBe(35);
      expect(ashenOk.staminaCost).toBe(20);
      expect(ashenOk.remainingResonance).toBe(5);
      expect(ashenOk.remainingStamina).toBe(30);
      expect(ashenOk.skillBonusMultiplier).toBeCloseTo(1.3 * 1.1, 6);
      expect(ashenOk.effectiveDamageMultiplier).toBeCloseTo(2.2 * 1.3 * 1.1, 6);
    }

    // Ember Shield (50 resonance minus A3 -5 = 45, 10 stamina)
    const shieldOk = resolveAshenSkillActivation({
      skillId: 'ember-shield',
      unlockedSkills: ['ember-shield'],
      currentStamina: 25,
      currentResonance: 45,
      skillResonanceCostReduction: 5,
      skillsCatalog,
      tuning,
    });
    expect(shieldOk.ok).toBe(true);
    if (shieldOk.ok) {
      expect(shieldOk.resonanceCost).toBe(45);
      expect(shieldOk.staminaCost).toBe(10);
      expect(shieldOk.absorbAmount).toBe(35);
      expect(shieldOk.durationMs).toBe(4000);
    }
  });

  it('tracks HitStop (35/55/70ms), ActionAckTracker (p95 <= 100ms), and WebAudioEngine voice cap/priority/suspend/resume', async () => {
    // HitStop 35/55/70ms within 1 tick of msToTicks
    const hs = createHitStopController(tuning);
    expect(Math.abs(hs.trigger('light') - msToTicks(35))).toBeLessThanOrEqual(1);
    hs.reset();
    expect(Math.abs(hs.trigger('heavy') - msToTicks(55))).toBeLessThanOrEqual(1);
    hs.reset();
    expect(Math.abs(hs.trigger('perfect-parry') - msToTicks(70))).toBeLessThanOrEqual(1);
    while (hs.isFrozen()) {
      expect(hs.consumeTick()).toBe(true);
    }
    expect(hs.consumeTick()).toBe(false);

    // ActionAckTracker p95 <= 100ms
    const ack = createActionAckTracker();
    for (let i = 0; i < 18; i += 1) {
      ack.record(i * 100, i * 100 + 34);
    }
    ack.record(1900, 1985);
    ack.record(2000, 2085);
    expect(ack.getSampleCount()).toBe(20);
    expect(ack.getP95AckLatencyMs()).toBe(85);
    expect(ack.isWithinBudget(100)).toBe(true);
    ack.record(3000, 3150);
    ack.record(3200, 3350);
    expect(ack.isWithinBudget(100)).toBe(false);

    // WebAudioEngine graceful Node no-op when AudioContext absent
    const nodeAudio = createWebAudioEngine();
    expect(nodeAudio.isSupported()).toBe(false);
    await nodeAudio.unlock();
    nodeAudio.playSfx('hit-light');
    nodeAudio.setAmbience('ruined-lane');
    await nodeAudio.suspend();
    await nodeAudio.resume();
    nodeAudio.dispose();

    // Mock AudioContext: <= 16 concurrent SFX voices, priority ordering, suspend/resume, mute
    let nowSec = 1.0;
    const mock = createMockAudioContext();
    const audio = createWebAudioEngine({
      audioContextFactory: () => mock.ctx,
      nowSec: () => nowSec,
    });
    expect(audio.isSupported()).toBe(true);
    await audio.unlock();
    expect(audio.isUnlocked()).toBe(true);
    expect(mock.calls.resume).toBe(1);

    // Fill 16 low-priority footstep voices
    for (let i = 0; i < 20; i += 1) {
      audio.playSfx('footstep-armor');
    }
    expect(audio.getActiveVoiceCount()).toBeLessThanOrEqual(MAX_CONCURRENT_SFX);
    expect(audio.getActiveVoiceCount()).toBe(16);

    // High-priority parry-perfect evicts lowest-priority voice while staying <= 16
    expect(getSfxPriority('parry-perfect')).toBeGreaterThan(getSfxPriority('footstep-armor'));
    for (let i = 0; i < 16; i += 1) {
      audio.playSfx('parry-perfect');
    }
    expect(audio.getActiveVoiceCount()).toBe(16);

    // Lower-priority footstep is dropped when 16 parry-perfect voices are active
    audio.playSfx('footstep-armor');
    expect(audio.getActiveVoiceCount()).toBe(16);

    // Advance simulated clock past parry duration -> voices prune cleanly
    nowSec += 1.0;
    expect(audio.getActiveVoiceCount()).toBe(0);

    // Suspend / resume / mute
    await audio.suspend();
    expect(mock.calls.suspend).toBe(1);
    await audio.resume();
    expect(mock.calls.resume).toBe(2);

    audio.applySettings({ master: 0.8, ambience: 0.5, sfx: 0.7, muted: true });
    expect(mock.masterGainValues.at(-1)).toBe(0);

    audio.dispose();
    expect(mock.calls.close).toBe(1);
  });
});
