import itemsJson from './content/items.json';
import skillsJson from './content/skills.json';
import attacksJson from './content/attacks.json';
import enemiesJson from './content/enemies.json';
import npcsJson from './content/npcs.json';
import questsJson from './content/quests.json';
import regionJson from './content/region.json';
import combatTuningJson from './tuning/combat-tuning.json';
import gateConfigJson from './tuning/gate-config.json';
import manifestJson from './assets/manifest.json';
import {
  type AssetManifest,
  type GameDataBundle,
  type GateConfig,
  type SchemaIssue,
  validateAssetManifest,
  validateGameDataBundle,
  validateGateConfig,
} from './schemas/data-schemas';

export * from './schemas/data-schemas';

export interface ValidatedDataPackage {
  readonly bundle: GameDataBundle;
  readonly manifest: AssetManifest;
  readonly gateConfig: GateConfig;
}

function formatIssues(label: string, issues: readonly SchemaIssue[]): string {
  return `${label} validation failed:\n${issues.map((i) => `  - [${i.path}] ${i.message}`).join('\n')}`;
}

export function loadValidatedData(): ValidatedDataPackage {
  const manifestRes = validateAssetManifest(manifestJson);
  if (!manifestRes.ok) {
    throw new Error(formatIssues('AssetManifest', manifestRes.issues));
  }

  const gateRes = validateGateConfig(gateConfigJson);
  if (!gateRes.ok) {
    throw new Error(formatIssues('GateConfig', gateRes.issues));
  }

  const bundleRes = validateGameDataBundle(
    {
      items: itemsJson,
      skills: skillsJson,
      attacks: attacksJson,
      enemies: enemiesJson,
      npcs: npcsJson,
      quests: questsJson,
      region: regionJson,
      combatTuning: combatTuningJson,
    },
    manifestRes.value,
  );

  if (!bundleRes.ok) {
    throw new Error(formatIssues('GameDataBundle', bundleRes.issues));
  }

  return {
    bundle: bundleRes.value,
    manifest: manifestRes.value,
    gateConfig: gateRes.value,
  };
}
