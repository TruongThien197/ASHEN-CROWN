import type { Vec3 } from '../../core/physics/physics-port';
import type { CombatTuningCatalog } from '../../data';
import type {
  CombatDamageInput,
  HurtboxState,
  SweepHitCheckResult,
  SweepHitMatch,
  WeaponSweepQuery,
} from './combat-port';

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

export interface ClosestSegmentPoints {
  readonly distanceSq: number;
  readonly closestA: Vec3;
  readonly closestB: Vec3;
}

/**
 * Exact 3D closest points between line segments [p1, q1] and [p2, q2]
 * (Christer Ericson's robust algorithm handling degenerate zero-length segments).
 */
export function closestPointsBetweenSegments(
  p1: Vec3,
  q1: Vec3,
  p2: Vec3,
  q2: Vec3,
): ClosestSegmentPoints {
  const d1x = q1.x - p1.x;
  const d1y = q1.y - p1.y;
  const d1z = q1.z - p1.z;

  const d2x = q2.x - p2.x;
  const d2y = q2.y - p2.y;
  const d2z = q2.z - p2.z;

  const rx = p1.x - p2.x;
  const ry = p1.y - p2.y;
  const rz = p1.z - p2.z;

  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  const eps = 1e-10;
  let s: number;
  let t: number;

  if (a <= eps && e <= eps) {
    s = 0;
    t = 0;
  } else if (a <= eps) {
    s = 0;
    t = clamp01(f / e);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= eps) {
      t = 0;
      s = clamp01(-c / a);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;

      if (denom > eps) {
        s = clamp01((b * f - c * e) / denom);
      } else {
        s = 0;
      }

      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }

  const closestA: Vec3 = {
    x: p1.x + d1x * s,
    y: p1.y + d1y * s,
    z: p1.z + d1z * s,
  };
  const closestB: Vec3 = {
    x: p2.x + d2x * t,
    y: p2.y + d2y * t,
    z: p2.z + d2z * t,
  };

  const dx = closestA.x - closestB.x;
  const dy = closestA.y - closestB.y;
  const dz = closestA.z - closestB.z;

  return {
    distanceSq: dx * dx + dy * dy + dz * dz,
    closestA,
    closestB,
  };
}

const SWEEP_SLICE_FACTORS = [0, 0.25, 0.5, 0.75, 1] as const;

export function evaluateWeaponSweepHits(
  sweep: WeaponSweepQuery,
  hurtboxes: readonly HurtboxState[],
  alreadyHitIds: ReadonlySet<string>,
  attackerFaction?: 'player' | 'enemy',
): SweepHitCheckResult {
  const hits: SweepHitMatch[] = [];
  const skippedAlreadyHitIds: string[] = [];
  const skippedInvulnerableIds: string[] = [];

  const sweepRadius = Math.max(0, sweep.radiusM);

  for (const hurtbox of hurtboxes) {
    if (hurtbox.entityId === sweep.attackerId) {
      continue;
    }
    if (attackerFaction !== undefined && hurtbox.faction === attackerFaction) {
      continue;
    }
    if (alreadyHitIds.has(hurtbox.entityId)) {
      skippedAlreadyHitIds.push(hurtbox.entityId);
      continue;
    }
    if (hurtbox.invulnerable) {
      skippedInvulnerableIds.push(hurtbox.entityId);
      continue;
    }

    const halfH = Math.max(0, hurtbox.halfHeightM);
    const hbBottom: Vec3 = {
      x: hurtbox.center.x,
      y: hurtbox.center.y - halfH,
      z: hurtbox.center.z,
    };
    const hbTop: Vec3 = {
      x: hurtbox.center.x,
      y: hurtbox.center.y + halfH,
      z: hurtbox.center.z,
    };

    const combinedRadius = sweepRadius + Math.max(0, hurtbox.radiusM);
    const thresholdSq = combinedRadius * combinedRadius;

    let bestSq = Number.POSITIVE_INFINITY;
    let bestPoint: Vec3 = sweep.currTip;

    // 1. Check interpolated blade segments across prev -> curr sweep
    for (const u of SWEEP_SLICE_FACTORS) {
      const segBase =
        u === 0
          ? sweep.prevBase
          : u === 1
            ? sweep.currBase
            : lerpVec3(sweep.prevBase, sweep.currBase, u);
      const segTip =
        u === 0
          ? sweep.prevTip
          : u === 1
            ? sweep.currTip
            : lerpVec3(sweep.prevTip, sweep.currTip, u);
      const sample = closestPointsBetweenSegments(segBase, segTip, hbBottom, hbTop);
      if (sample.distanceSq < bestSq) {
        bestSq = sample.distanceSq;
        bestPoint = sample.closestB;
      }
    }

    // 2. Check swept trajectory edges & diagonals to prevent angular tunneling
    const sweptSpanPairs: readonly [Vec3, Vec3][] = [
      [sweep.prevBase, sweep.currBase],
      [sweep.prevTip, sweep.currTip],
      [sweep.prevBase, sweep.currTip],
      [sweep.prevTip, sweep.currBase],
    ];
    for (const [segA, segB] of sweptSpanPairs) {
      const sample = closestPointsBetweenSegments(segA, segB, hbBottom, hbTop);
      if (sample.distanceSq < bestSq) {
        bestSq = sample.distanceSq;
        bestPoint = sample.closestB;
      }
    }

    if (bestSq <= thresholdSq) {
      hits.push({
        targetId: hurtbox.entityId,
        distanceM: Math.sqrt(bestSq),
        contactPoint: bestPoint,
      });
    }
  }

  return {
    attackInstanceId: sweep.attackInstanceId,
    attackerId: sweep.attackerId,
    hits,
    skippedAlreadyHitIds,
    skippedInvulnerableIds,
  };
}

export function resolveWeaponUpgradeBonus(
  upgradeLevel: number,
  tuning: CombatTuningCatalog,
): number {
  const clamped = Math.max(
    0,
    Math.min(tuning.combat.weaponUpgrade.maxUpgradeLevel, Math.floor(upgradeLevel)),
  );
  if (clamped === 0) return 0;
  if (clamped === 1) return tuning.combat.weaponUpgrade.plus1BonusDamage;
  return tuning.combat.weaponUpgrade.plus2BonusDamage;
}

/**
 * Pure deterministic damage calculation:
 * max(1, round((weaponBase + 2*STR + upgradeBonus) * attackMultiplier * (100 / (100 + targetDefense)) * relicModifier * skillBonusMultiplier))
 */
export function calculateDeterministicDamage(
  input: CombatDamageInput,
  tuning?: CombatTuningCatalog,
): number {
  if (input.attackMultiplier <= 0) {
    return 0;
  }

  const upgradeBonus =
    input.upgradeBonusDamage !== undefined
      ? Math.max(0, input.upgradeBonusDamage)
      : tuning !== undefined
        ? resolveWeaponUpgradeBonus(input.weaponUpgradeLevel, tuning)
        : 5 * Math.max(0, Math.floor(input.weaponUpgradeLevel));

  const safeWeaponBase = Math.max(0, input.weaponBaseDamage);
  const safeStr = Math.max(0, input.str);
  const safeDef = Math.max(0, input.targetDefense);
  const relicMod = input.relicModifier !== undefined ? Math.max(0, input.relicModifier) : 1;
  const skillMod =
    input.skillBonusMultiplier !== undefined ? Math.max(0, input.skillBonusMultiplier) : 1;

  const rawPower = safeWeaponBase + 2 * safeStr + upgradeBonus;
  const defenseFactor = 100 / (100 + safeDef);
  const total = rawPower * input.attackMultiplier * defenseFactor * relicMod * skillMod;

  if (!Number.isFinite(total)) {
    return 1;
  }

  return Math.max(1, Math.round(total));
}

export function calculatePoiseDamage(basePoiseDamage: number, poiseDamageBonusPct = 0): number {
  if (basePoiseDamage <= 0) {
    return 0;
  }
  const scaled = basePoiseDamage * Math.max(0, 1 + poiseDamageBonusPct / 100);
  return Math.max(0, Math.round(scaled));
}
