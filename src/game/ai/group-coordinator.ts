import type { Vec3 } from '../../core/physics/physics-port';
import { loadValidatedData, type CombatTuningCatalog } from '../../data';
import type {
  CoordinatorAgentInput,
  CoordinatorDirective,
  GroupCombatCoordinator,
  GroupCoordinatorSnapshot,
} from './ai-port';

export interface GroupCoordinatorOptions {
  readonly maxActiveRegular?: number;
  readonly maxAttackTokens?: number;
  readonly activationRadiusM?: number;
  readonly tuning?: CombatTuningCatalog;
}

export const DEFAULT_ACTIVATION_RADIUS_M = 28;

export function createGroupCombatCoordinator(
  options: GroupCoordinatorOptions = {},
): GroupCombatCoordinator {
  const tuning = options.tuning ?? loadValidatedData().bundle.combatTuning;
  const maxActiveRegular = options.maxActiveRegular ?? tuning.ai.maxActiveNearbyRegular;
  const maxAttackTokens = options.maxAttackTokens ?? tuning.ai.maxSimultaneousAttackTokens;
  const activationRadiusM = options.activationRadiusM ?? DEFAULT_ACTIVATION_RADIUS_M;

  const heldTokens = new Set<string>();
  let activeRegularIds: string[] = [];

  return {
    evaluate(
      agents: readonly CoordinatorAgentInput[],
      _playerPos: Vec3,
    ): ReadonlyMap<string, CoordinatorDirective> {
      const directives = new Map<string, CoordinatorDirective>();

      // 1. Determine active regular enemies (max 4 nearest alive within activationRadiusM)
      const regularCandidates = agents
        .filter((a) => a.tier !== 'boss' && a.state !== 'dead')
        .sort((a, b) => {
          const diff = a.distanceToPlayerM - b.distanceToPlayerM;
          if (Math.abs(diff) > 1e-4) {
            return diff;
          }
          return a.instanceId.localeCompare(b.instanceId);
        });

      const activeSet = new Set<string>();
      for (const candidate of regularCandidates) {
        if (activeSet.size >= maxActiveRegular) {
          break;
        }
        // Keep returning agents active until they reach home, or those within activationRadiusM
        if (candidate.distanceToPlayerM <= activationRadiusM || candidate.state === 'return') {
          activeSet.add(candidate.instanceId);
        }
      }
      activeRegularIds = [...activeSet];

      // 2. Release tokens from dead, staggered, sleeping, patrolling, searching, returning, or inactive agents
      const agentById = new Map<string, CoordinatorAgentInput>();
      for (const agent of agents) {
        agentById.set(agent.instanceId, agent);
      }

      for (const holderId of [...heldTokens]) {
        const holder = agentById.get(holderId);
        if (!holder) {
          heldTokens.delete(holderId);
          continue;
        }
        const isRegularActive = holder.tier === 'boss' || activeSet.has(holder.instanceId);
        const holdingStateValid =
          holder.state === 'chase' ||
          holder.state === 'strafe' ||
          holder.state === 'telegraph' ||
          holder.state === 'active' ||
          holder.state === 'recover';

        if (
          !isRegularActive ||
          !holdingStateValid ||
          (!holder.wantsAttackToken &&
            holder.state !== 'telegraph' &&
            holder.state !== 'active' &&
            holder.state !== 'recover')
        ) {
          heldTokens.delete(holderId);
        }
      }

      // 3. Assign free attack tokens deterministically up to maxAttackTokens (2)
      if (heldTokens.size < maxAttackTokens) {
        const eligibleForToken = regularCandidates
          .filter((a) => {
            if (!activeSet.has(a.instanceId)) return false;
            if (heldTokens.has(a.instanceId)) return false;
            if (!a.wantsAttackToken || a.inAttackCooldown) return false;
            return a.state === 'chase' || a.state === 'strafe';
          })
          .sort((a, b) => {
            const diff = a.distanceToPlayerM - b.distanceToPlayerM;
            if (Math.abs(diff) > 1e-4) {
              return diff;
            }
            return a.instanceId.localeCompare(b.instanceId);
          });

        for (const candidate of eligibleForToken) {
          if (heldTokens.size >= maxAttackTokens) {
            break;
          }
          heldTokens.add(candidate.instanceId);
        }
      }

      // 4. Build per-agent directives with alternating strafe direction signs
      let strafeCounter = 0;
      const sortedAll = [...agents].sort((a, b) => a.instanceId.localeCompare(b.instanceId));
      for (const agent of sortedAll) {
        const isActive =
          agent.state === 'dead'
            ? false
            : agent.tier === 'boss'
              ? true
              : activeSet.has(agent.instanceId);
        const hasToken = isActive && heldTokens.has(agent.instanceId);
        const strafeSign: 1 | -1 = strafeCounter % 2 === 0 ? 1 : -1;
        if (!hasToken && isActive) {
          strafeCounter += 1;
        }
        directives.set(agent.instanceId, {
          isActiveInProximity: isActive,
          hasAttackToken: hasToken,
          strafeDirectionSign: strafeSign,
        });
      }

      return directives;
    },

    getSnapshot(): GroupCoordinatorSnapshot {
      return {
        activeRegularIds: [...activeRegularIds],
        tokenHolderIds: [...heldTokens],
        maxActiveRegular,
        maxAttackTokens,
      };
    },

    releaseToken(instanceId: string): void {
      heldTokens.delete(instanceId);
    },

    reset(): void {
      heldTokens.clear();
      activeRegularIds = [];
    },
  };
}
