import { describe, expect, it } from 'vitest';
import { createSeededRng } from '../../src/core/rng/seeded-rng';
import { loadValidatedData } from '../../src/data';
import {
  MAX_CONSECUTIVE_SAME_ATTACK,
  createEncounterDirector,
  selectWeightedAttack,
  type AttackRepeatHistory,
} from '../../src/game/world/encounter-director';

const bundle = loadValidatedData().bundle;

describe('M4-04 Encounter Director, Weighted Selector & Group Coordinator Caps', () => {
  it('reports exact placement counts across all 5 chunks (total 16)', () => {
    const director = createEncounterDirector({
      region: bundle.region,
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      tuning: bundle.combatTuning,
    });

    const counts = director.getPlacementCountsByChunk();
    expect(counts['hub-last-hearth']?.total).toBe(0);
    expect(counts['subzone-village']?.total).toBe(3);
    expect(counts['subzone-woods']?.total).toBe(5);
    expect(counts['subzone-chapel']?.total).toBe(3);
    expect(counts['dungeon-crypt']?.total).toBe(5);
    expect(counts['dungeon-crypt']?.regular).toBe(4);
    expect(counts['dungeon-crypt']?.boss).toBe(1);

    const totalAcrossChunks = Object.values(counts).reduce((sum, c) => sum + c.total, 0);
    expect(totalAcrossChunks).toBe(16);
    expect(director.getSnapshot().totalPlacements).toBe(16);

    director.dispose();
  });

  it('spawns on ready chunks, preserves defeatedRegularIds & bossDefeated across evictions, and respawns regular foes on Shrine rest without reviving boss', () => {
    const added: string[] = [];
    const removed: string[] = [];

    const director = createEncounterDirector({
      region: bundle.region,
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      tuning: bundle.combatTuning,
      onChunkSpawnAdded: (agent) => added.push(agent.spawnId),
      onChunkSpawnRemoved: (spawnId) => removed.push(spawnId),
    });

    const syncVillage = director.syncResidentChunks(['hub-last-hearth', 'subzone-village']);
    expect(syncVillage.addedSpawnIds).toHaveLength(3);
    expect(added).toHaveLength(3);
    expect(director.getBossSlotState()?.isChunkResident).toBe(false);

    // Defeat one village soldier
    const firstSpawn = syncVillage.addedSpawnIds[0]!;
    const dmg = director.damageSpawn(firstSpawn, 999, 100, 10);
    expect(dmg?.killed).toBe(true);
    expect(director.isDefeated(firstSpawn)).toBe(true);

    // Evict subzone-village while preserving defeated state
    const evicted = director.syncResidentChunks(['hub-last-hearth']);
    expect(evicted.removedSpawnIds).toHaveLength(3);
    expect(removed).toHaveLength(3);
    expect(director.getActiveAgents()).toHaveLength(0);
    expect(director.getSnapshot().defeatedRegularSpawnIds).toContain(firstSpawn);

    // Re-enter subzone-village: defeated soldier stays dead; remaining 2 respawn
    const reentered = director.syncResidentChunks(['hub-last-hearth', 'subzone-village']);
    expect(reentered.addedSpawnIds).toHaveLength(2);
    expect(reentered.addedSpawnIds).not.toContain(firstSpawn);

    // Defeat boss slot
    expect(director.markDefeated('spawn-crypt-boss-1')).toBe(true);
    expect(director.getSnapshot().bossDefeated).toBe(true);
    expect(director.getBossSlotState()?.defeated).toBe(true);

    // Rest at shrine -> regular foes respawn, bossDefeated remains true
    const restResult = director.respawnAfterRest();
    expect(restResult.respawnedSpawnIds).toContain(firstSpawn);
    expect(restResult.bossDefeated).toBe(true);
    expect(director.isDefeated(firstSpawn)).toBe(false);
    expect(director.isDefeated('spawn-crypt-boss-1')).toBe(true);
    expect(director.getActiveAgents()).toHaveLength(3);

    // Save/restore round-trip preserves bossDefeated & defeated regulars
    director.damageSpawn(firstSpawn, 999, 100, 20);
    const saved = director.exportState();
    const restored = createEncounterDirector({
      region: bundle.region,
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      tuning: bundle.combatTuning,
    });
    restored.restoreState(saved);
    restored.syncResidentChunks(['hub-last-hearth', 'subzone-village']);
    expect(restored.getSnapshot().bossDefeated).toBe(true);
    expect(restored.isDefeated(firstSpawn)).toBe(true);
    expect(restored.getActiveAgents()).toHaveLength(2);

    restored.dispose();
    director.dispose();
  });

  it('enforces weighted 60/40 selectWeightedAttack with zero 3x consecutive repeats across 500 draws', () => {
    const eliteAttacks = bundle.attacks.attacks.filter(
      (a) => a.id === 'elite-sweep' || a.id === 'elite-overhead',
    );
    expect(eliteAttacks).toHaveLength(2);

    const rngA = createSeededRng(1337);
    const rngB = createSeededRng(1337);
    const histA: AttackRepeatHistory = { lastAttackId: null, consecutiveCount: 0 };
    const histB: AttackRepeatHistory = { lastAttackId: null, consecutiveCount: 0 };

    const counts: Record<string, number> = { 'elite-sweep': 0, 'elite-overhead': 0 };
    const seqA: string[] = [];
    const seqB: string[] = [];

    for (let i = 0; i < 500; i += 1) {
      const a = selectWeightedAttack(2.2, eliteAttacks, rngA, histA);
      const b = selectWeightedAttack(2.2, eliteAttacks, rngB, histB);
      expect(histA.consecutiveCount).toBeLessThanOrEqual(MAX_CONSECUTIVE_SAME_ATTACK);
      seqA.push(a.id);
      seqB.push(b.id);
      counts[a.id] = (counts[a.id] ?? 0) + 1;
    }

    expect(seqA).toEqual(seqB);
    expect(counts['elite-sweep']!).toBeGreaterThan(220);
    expect(counts['elite-overhead']!).toBeGreaterThan(120);
    expect(counts['elite-sweep']! + counts['elite-overhead']!).toBe(500);
  });

  it('enforces GroupCombatCoordinator caps (<= 4 active regular enemies and <= 2 attack tokens) in dense woods+chapel residency', () => {
    const director = createEncounterDirector({
      region: bundle.region,
      enemies: bundle.enemies,
      attacks: bundle.attacks,
      tuning: bundle.combatTuning,
    });

    director.syncResidentChunks(['subzone-woods', 'subzone-chapel']);
    expect(director.getActiveAgents()).toHaveLength(8);

    // Step ticks near woods/chapel seam so all 8 spawns are within activation radius
    let latestStep = director.stepTick({
      tick: 1,
      playerPosition: { x: 76, y: 0, z: 18 },
      playerAlive: true,
      playerSprinting: false,
    });
    for (let tick = 2; tick <= 60; tick += 1) {
      latestStep = director.stepTick({
        tick,
        playerPosition: { x: 76, y: 0, z: 18 },
        playerAlive: true,
        playerSprinting: false,
      });
      expect(latestStep.coordinator.activeRegularIds.length).toBeLessThanOrEqual(4);
      expect(latestStep.coordinator.tokenHolderIds.length).toBeLessThanOrEqual(2);
    }

    expect(latestStep.coordinator.activeRegularIds.length).toBe(4);
    director.dispose();
  });
});
