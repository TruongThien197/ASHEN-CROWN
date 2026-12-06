import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'src/data');
const SCHEMA_VERSION = 1;

const EXPECTED_ITEM_IDS = [
  'sword-ashen',
  'shield-iron',
  'helm-ashen',
  'chest-ashen',
  'greaves-ashen',
  'cloak-ashen',
  'flask-ember',
  'relic-warden',
  'relic-cinder',
  'balm-ash',
];

const EXPECTED_SKILL_NODE_IDS = [
  'skill-v1',
  'skill-v2',
  'skill-v3',
  'skill-v4',
  'skill-w1',
  'skill-w2',
  'skill-w3',
  'skill-w4',
  'skill-a1',
  'skill-a2',
  'skill-a3',
  'skill-a4',
];

const EXPECTED_ACTIVE_SKILL_IDS = ['ashen-strike', 'ember-shield'];
const EXPECTED_ENEMY_IDS = ['hollow-soldier', 'ash-hound', 'fallen-knight', 'hollow-guard'];
const EXPECTED_NPC_IDS = ['npc-keeper', 'npc-smith', 'npc-archivist'];
const EXPECTED_CHUNK_IDS = [
  'hub-last-hearth',
  'subzone-village',
  'subzone-woods',
  'subzone-chapel',
  'dungeon-crypt',
];
const EXPECTED_SHRINE_IDS = ['shrine-hearth', 'shrine-village', 'shrine-chapel', 'shrine-crypt'];
const EXPECTED_SHORTCUT_IDS = [
  'shortcut-village-gate',
  'shortcut-chapel-bridge',
  'shortcut-crypt-lift',
];
const EXPECTED_QUEST_IDS = ['quest-main-ember', 'quest-side-echo'];
const EXPECTED_MANIFEST_IDS = [
  'AC-HERO-01',
  'AC-EN-SOLDIER',
  'AC-EN-HOUND',
  'AC-EN-ELITE',
  'AC-BOSS-01',
  'AC-NPC-KEEPER',
  'AC-NPC-SMITH',
  'AC-NPC-ARCHIVIST',
  'AC-WPN-SWORD',
  'AC-WPN-SHIELD',
  'AC-RIG-HUMAN',
  'AC-RIG-HOUND',
  'AC-AN-HERO',
  'AC-AN-ENEMY',
  'AC-ENV-TERRAIN',
  'AC-ENV-WALL',
  'AC-ENV-HOUSE',
  'AC-ENV-TREE',
  'AC-ENV-GROUND',
  'AC-ENV-SHRINE',
  'AC-ENV-CRYPT',
  'AC-ENV-GATES',
  'AC-VFX-01',
  'AC-UI-01',
  'AC-AUDIO-01',
];

function isRecord(val) {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function readJson(relPath, issues) {
  const fullPath = path.join(DATA_DIR, relPath);
  if (!fs.existsSync(fullPath)) {
    issues.push({ path: relPath, message: `Missing required JSON file at ${fullPath}` });
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  } catch (err) {
    issues.push({
      path: relPath,
      message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    });
    return null;
  }
}

function checkAllowedKeys(obj, allowed, p, issues) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      issues.push({ path: `${p}.${key}`, message: `Unknown property "${key}".` });
    }
  }
}

function checkSchemaVersion(obj, p, issues) {
  if (obj.schemaVersion !== SCHEMA_VERSION) {
    issues.push({
      path: `${p}.schemaVersion`,
      message: `Expected schemaVersion=${SCHEMA_VERSION}, got ${JSON.stringify(obj.schemaVersion)}.`,
    });
  }
}

function checkString(val, p, issues) {
  if (typeof val !== 'string' || val.trim().length === 0) {
    issues.push({ path: p, message: 'Expected non-empty string.' });
    return false;
  }
  return true;
}

function checkBoolean(val, p, issues) {
  if (typeof val !== 'boolean') {
    issues.push({ path: p, message: 'Expected boolean.' });
    return false;
  }
  return true;
}

function checkFinite(val, p, issues) {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    issues.push({ path: p, message: 'Expected finite number.' });
    return false;
  }
  return true;
}

function checkNonNegative(val, p, issues) {
  if (!checkFinite(val, p, issues)) return false;
  if (val < 0) {
    issues.push({ path: p, message: `Expected >= 0, got ${val}.` });
    return false;
  }
  return true;
}

function checkPositive(val, p, issues) {
  if (!checkFinite(val, p, issues)) return false;
  if (val <= 0) {
    issues.push({ path: p, message: `Expected > 0, got ${val}.` });
    return false;
  }
  return true;
}

function checkNonNegativeInt(val, p, issues) {
  if (!checkNonNegative(val, p, issues)) return false;
  if (!Number.isInteger(val)) {
    issues.push({ path: p, message: `Expected integer, got ${val}.` });
    return false;
  }
  return true;
}

function checkEnum(val, allowed, p, issues) {
  if (typeof val !== 'string' || !allowed.includes(val)) {
    issues.push({
      path: p,
      message: `Expected one of [${allowed.join(', ')}], got ${JSON.stringify(val)}.`,
    });
    return false;
  }
  return true;
}

function checkVec3(val, p, issues) {
  if (!isRecord(val)) {
    issues.push({ path: p, message: 'Expected Vec3 object.' });
    return;
  }
  checkAllowedKeys(val, new Set(['x', 'y', 'z']), p, issues);
  checkFinite(val.x, `${p}.x`, issues);
  checkFinite(val.y, `${p}.y`, issues);
  checkFinite(val.z, `${p}.z`, issues);
}

function checkUniqueIdArray(arr, p, issues) {
  const ids = [];
  if (!Array.isArray(arr)) {
    issues.push({ path: p, message: 'Expected array.' });
    return ids;
  }
  const seen = new Set();
  for (let i = 0; i < arr.length; i += 1) {
    const item = arr[i];
    if (!isRecord(item)) {
      issues.push({ path: `${p}[${i}]`, message: 'Expected object.' });
      continue;
    }
    if (checkString(item.id, `${p}[${i}].id`, issues)) {
      if (seen.has(item.id)) {
        issues.push({ path: `${p}[${i}].id`, message: `Duplicate ID "${item.id}".` });
      } else {
        seen.add(item.id);
        ids.push(item.id);
      }
    }
  }
  return ids;
}

function checkExactExpectedIds(actualIds, expectedIds, p, issues) {
  if (actualIds.length !== expectedIds.length) {
    issues.push({
      path: p,
      message: `Expected exact count ${expectedIds.length}, got ${actualIds.length}.`,
    });
  }
  const actualSet = new Set(actualIds);
  for (const exp of expectedIds) {
    if (!actualSet.has(exp)) {
      issues.push({ path: p, message: `Missing required scope-locked ID "${exp}".` });
    }
  }
  const expectedSet = new Set(expectedIds);
  for (const act of actualIds) {
    if (!expectedSet.has(act)) {
      issues.push({ path: p, message: `Unexpected out-of-scope ID "${act}".` });
    }
  }
}

function checkAcyclicDag(nodes, p, issues) {
  const adj = new Map();
  const known = new Set();
  for (const node of nodes) {
    known.add(node.id);
    adj.set(node.id, node.edges);
  }
  const state = new Map();
  const stack = [];

  function dfs(id) {
    state.set(id, 1);
    stack.push(id);
    for (const next of adj.get(id) ?? []) {
      if (!known.has(next)) {
        issues.push({ path: `${p}.${id}`, message: `Dangling graph reference "${next}".` });
        continue;
      }
      const st = state.get(next) ?? 0;
      if (st === 1) {
        const idx = stack.indexOf(next);
        issues.push({
          path: `${p}.${id}`,
          message: `Cycle detected: ${stack.slice(idx).concat(next).join(' -> ')}.`,
        });
      } else if (st === 0) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(id, 2);
  }

  for (const node of nodes) {
    if ((state.get(node.id) ?? 0) === 0) {
      dfs(node.id);
    }
  }
}

export function runDataValidation() {
  const issues = [];

  const itemsJson = readJson('content/items.json', issues);
  const skillsJson = readJson('content/skills.json', issues);
  const attacksJson = readJson('content/attacks.json', issues);
  const enemiesJson = readJson('content/enemies.json', issues);
  const npcsJson = readJson('content/npcs.json', issues);
  const questsJson = readJson('content/quests.json', issues);
  const regionJson = readJson('content/region.json', issues);
  const combatTuningJson = readJson('tuning/combat-tuning.json', issues);
  const gateConfigJson = readJson('tuning/gate-config.json', issues);
  const manifestJson = readJson('assets/manifest.json', issues);

  // 1. Manifest
  const manifestIds = new Set();
  if (isRecord(manifestJson)) {
    checkAllowedKeys(manifestJson, new Set(['schemaVersion', 'assets']), 'manifest', issues);
    checkSchemaVersion(manifestJson, 'manifest', issues);
    const ids = checkUniqueIdArray(manifestJson.assets, 'manifest.assets', issues);
    checkExactExpectedIds(ids, EXPECTED_MANIFEST_IDS, 'manifest.assets', issues);
    for (const id of ids) manifestIds.add(id);

    const allowedAssetKeys = new Set([
      'schemaVersion',
      'id',
      'category',
      'description',
      'generatorVersion',
      'seed',
      'method',
      'format',
      'dimensions',
      'triangleBudgets',
      'lods',
      'textureBytes',
      'hash',
      'provenance',
      'rightsStatus',
      'status',
    ]);
    if (Array.isArray(manifestJson.assets)) {
      for (let i = 0; i < manifestJson.assets.length; i += 1) {
        const asset = manifestJson.assets[i];
        const p = `manifest.assets[${i}]`;
        if (!isRecord(asset)) continue;
        checkAllowedKeys(asset, allowedAssetKeys, p, issues);
        checkSchemaVersion(asset, p, issues);
        checkEnum(
          asset.category,
          [
            'character',
            'enemy',
            'boss',
            'npc',
            'weapon',
            'rig',
            'animation',
            'environment',
            'vfx',
            'ui',
            'audio',
          ],
          `${p}.category`,
          issues,
        );
        checkString(asset.description, `${p}.description`, issues);
        checkString(asset.generatorVersion, `${p}.generatorVersion`, issues);
        checkNonNegativeInt(asset.seed, `${p}.seed`, issues);
        checkEnum(
          asset.method,
          ['procedural-ts', 'procedural-svg', 'procedural-webaudio', 'authored-json'],
          `${p}.method`,
          issues,
        );
        checkEnum(
          asset.format,
          ['babylon-mesh', 'json-rig', 'json-clip', 'svg-atlas', 'webaudio-synth'],
          `${p}.format`,
          issues,
        );
        if (!isRecord(asset.dimensions)) {
          issues.push({ path: `${p}.dimensions`, message: 'Expected object.' });
        } else {
          for (const [dk, dv] of Object.entries(asset.dimensions)) {
            checkPositive(dv, `${p}.dimensions.${dk}`, issues);
          }
        }
        if (!isRecord(asset.triangleBudgets)) {
          issues.push({ path: `${p}.triangleBudgets`, message: 'Expected object.' });
        } else {
          checkAllowedKeys(
            asset.triangleBudgets,
            new Set(['lod0', 'lod1', 'lod2']),
            `${p}.triangleBudgets`,
            issues,
          );
          checkNonNegativeInt(asset.triangleBudgets.lod0, `${p}.triangleBudgets.lod0`, issues);
          checkNonNegativeInt(asset.triangleBudgets.lod1, `${p}.triangleBudgets.lod1`, issues);
          checkNonNegativeInt(asset.triangleBudgets.lod2, `${p}.triangleBudgets.lod2`, issues);
          if (
            asset.triangleBudgets.lod1 > asset.triangleBudgets.lod0 ||
            asset.triangleBudgets.lod2 > asset.triangleBudgets.lod1
          ) {
            issues.push({
              path: `${p}.triangleBudgets`,
              message: 'Triangle budgets must satisfy lod0 >= lod1 >= lod2.',
            });
          }
        }
        if (!Array.isArray(asset.lods)) {
          issues.push({ path: `${p}.lods`, message: 'Expected array.' });
        } else {
          for (let j = 0; j < asset.lods.length; j += 1) {
            const lod = asset.lods[j];
            const lp = `${p}.lods[${j}]`;
            if (!isRecord(lod)) continue;
            checkAllowedKeys(
              lod,
              new Set(['level', 'maxTriangles', 'screenThresholdPx']),
              lp,
              issues,
            );
            if (lod.level !== 0 && lod.level !== 1 && lod.level !== 2) {
              issues.push({ path: `${lp}.level`, message: 'LOD level must be 0, 1, or 2.' });
            }
            checkNonNegativeInt(lod.maxTriangles, `${lp}.maxTriangles`, issues);
            checkNonNegativeInt(lod.screenThresholdPx, `${lp}.screenThresholdPx`, issues);
          }
        }
        checkNonNegativeInt(asset.textureBytes, `${p}.textureBytes`, issues);
        checkString(asset.hash, `${p}.hash`, issues);
        if (!isRecord(asset.provenance)) {
          issues.push({ path: `${p}.provenance`, message: 'Expected provenance object.' });
        } else {
          checkAllowedKeys(
            asset.provenance,
            new Set(['author', 'source', 'createdAt', 'prompt', 'tool', 'notes']),
            `${p}.provenance`,
            issues,
          );
          checkString(asset.provenance.author, `${p}.provenance.author`, issues);
          checkString(asset.provenance.source, `${p}.provenance.source`, issues);
          checkString(asset.provenance.createdAt, `${p}.provenance.createdAt`, issues);
          if (asset.provenance.prompt !== null) {
            checkString(asset.provenance.prompt, `${p}.provenance.prompt`, issues);
          }
          checkString(asset.provenance.tool, `${p}.provenance.tool`, issues);
          checkString(asset.provenance.notes, `${p}.provenance.notes`, issues);
        }
        checkEnum(
          asset.rightsStatus,
          ['original-internal', 'development-pending-review'],
          `${p}.rightsStatus`,
          issues,
        );
        checkEnum(
          asset.status,
          ['planned', 'generated', 'validated', 'art-approved'],
          `${p}.status`,
          issues,
        );
      }
    }
  }

  // 2. Items
  const itemIds = new Set();
  if (isRecord(itemsJson)) {
    checkAllowedKeys(itemsJson, new Set(['schemaVersion', 'items']), 'items', issues);
    checkSchemaVersion(itemsJson, 'items', issues);
    const ids = checkUniqueIdArray(itemsJson.items, 'items.items', issues);
    checkExactExpectedIds(ids, EXPECTED_ITEM_IDS, 'items.items', issues);
    for (const id of ids) itemIds.add(id);

    if (Array.isArray(itemsJson.items)) {
      for (let i = 0; i < itemsJson.items.length; i += 1) {
        const item = itemsJson.items[i];
        const p = `items.items[${i}]`;
        if (!isRecord(item)) continue;
        checkAllowedKeys(
          item,
          new Set([
            'id',
            'kind',
            'name',
            'description',
            'slot',
            'starter',
            'maxStack',
            'acquisitionId',
            'modifiers',
          ]),
          p,
          issues,
        );
        checkEnum(
          item.kind,
          ['weapon', 'shield', 'armor', 'consumable', 'relic'],
          `${p}.kind`,
          issues,
        );
        checkString(item.name, `${p}.name`, issues);
        checkString(item.description, `${p}.description`, issues);
        if (item.slot !== null) {
          checkEnum(
            item.slot,
            ['weapon', 'shield', 'helm', 'chest', 'greaves', 'cloak', 'relic'],
            `${p}.slot`,
            issues,
          );
        }
        checkBoolean(item.starter, `${p}.starter`, issues);
        if (checkNonNegativeInt(item.maxStack, `${p}.maxStack`, issues) && item.maxStack === 0) {
          issues.push({ path: `${p}.maxStack`, message: 'maxStack must be >= 1.' });
        }
        checkString(item.acquisitionId, `${p}.acquisitionId`, issues);
        if (!isRecord(item.modifiers)) {
          issues.push({ path: `${p}.modifiers`, message: 'Expected modifiers object.' });
        } else {
          checkAllowedKeys(
            item.modifiers,
            new Set([
              'baseDamage',
              'defense',
              'damageMultiplier',
              'guardDamageReduction',
              'guardArcDeg',
              'healAmount',
              'maxCharges',
            ]),
            `${p}.modifiers`,
            issues,
          );
          for (const [mk, mv] of Object.entries(item.modifiers)) {
            checkNonNegative(mv, `${p}.modifiers.${mk}`, issues);
          }
        }
      }
    }
  }

  // 3. Attacks
  const attackMap = new Map();
  if (isRecord(attacksJson)) {
    checkAllowedKeys(attacksJson, new Set(['schemaVersion', 'attacks']), 'attacks', issues);
    checkSchemaVersion(attacksJson, 'attacks', issues);
    checkUniqueIdArray(attacksJson.attacks, 'attacks.attacks', issues);
    if (Array.isArray(attacksJson.attacks)) {
      for (let i = 0; i < attacksJson.attacks.length; i += 1) {
        const atk = attacksJson.attacks[i];
        const p = `attacks.attacks[${i}]`;
        if (!isRecord(atk)) continue;
        if (typeof atk.id === 'string') attackMap.set(atk.id, atk);
        checkAllowedKeys(
          atk,
          new Set([
            'id',
            'owner',
            'name',
            'startupMs',
            'activeMs',
            'recoveryMs',
            'staminaCost',
            'damageMultiplier',
            'poiseDamage',
            'parryable',
            'blockable',
            'unblockable',
            'hitShape',
            'animationId',
            'rangeM',
            'safeOutsideRadiusM',
            'comboSegments',
          ]),
          p,
          issues,
        );
        checkEnum(atk.owner, ['player', 'enemy', 'boss'], `${p}.owner`, issues);
        checkString(atk.name, `${p}.name`, issues);
        checkPositive(atk.startupMs, `${p}.startupMs`, issues);
        checkPositive(atk.activeMs, `${p}.activeMs`, issues);
        checkPositive(atk.recoveryMs, `${p}.recoveryMs`, issues);
        checkNonNegative(atk.staminaCost, `${p}.staminaCost`, issues);
        checkNonNegative(atk.damageMultiplier, `${p}.damageMultiplier`, issues);
        checkNonNegative(atk.poiseDamage, `${p}.poiseDamage`, issues);
        checkBoolean(atk.parryable, `${p}.parryable`, issues);
        checkBoolean(atk.blockable, `${p}.blockable`, issues);
        checkBoolean(atk.unblockable, `${p}.unblockable`, issues);
        if (atk.unblockable === true && (atk.parryable === true || atk.blockable === true)) {
          issues.push({
            path: p,
            message: 'Unblockable attack must have parryable=false and blockable=false.',
          });
        }
        checkEnum(
          atk.hitShape,
          ['weapon-sweep', 'self-buff', 'lunge-capsule', 'overhead-arc', 'shield-cone', 'ring-aoe'],
          `${p}.hitShape`,
          issues,
        );
        checkString(atk.animationId, `${p}.animationId`, issues);
        checkNonNegative(atk.rangeM, `${p}.rangeM`, issues);
        if (atk.safeOutsideRadiusM !== undefined) {
          checkPositive(atk.safeOutsideRadiusM, `${p}.safeOutsideRadiusM`, issues);
        }
        if (atk.comboSegments !== undefined) {
          if (!Array.isArray(atk.comboSegments)) {
            issues.push({ path: `${p}.comboSegments`, message: 'Expected array.' });
          } else {
            for (let j = 0; j < atk.comboSegments.length; j += 1) {
              const seg = atk.comboSegments[j];
              const sp = `${p}.comboSegments[${j}]`;
              if (!isRecord(seg)) continue;
              checkAllowedKeys(seg, new Set(['gapMs', 'activeMs']), sp, issues);
              checkPositive(seg.gapMs, `${sp}.gapMs`, issues);
              checkPositive(seg.activeMs, `${sp}.activeMs`, issues);
            }
          }
        }
      }
    }
  }

  // 4. Skills
  if (isRecord(skillsJson)) {
    checkAllowedKeys(
      skillsJson,
      new Set(['schemaVersion', 'nodes', 'activeSkills']),
      'skills',
      issues,
    );
    checkSchemaVersion(skillsJson, 'skills', issues);
    const nodeIds = checkUniqueIdArray(skillsJson.nodes, 'skills.nodes', issues);
    checkExactExpectedIds(nodeIds, EXPECTED_SKILL_NODE_IDS, 'skills.nodes', issues);
    const activeIds = checkUniqueIdArray(skillsJson.activeSkills, 'skills.activeSkills', issues);
    checkExactExpectedIds(activeIds, EXPECTED_ACTIVE_SKILL_IDS, 'skills.activeSkills', issues);

    const nodeSet = new Set(nodeIds);
    const activeSet = new Set(activeIds);
    const dagNodes = [];

    if (Array.isArray(skillsJson.nodes)) {
      for (let i = 0; i < skillsJson.nodes.length; i += 1) {
        const node = skillsJson.nodes[i];
        const p = `skills.nodes[${i}]`;
        if (!isRecord(node)) continue;
        checkAllowedKeys(
          node,
          new Set(['id', 'branch', 'name', 'description', 'cost', 'prerequisiteIds', 'effect']),
          p,
          issues,
        );
        checkEnum(node.branch, ['vanguard', 'warden', 'ashbound'], `${p}.branch`, issues);
        checkString(node.name, `${p}.name`, issues);
        checkString(node.description, `${p}.description`, issues);
        if (checkNonNegativeInt(node.cost, `${p}.cost`, issues) && node.cost !== 1) {
          issues.push({ path: `${p}.cost`, message: 'Skill node cost must be 1.' });
        }
        const prereqs = [];
        if (Array.isArray(node.prerequisiteIds)) {
          for (let j = 0; j < node.prerequisiteIds.length; j += 1) {
            const pr = node.prerequisiteIds[j];
            if (checkString(pr, `${p}.prerequisiteIds[${j}]`, issues)) {
              if (!nodeSet.has(pr)) {
                issues.push({
                  path: `${p}.prerequisiteIds[${j}]`,
                  message: `Unknown prerequisiteId "${pr}".`,
                });
              }
              prereqs.push(pr);
            }
          }
        }
        if (typeof node.id === 'string') dagNodes.push({ id: node.id, edges: prereqs });
        if (isRecord(node.effect)) {
          checkAllowedKeys(
            node.effect,
            new Set(['kind', 'value', 'activeSkillId']),
            `${p}.effect`,
            issues,
          );
          checkFinite(node.effect.value, `${p}.effect.value`, issues);
          if (
            node.effect.kind === 'unlockActiveSkill' &&
            checkString(node.effect.activeSkillId, `${p}.effect.activeSkillId`, issues) &&
            !activeSet.has(node.effect.activeSkillId)
          ) {
            issues.push({
              path: `${p}.effect.activeSkillId`,
              message: `Unknown activeSkillId "${node.effect.activeSkillId}".`,
            });
          }
        }
      }
    }
    checkAcyclicDag(dagNodes, 'skills.nodes', issues);

    if (Array.isArray(skillsJson.activeSkills)) {
      for (let i = 0; i < skillsJson.activeSkills.length; i += 1) {
        const sk = skillsJson.activeSkills[i];
        const p = `skills.activeSkills[${i}]`;
        if (!isRecord(sk)) continue;
        checkAllowedKeys(
          sk,
          new Set([
            'id',
            'name',
            'description',
            'unlockNodeId',
            'attackId',
            'staminaCost',
            'resonanceCost',
            'damageMultiplier',
            'poiseDamage',
            'absorbAmount',
            'durationMs',
            'startupMs',
            'activeMs',
            'recoveryMs',
            'cooldownMs',
          ]),
          p,
          issues,
        );
        if (
          checkString(sk.unlockNodeId, `${p}.unlockNodeId`, issues) &&
          !nodeSet.has(sk.unlockNodeId)
        ) {
          issues.push({
            path: `${p}.unlockNodeId`,
            message: `Unknown unlockNodeId "${sk.unlockNodeId}".`,
          });
        }
        if (checkString(sk.attackId, `${p}.attackId`, issues) && !attackMap.has(sk.attackId)) {
          issues.push({ path: `${p}.attackId`, message: `Unknown attackId "${sk.attackId}".` });
        }
        checkPositive(sk.startupMs, `${p}.startupMs`, issues);
        checkPositive(sk.activeMs, `${p}.activeMs`, issues);
        checkPositive(sk.recoveryMs, `${p}.recoveryMs`, issues);
        checkNonNegative(sk.staminaCost, `${p}.staminaCost`, issues);
        checkNonNegative(sk.resonanceCost, `${p}.resonanceCost`, issues);
      }
    }
  }

  // 5. Enemies
  const enemyIds = new Set();
  if (isRecord(enemiesJson)) {
    checkAllowedKeys(enemiesJson, new Set(['schemaVersion', 'enemies']), 'enemies', issues);
    checkSchemaVersion(enemiesJson, 'enemies', issues);
    const ids = checkUniqueIdArray(enemiesJson.enemies, 'enemies.enemies', issues);
    checkExactExpectedIds(ids, EXPECTED_ENEMY_IDS, 'enemies.enemies', issues);
    for (const id of ids) enemyIds.add(id);

    if (Array.isArray(enemiesJson.enemies)) {
      for (let i = 0; i < enemiesJson.enemies.length; i += 1) {
        const e = enemiesJson.enemies[i];
        const p = `enemies.enemies[${i}]`;
        if (!isRecord(e)) continue;
        checkAllowedKeys(
          e,
          new Set([
            'id',
            'name',
            'tier',
            'hp',
            'defense',
            'baseDamage',
            'poise',
            'staggerDurationMs',
            'rewardCinders',
            'heightM',
            'radiusM',
            'perceptionM',
            'sprintHearingM',
            'leashM',
            'rigId',
            'assetId',
            'attackIds',
            'canGuard',
            'canPatrol',
            'canFlank',
            'bossPhases',
          ]),
          p,
          issues,
        );
        checkEnum(e.tier, ['basic', 'elite', 'boss'], `${p}.tier`, issues);
        checkPositive(e.hp, `${p}.hp`, issues);
        checkNonNegative(e.defense, `${p}.defense`, issues);
        checkPositive(e.baseDamage, `${p}.baseDamage`, issues);
        checkPositive(e.poise, `${p}.poise`, issues);
        checkPositive(e.staggerDurationMs, `${p}.staggerDurationMs`, issues);
        checkNonNegativeInt(e.rewardCinders, `${p}.rewardCinders`, issues);
        if (checkString(e.rigId, `${p}.rigId`, issues) && !manifestIds.has(e.rigId)) {
          issues.push({ path: `${p}.rigId`, message: `Unknown rigId "${e.rigId}".` });
        }
        if (checkString(e.assetId, `${p}.assetId`, issues) && !manifestIds.has(e.assetId)) {
          issues.push({ path: `${p}.assetId`, message: `Unknown assetId "${e.assetId}".` });
        }
        const eAtkSet = new Set();
        if (Array.isArray(e.attackIds)) {
          for (let j = 0; j < e.attackIds.length; j += 1) {
            const aid = e.attackIds[j];
            if (!checkString(aid, `${p}.attackIds[${j}]`, issues)) continue;
            eAtkSet.add(aid);
            const atk = attackMap.get(aid);
            if (!atk) {
              issues.push({ path: `${p}.attackIds[${j}]`, message: `Unknown attackId "${aid}".` });
            } else {
              const minAnt = e.tier === 'boss' ? 500 : e.tier === 'elite' ? 450 : 350;
              if (atk.startupMs < minAnt) {
                issues.push({
                  path: `${p}.attackIds[${j}]`,
                  message: `startupMs=${atk.startupMs} < ${minAnt}ms for ${e.tier}.`,
                });
              }
              if (atk.recoveryMs < 350) {
                issues.push({
                  path: `${p}.attackIds[${j}]`,
                  message: `recoveryMs=${atk.recoveryMs} < 350ms.`,
                });
              }
            }
          }
        }
        if (e.tier === 'boss') {
          if (!Array.isArray(e.bossPhases) || e.bossPhases.length !== 3) {
            issues.push({ path: `${p}.bossPhases`, message: 'Boss must have 3 phases.' });
          } else {
            const expMax = [1.0, 0.65, 0.3];
            const expMin = [0.65, 0.3, 0.0];
            let prevMax = Infinity;
            for (let j = 0; j < e.bossPhases.length; j += 1) {
              const ph = e.bossPhases[j];
              const pp = `${p}.bossPhases[${j}]`;
              if (!isRecord(ph)) continue;
              if (ph.maxHpRatioInclusive >= prevMax) {
                issues.push({
                  path: `${pp}.maxHpRatioInclusive`,
                  message: 'Boss phase thresholds must be strictly descending.',
                });
              }
              if (
                Math.abs(ph.maxHpRatioInclusive - expMax[j]) > 1e-6 ||
                Math.abs(ph.minHpRatioExclusive - expMin[j]) > 1e-6
              ) {
                issues.push({ path: pp, message: `Invalid boss phase ${j + 1} thresholds.` });
              }
              prevMax = ph.maxHpRatioInclusive;
              if (Array.isArray(ph.attackWeights)) {
                for (let k = 0; k < ph.attackWeights.length; k += 1) {
                  const aw = ph.attackWeights[k];
                  if (isRecord(aw) && !eAtkSet.has(aw.attackId)) {
                    issues.push({
                      path: `${pp}.attackWeights[${k}].attackId`,
                      message: `Attack "${aw.attackId}" not in boss attackIds.`,
                    });
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // 6. Region
  const chunkIds = new Set();
  const shrineIds = new Set();
  const shortcutIds = new Set();
  const landmarkIds = new Set();

  if (isRecord(regionJson)) {
    checkAllowedKeys(
      regionJson,
      new Set([
        'schemaVersion',
        'id',
        'name',
        'initialSpawnShrineId',
        'chunks',
        'shrines',
        'shortcuts',
        'landmarks',
        'pickups',
        'spawns',
        'navNodes',
      ]),
      'region',
      issues,
    );
    checkSchemaVersion(regionJson, 'region', issues);
    for (const id of checkUniqueIdArray(regionJson.chunks, 'region.chunks', issues))
      chunkIds.add(id);
    checkExactExpectedIds([...chunkIds], EXPECTED_CHUNK_IDS, 'region.chunks', issues);
    for (const id of checkUniqueIdArray(regionJson.shrines, 'region.shrines', issues))
      shrineIds.add(id);
    checkExactExpectedIds([...shrineIds], EXPECTED_SHRINE_IDS, 'region.shrines', issues);
    for (const id of checkUniqueIdArray(regionJson.shortcuts, 'region.shortcuts', issues)) {
      shortcutIds.add(id);
    }
    checkExactExpectedIds([...shortcutIds], EXPECTED_SHORTCUT_IDS, 'region.shortcuts', issues);
    for (const id of checkUniqueIdArray(regionJson.landmarks, 'region.landmarks', issues)) {
      landmarkIds.add(id);
    }
    checkUniqueIdArray(regionJson.pickups, 'region.pickups', issues);
    checkUniqueIdArray(regionJson.spawns, 'region.spawns', issues);
    const navIds = checkUniqueIdArray(regionJson.navNodes, 'region.navNodes', issues);
    const navSet = new Set(navIds);

    if (!shrineIds.has(regionJson.initialSpawnShrineId)) {
      issues.push({
        path: 'region.initialSpawnShrineId',
        message: `Unknown initialSpawnShrineId "${regionJson.initialSpawnShrineId}".`,
      });
    }

    if (Array.isArray(regionJson.chunks)) {
      for (let i = 0; i < regionJson.chunks.length; i += 1) {
        const ch = regionJson.chunks[i];
        const p = `region.chunks[${i}]`;
        if (!isRecord(ch)) continue;
        checkVec3(ch.boundsMin, `${p}.boundsMin`, issues);
        checkVec3(ch.boundsMax, `${p}.boundsMax`, issues);
        if (Array.isArray(ch.connectedChunkIds)) {
          for (let j = 0; j < ch.connectedChunkIds.length; j += 1) {
            if (!chunkIds.has(ch.connectedChunkIds[j])) {
              issues.push({
                path: `${p}.connectedChunkIds[${j}]`,
                message: `Unknown chunkId "${ch.connectedChunkIds[j]}".`,
              });
            }
          }
        }
      }
    }

    if (Array.isArray(regionJson.pickups)) {
      for (let i = 0; i < regionJson.pickups.length; i += 1) {
        const pk = regionJson.pickups[i];
        if (!isRecord(pk)) continue;
        if (!itemIds.has(pk.itemId)) {
          issues.push({
            path: `region.pickups[${i}].itemId`,
            message: `Unknown itemId "${pk.itemId}".`,
          });
        }
        if (!chunkIds.has(pk.chunkId)) {
          issues.push({
            path: `region.pickups[${i}].chunkId`,
            message: `Unknown chunkId "${pk.chunkId}".`,
          });
        }
      }
    }

    const counts = new Map();
    if (Array.isArray(regionJson.spawns)) {
      for (let i = 0; i < regionJson.spawns.length; i += 1) {
        const sp = regionJson.spawns[i];
        if (!isRecord(sp)) continue;
        if (!enemyIds.has(sp.enemyId)) {
          issues.push({
            path: `region.spawns[${i}].enemyId`,
            message: `Unknown enemyId "${sp.enemyId}".`,
          });
        }
        if (!chunkIds.has(sp.chunkId)) {
          issues.push({
            path: `region.spawns[${i}].chunkId`,
            message: `Unknown chunkId "${sp.chunkId}".`,
          });
        }
        checkNonNegative(sp.patrolRadiusM, `region.spawns[${i}].patrolRadiusM`, issues);
        const k = `${sp.chunkId}:${sp.enemyId}`;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }

    const expectedEncounters = [
      ['subzone-village', 'hollow-soldier', 3],
      ['subzone-woods', 'hollow-soldier', 2],
      ['subzone-woods', 'ash-hound', 3],
      ['subzone-chapel', 'hollow-soldier', 2],
      ['subzone-chapel', 'fallen-knight', 1],
      ['dungeon-crypt', 'hollow-soldier', 2],
      ['dungeon-crypt', 'ash-hound', 2],
      ['dungeon-crypt', 'hollow-guard', 1],
    ];
    for (const [cid, eid, expCount] of expectedEncounters) {
      const actual = counts.get(`${cid}:${eid}`) ?? 0;
      if (actual !== expCount) {
        issues.push({
          path: 'region.spawns',
          message: `Expected ${expCount} "${eid}" in "${cid}", got ${actual}.`,
        });
      }
    }

    if (Array.isArray(regionJson.navNodes)) {
      for (let i = 0; i < regionJson.navNodes.length; i += 1) {
        const nv = regionJson.navNodes[i];
        if (!isRecord(nv)) continue;
        if (!chunkIds.has(nv.chunkId)) {
          issues.push({
            path: `region.navNodes[${i}].chunkId`,
            message: `Unknown chunkId "${nv.chunkId}".`,
          });
        }
        if (Array.isArray(nv.neighborIds)) {
          for (let j = 0; j < nv.neighborIds.length; j += 1) {
            if (!navSet.has(nv.neighborIds[j])) {
              issues.push({
                path: `region.navNodes[${i}].neighborIds[${j}]`,
                message: `Unknown navNode "${nv.neighborIds[j]}".`,
              });
            }
          }
        }
      }
    }
  }

  // 7. NPCs & Quests
  const npcIds = new Set();
  if (isRecord(npcsJson)) {
    checkAllowedKeys(npcsJson, new Set(['schemaVersion', 'npcs']), 'npcs', issues);
    checkSchemaVersion(npcsJson, 'npcs', issues);
    for (const id of checkUniqueIdArray(npcsJson.npcs, 'npcs.npcs', issues)) npcIds.add(id);
    checkExactExpectedIds([...npcIds], EXPECTED_NPC_IDS, 'npcs.npcs', issues);
  }

  const questIds = new Set();
  if (isRecord(questsJson)) {
    checkAllowedKeys(questsJson, new Set(['schemaVersion', 'quests']), 'quests', issues);
    checkSchemaVersion(questsJson, 'quests', issues);
    for (const id of checkUniqueIdArray(questsJson.quests, 'quests.quests', issues))
      questIds.add(id);
    checkExactExpectedIds([...questIds], EXPECTED_QUEST_IDS, 'quests.quests', issues);

    if (Array.isArray(questsJson.quests)) {
      for (let i = 0; i < questsJson.quests.length; i += 1) {
        const q = questsJson.quests[i];
        const p = `quests.quests[${i}]`;
        if (!isRecord(q)) continue;
        checkNonNegativeInt(q.rewardCinders, `${p}.rewardCinders`, issues);
        if (q.rewardItemId !== null && !itemIds.has(q.rewardItemId)) {
          issues.push({
            path: `${p}.rewardItemId`,
            message: `Unknown itemId "${q.rewardItemId}".`,
          });
        }
        const stepIds = checkUniqueIdArray(q.steps, `${p}.steps`, issues);
        const stepSet = new Set(stepIds);
        if (!stepSet.has(q.startStepId)) {
          issues.push({
            path: `${p}.startStepId`,
            message: `Unknown startStepId "${q.startStepId}".`,
          });
        }
        const dag = [];
        if (Array.isArray(q.steps)) {
          for (let j = 0; j < q.steps.length; j += 1) {
            const st = q.steps[j];
            const sp = `${p}.steps[${j}]`;
            if (!isRecord(st)) continue;
            if (st.triggerKind === 'reach-zone' && !chunkIds.has(st.targetId)) {
              issues.push({ path: `${sp}.targetId`, message: `Unknown chunkId "${st.targetId}".` });
            } else if (st.triggerKind === 'talk-npc' && !npcIds.has(st.targetId)) {
              issues.push({ path: `${sp}.targetId`, message: `Unknown npcId "${st.targetId}".` });
            } else if (st.triggerKind === 'open-shortcut' && !shortcutIds.has(st.targetId)) {
              issues.push({
                path: `${sp}.targetId`,
                message: `Unknown shortcutId "${st.targetId}".`,
              });
            } else if (st.triggerKind === 'defeat-enemy' && !enemyIds.has(st.targetId)) {
              issues.push({ path: `${sp}.targetId`, message: `Unknown enemyId "${st.targetId}".` });
            } else if (st.triggerKind === 'inspect-landmark' && !landmarkIds.has(st.targetId)) {
              issues.push({
                path: `${sp}.targetId`,
                message: `Unknown landmarkId "${st.targetId}".`,
              });
            }
            const edges = [];
            if (st.nextStepId !== null) {
              if (!stepSet.has(st.nextStepId)) {
                issues.push({
                  path: `${sp}.nextStepId`,
                  message: `Unknown nextStepId "${st.nextStepId}".`,
                });
              }
              edges.push(st.nextStepId);
            }
            dag.push({ id: st.id, edges });
          }
        }
        checkAcyclicDag(dag, `${p}.steps`, issues);
      }
    }
  }

  if (isRecord(npcsJson) && Array.isArray(npcsJson.npcs)) {
    for (let i = 0; i < npcsJson.npcs.length; i += 1) {
      const npc = npcsJson.npcs[i];
      const p = `npcs.npcs[${i}]`;
      if (!isRecord(npc)) continue;
      if (!chunkIds.has(npc.chunkId)) {
        issues.push({ path: `${p}.chunkId`, message: `Unknown chunkId "${npc.chunkId}".` });
      }
      if (!manifestIds.has(npc.assetId)) {
        issues.push({ path: `${p}.assetId`, message: `Unknown assetId "${npc.assetId}".` });
      }
      if (Array.isArray(npc.questIds)) {
        for (let j = 0; j < npc.questIds.length; j += 1) {
          if (!questIds.has(npc.questIds[j])) {
            issues.push({
              path: `${p}.questIds[${j}]`,
              message: `Unknown questId "${npc.questIds[j]}".`,
            });
          }
        }
      }
    }
  }

  // 8. Combat Tuning & Gate Config
  if (isRecord(combatTuningJson)) {
    checkSchemaVersion(combatTuningJson, 'combatTuning', issues);
    if (isRecord(combatTuningJson.hero) && Array.isArray(combatTuningJson.hero.startingEquipped)) {
      for (let i = 0; i < combatTuningJson.hero.startingEquipped.length; i += 1) {
        const iid = combatTuningJson.hero.startingEquipped[i];
        if (!itemIds.has(iid)) {
          issues.push({
            path: `combatTuning.hero.startingEquipped[${i}]`,
            message: `Unknown itemId "${iid}".`,
          });
        }
      }
    }
  }

  if (isRecord(gateConfigJson)) {
    checkSchemaVersion(gateConfigJson, 'gateConfig', issues);
    checkString(gateConfigJson.activeMilestone, 'gateConfig.activeMilestone', issues);
    if (!isRecord(gateConfigJson.qaScenePerfMetrics)) {
      issues.push({ path: 'gateConfig.qaScenePerfMetrics', message: 'Expected object.' });
    } else {
      const qm = gateConfigJson.qaScenePerfMetrics;
      checkBoolean(qm.required, 'gateConfig.qaScenePerfMetrics.required', issues);
      checkBoolean(qm.notApplicable, 'gateConfig.qaScenePerfMetrics.notApplicable', issues);
      checkString(qm.reason, 'gateConfig.qaScenePerfMetrics.reason', issues);
      checkString(qm.metricsPath, 'gateConfig.qaScenePerfMetrics.metricsPath', issues);
      if (qm.required === qm.notApplicable) {
        issues.push({
          path: 'gateConfig.qaScenePerfMetrics',
          message: 'required and notApplicable must be mutually exclusive.',
        });
      }
    }
  }

  if (issues.length > 0) {
    const details = issues.map((i) => `  - [${i.path}] ${i.message}`).join('\n');
    throw new Error(`validate-data failed (${issues.length} issues):\n${details}`);
  }

  return {
    ok: true,
    counts: {
      items: itemIds.size,
      skillNodes: EXPECTED_SKILL_NODE_IDS.length,
      activeSkills: EXPECTED_ACTIVE_SKILL_IDS.length,
      attacks: attackMap.size,
      enemies: enemyIds.size,
      npcs: npcIds.size,
      quests: questIds.size,
      chunks: chunkIds.size,
      shrines: shrineIds.size,
      shortcuts: shortcutIds.size,
      manifestAssets: manifestIds.size,
    },
    gateConfig: gateConfigJson,
    combatTuning: combatTuningJson,
  };
}

if (
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('validate-data.mjs')
) {
  const result = runDataValidation();
  console.log(
    `validate-data: OK (schemaVersion=1, items=${result.counts.items}, skills=${result.counts.skillNodes}+${result.counts.activeSkills}, enemies=${result.counts.enemies}, npcs=${result.counts.npcs}, quests=${result.counts.quests}, chunks=${result.counts.chunks}, shrines=${result.counts.shrines}, shortcuts=${result.counts.shortcuts}, manifest=${result.counts.manifestAssets}).`,
  );
}
