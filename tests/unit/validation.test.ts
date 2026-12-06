import { describe, expect, it } from 'vitest';
import {
  assertAcyclicGraph,
  assertEnum,
  assertFiniteRange,
  assertUniqueIds,
  type ValidationIssue,
} from '../../src/core/validation/validator';
import {
  EXPECTED_ACTIVE_SKILL_IDS,
  EXPECTED_CHUNK_IDS,
  EXPECTED_ENEMY_IDS,
  EXPECTED_ITEM_IDS,
  EXPECTED_MANIFEST_IDS,
  EXPECTED_NPC_IDS,
  EXPECTED_QUEST_IDS,
  EXPECTED_SHORTCUT_IDS,
  EXPECTED_SHRINE_IDS,
  EXPECTED_SKILL_NODE_IDS,
  loadValidatedData,
  validateAssetManifest,
  validateGameDataBundle,
  validateGateConfig,
} from '../../src/data/index';

type MutableJson = Record<string, unknown>;

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('M0-02 Schema, Manifest & Scope-Lock Validation', () => {
  describe('Core validation primitives (M0-02 additions)', () => {
    it('validates enums, ranges, unique IDs, and acyclic graphs', () => {
      const issues: ValidationIssue[] = [];
      expect(assertEnum('basic', ['basic', 'elite', 'boss'] as const, 'tier', issues)).toBe(true);
      expect(assertEnum('mythic', ['basic', 'elite', 'boss'] as const, 'tier', issues)).toBe(false);

      expect(assertFiniteRange(0.5, 0, 1, 'ratio', issues)).toBe(true);
      expect(assertFiniteRange(1.2, 0, 1, 'ratio', issues)).toBe(false);

      const unique = assertUniqueIds([{ id: 'a' }, { id: 'b' }, { id: 'a' }], 'list', issues);
      expect(unique.size).toBe(2);

      const acyclic = assertAcyclicGraph(
        [
          { id: 'n1', edges: [] },
          { id: 'n2', edges: ['n1'] },
        ],
        'dag',
        issues,
      );
      expect(acyclic).toBe(true);

      const cyclic = assertAcyclicGraph(
        [
          { id: 'x', edges: ['y'] },
          { id: 'y', edges: ['x'] },
          { id: 'z', edges: ['missing'] },
        ],
        'dag',
        issues,
      );
      expect(cyclic).toBe(false);
      expect(issues.some((i) => i.message.includes('Cycle detected'))).toBe(true);
      expect(issues.some((i) => i.message.includes('unknown node "missing"'))).toBe(true);
    });
  });

  describe('Production data bundle positive validation', () => {
    it('loads and validates production bundle, manifest, and gateConfig with exact 06-SCOPE-LOCK counts', () => {
      const data = loadValidatedData();
      const { bundle, manifest, gateConfig } = data;

      expect(gateConfig.schemaVersion).toBe(1);
      expect(manifest.schemaVersion).toBe(1);
      expect(manifest.assets).toHaveLength(EXPECTED_MANIFEST_IDS.length);
      expect(manifest.assets).toHaveLength(25);

      expect(bundle.items.items).toHaveLength(EXPECTED_ITEM_IDS.length);
      expect(bundle.items.items).toHaveLength(10);

      expect(bundle.skills.nodes).toHaveLength(EXPECTED_SKILL_NODE_IDS.length);
      expect(bundle.skills.nodes).toHaveLength(12);
      expect(bundle.skills.activeSkills).toHaveLength(EXPECTED_ACTIVE_SKILL_IDS.length);
      expect(bundle.skills.activeSkills).toHaveLength(2);

      expect(bundle.enemies.enemies).toHaveLength(EXPECTED_ENEMY_IDS.length);
      expect(bundle.enemies.enemies).toHaveLength(4);

      expect(bundle.npcs.npcs).toHaveLength(EXPECTED_NPC_IDS.length);
      expect(bundle.npcs.npcs).toHaveLength(3);

      expect(bundle.region.chunks).toHaveLength(EXPECTED_CHUNK_IDS.length);
      expect(bundle.region.chunks).toHaveLength(5);

      expect(bundle.region.shrines).toHaveLength(EXPECTED_SHRINE_IDS.length);
      expect(bundle.region.shrines).toHaveLength(4);

      expect(bundle.region.shortcuts).toHaveLength(EXPECTED_SHORTCUT_IDS.length);
      expect(bundle.region.shortcuts).toHaveLength(3);

      expect(bundle.quests.quests).toHaveLength(EXPECTED_QUEST_IDS.length);
      expect(bundle.quests.quests).toHaveLength(2);

      // Exact encounter spawn count: 3 + (2+3) + (2+1) + (2+2) + 1 = 16
      expect(bundle.region.spawns).toHaveLength(16);
    });
  });

  describe('AssetManifest negative validation', () => {
    it('rejects invalid schemaVersion, unknown keys, duplicate/wrong IDs, and broken LOD/provenance', () => {
      const baseManifest = loadValidatedData().manifest;

      // Invalid schemaVersion
      const badVer = cloneJson(baseManifest) as unknown as MutableJson;
      badVer['schemaVersion'] = 2;
      expect(validateAssetManifest(badVer).ok).toBe(false);

      // Unknown key
      const extraKey = cloneJson(baseManifest) as unknown as MutableJson;
      extraKey['unexpectedProp'] = true;
      const extraRes = validateAssetManifest(extraKey);
      expect(extraRes.ok).toBe(false);

      // Duplicate ID
      const dupManifest = cloneJson(baseManifest);
      const assetsDup = dupManifest.assets as unknown as MutableJson[];
      assetsDup[1] = { ...cloneJson(assetsDup[0]!), id: assetsDup[0]!['id'] };
      const dupRes = validateAssetManifest(dupManifest);
      expect(dupRes.ok).toBe(false);
      if (!dupRes.ok) {
        expect(dupRes.issues.some((i) => i.message.includes('Duplicate ID'))).toBe(true);
      }

      // Wrong manifest count (missing entry)
      const shortManifest = cloneJson(baseManifest);
      (shortManifest.assets as unknown as MutableJson[]).pop();
      expect(validateAssetManifest(shortManifest).ok).toBe(false);

      // Invalid LOD ordering (lod1 > lod0)
      const badLod = cloneJson(baseManifest);
      const entry0 = (badLod.assets as unknown as MutableJson[])[0]!;
      (entry0['triangleBudgets'] as MutableJson)['lod1'] = 999999;
      const badLodRes = validateAssetManifest(badLod);
      expect(badLodRes.ok).toBe(false);
      if (!badLodRes.ok) {
        expect(badLodRes.issues.some((i) => i.message.includes('lod0 >= lod1 >= lod2'))).toBe(true);
      }

      // Missing/empty provenance and invalid rightsStatus
      const badProv = cloneJson(baseManifest);
      const provEntry = (badProv.assets as unknown as MutableJson[])[0]!;
      (provEntry['provenance'] as MutableJson)['author'] = '   ';
      provEntry['rightsStatus'] = 'third-party-unknown';
      provEntry['seed'] = -5;
      const badProvRes = validateAssetManifest(badProv);
      expect(badProvRes.ok).toBe(false);
    });
  });

  describe('GateConfig negative validation', () => {
    it('rejects invalid gate configs including non-exclusive metrics flags and bad budgets', () => {
      const baseGate = loadValidatedData().gateConfig;

      const bothTrue = cloneJson(baseGate) as unknown as MutableJson;
      (bothTrue['qaScenePerfMetrics'] as MutableJson)['required'] = true;
      (bothTrue['qaScenePerfMetrics'] as MutableJson)['notApplicable'] = true;
      expect(validateGateConfig(bothTrue).ok).toBe(false);

      const bothFalse = cloneJson(baseGate) as unknown as MutableJson;
      (bothFalse['qaScenePerfMetrics'] as MutableJson)['required'] = false;
      (bothFalse['qaScenePerfMetrics'] as MutableJson)['notApplicable'] = false;
      expect(validateGateConfig(bothFalse).ok).toBe(false);

      const badBudget = cloneJson(baseGate) as unknown as MutableJson;
      (badBudget['bundleBudgets'] as MutableJson)['maxInitialTransferBytes'] = 0;
      expect(validateGateConfig(badBudget).ok).toBe(false);

      const badVer = cloneJson(baseGate) as unknown as MutableJson;
      badVer['schemaVersion'] = 99;
      expect(validateGateConfig(badVer).ok).toBe(false);
    });
  });

  describe('GameDataBundle negative validation', () => {
    it('rejects invalid schemaVersion, unknown keys, duplicate IDs, and negative/non-finite fields', () => {
      const { bundle, manifest } = loadValidatedData();

      // Bad schemaVersion
      const badVer = cloneJson(bundle);
      (badVer.items as unknown as MutableJson)['schemaVersion'] = 2;
      expect(validateGameDataBundle(badVer, manifest).ok).toBe(false);

      // Unknown property
      const unknownKey = cloneJson(bundle);
      (unknownKey.items.items[0] as unknown as MutableJson)['rogueField'] = 123;
      expect(validateGameDataBundle(unknownKey, manifest).ok).toBe(false);

      // Duplicate item ID
      const dupItem = cloneJson(bundle);
      (dupItem.items.items[1] as unknown as MutableJson)['id'] = dupItem.items.items[0]!.id;
      expect(validateGameDataBundle(dupItem, manifest).ok).toBe(false);

      // Negative & non-finite numbers
      const negNum = cloneJson(bundle);
      (negNum.enemies.enemies[0] as unknown as MutableJson)['hp'] = -10;
      (negNum.combatTuning.hero as unknown as MutableJson)['walkSpeedMps'] = Number.NaN;
      expect(validateGameDataBundle(negNum, manifest).ok).toBe(false);
    });

    it('rejects cyclic skill DAGs, dangling prerequisites, and invalid skill node costs', () => {
      const { bundle, manifest } = loadValidatedData();

      // Cycle: skill-v1 -> skill-v3 -> skill-v2 -> skill-v1
      const cyclicSkills = cloneJson(bundle);
      const v1 = cyclicSkills.skills.nodes.find(
        (n) => n.id === 'skill-v1',
      )! as unknown as MutableJson;
      v1['prerequisiteIds'] = ['skill-v3'];
      const res = validateGameDataBundle(cyclicSkills, manifest);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.issues.some((i) => i.message.includes('Cycle detected'))).toBe(true);
      }

      // Self-prerequisite & dangling prerequisite & cost !== 1
      const badSkill = cloneJson(bundle);
      const w1 = badSkill.skills.nodes.find((n) => n.id === 'skill-w1')! as unknown as MutableJson;
      w1['prerequisiteIds'] = ['skill-w1', 'skill-nonexistent'];
      w1['cost'] = 2;
      expect(validateGameDataBundle(badSkill, manifest).ok).toBe(false);
    });

    it('rejects cyclic quest DAGs and dangling quest step or target references', () => {
      const { bundle, manifest } = loadValidatedData();

      // Cyclic quest steps: step-side-return-archivist -> step-side-speak-archivist
      const cyclicQuest = cloneJson(bundle);
      const sideQuest = cyclicQuest.quests.quests.find((q) => q.id === 'quest-side-echo')!;
      const lastStep = sideQuest.steps[sideQuest.steps.length - 1]! as unknown as MutableJson;
      lastStep['nextStepId'] = sideQuest.startStepId;
      const res = validateGameDataBundle(cyclicQuest, manifest);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.issues.some((i) => i.message.includes('Cycle detected'))).toBe(true);
      }

      // Dangling targetId, startStepId, nextStepId, rewardItemId
      const danglingQuest = cloneJson(bundle);
      const qMain = danglingQuest.quests.quests.find(
        (q) => q.id === 'quest-main-ember',
      )! as unknown as MutableJson;
      qMain['rewardItemId'] = 'item-does-not-exist';
      qMain['startStepId'] = 'missing-step';
      const step0 = (qMain['steps'] as MutableJson[])[0]!;
      step0['targetId'] = 'missing-zone';
      step0['nextStepId'] = 'missing-next';
      expect(validateGameDataBundle(danglingQuest, manifest).ok).toBe(false);
    });

    it('rejects dangling cross-references across items, enemies, attacks, chunks, NPCs, and manifest', () => {
      const { bundle, manifest } = loadValidatedData();

      const badRefs = cloneJson(bundle);
      (badRefs.combatTuning.hero as unknown as MutableJson)['startingEquipped'] = ['missing-sword'];
      (badRefs.region.pickups[0] as unknown as MutableJson)['itemId'] = 'missing-pickup-item';
      (badRefs.region.spawns[0] as unknown as MutableJson)['enemyId'] = 'missing-enemy';
      (badRefs.enemies.enemies[0] as unknown as MutableJson)['assetId'] = 'AC-DOES-NOT-EXIST';
      (badRefs.npcs.npcs[0] as unknown as MutableJson)['chunkId'] = 'missing-chunk';
      (badRefs.skills.activeSkills[0] as unknown as MutableJson)['attackId'] = 'missing-attack';

      const res = validateGameDataBundle(badRefs, manifest);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.issues.length).toBeGreaterThanOrEqual(6);
      }
    });

    it('rejects unsorted/invalid boss phase thresholds and bossPhases on non-boss enemies', () => {
      const { bundle, manifest } = loadValidatedData();

      // Unsorted / swapped phase 2 and phase 3 thresholds
      const badBoss = cloneJson(bundle);
      const boss = badBoss.enemies.enemies.find((e) => e.tier === 'boss')!;
      const p2 = boss.bossPhases![1]! as unknown as MutableJson;
      const p3 = boss.bossPhases![2]! as unknown as MutableJson;
      p2['maxHpRatioInclusive'] = 0.3;
      p2['minHpRatioExclusive'] = 0.0;
      p3['maxHpRatioInclusive'] = 0.65;
      p3['minHpRatioExclusive'] = 0.3;
      const res = validateGameDataBundle(badBoss, manifest);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.issues.some((i) => i.message.includes('descending'))).toBe(true);
      }

      // Boss phase attack not in boss.attackIds
      const badPhaseAtk = cloneJson(bundle);
      const boss2 = badPhaseAtk.enemies.enemies.find((e) => e.tier === 'boss')!;
      const weight0 = boss2.bossPhases![0]!.attackWeights[0]! as unknown as MutableJson;
      weight0['attackId'] = 'soldier-slash';
      expect(validateGameDataBundle(badPhaseAtk, manifest).ok).toBe(false);

      // Non-boss with bossPhases
      const nonBossPhases = cloneJson(bundle);
      (nonBossPhases.enemies.enemies[0] as unknown as MutableJson)['bossPhases'] = [];
      expect(validateGameDataBundle(nonBossPhases, manifest).ok).toBe(false);
    });

    it('rejects non-positive attack windows, invalid unblockable flags, and short enemy telegraphs', () => {
      const { bundle, manifest } = loadValidatedData();

      // Non-positive player attack windows
      const zeroTiming = cloneJson(bundle);
      const light1 = zeroTiming.attacks.attacks[0]! as unknown as MutableJson;
      light1['startupMs'] = 0;
      light1['activeMs'] = -10;
      light1['recoveryMs'] = 0;
      expect(validateGameDataBundle(zeroTiming, manifest).ok).toBe(false);

      // Unblockable attack marked parryable
      const badUnblockable = cloneJson(bundle);
      const overhead = badUnblockable.attacks.attacks.find(
        (a) => a.id === 'elite-overhead',
      )! as unknown as MutableJson;
      overhead['parryable'] = true;
      expect(validateGameDataBundle(badUnblockable, manifest).ok).toBe(false);

      // Enemy attack violating minimum anticipation (basic >= 350ms, boss >= 500ms)
      const shortTelegraph = cloneJson(bundle);
      const soldierSlash = shortTelegraph.attacks.attacks.find(
        (a) => a.id === 'soldier-slash',
      )! as unknown as MutableJson;
      soldierSlash['startupMs'] = 200;
      const res = validateGameDataBundle(shortTelegraph, manifest);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.issues.some((i) => i.message.includes('anticipation'))).toBe(true);
      }
    });

    it('rejects wrong 06-SCOPE-LOCK counts across items, skills, enemies, NPCs, region, quests, and spawns', () => {
      const { bundle, manifest } = loadValidatedData();

      // Wrong item count
      const lessItems = cloneJson(bundle);
      (lessItems.items.items as unknown as MutableJson[]).pop();
      expect(validateGameDataBundle(lessItems, manifest).ok).toBe(false);

      // Wrong NPC count
      const lessNpcs = cloneJson(bundle);
      (lessNpcs.npcs.npcs as unknown as MutableJson[]).pop();
      expect(validateGameDataBundle(lessNpcs, manifest).ok).toBe(false);

      // Wrong shrine count
      const lessShrines = cloneJson(bundle);
      (lessShrines.region.shrines as unknown as MutableJson[]).pop();
      expect(validateGameDataBundle(lessShrines, manifest).ok).toBe(false);

      // Wrong shortcut count
      const lessShortcuts = cloneJson(bundle);
      (lessShortcuts.region.shortcuts as unknown as MutableJson[]).pop();
      expect(validateGameDataBundle(lessShortcuts, manifest).ok).toBe(false);

      // Wrong spawn count
      const lessSpawns = cloneJson(bundle);
      (lessSpawns.region.spawns as unknown as MutableJson[]).pop();
      expect(validateGameDataBundle(lessSpawns, manifest).ok).toBe(false);
    });
  });
});
