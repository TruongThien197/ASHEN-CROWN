export type OnboardingPromptStage =
  'move' | 'light-heavy' | 'dodge-block' | 'parry-riposte' | 'shrine-heal' | 'completed';

export const ONBOARDING_STAGE_ORDER: readonly OnboardingPromptStage[] = [
  'move',
  'light-heavy',
  'dodge-block',
  'parry-riposte',
  'shrine-heal',
  'completed',
];

export const ONBOARDING_MOVE_THRESHOLD_SEC = 1.0;
export const ONBOARDING_MOVE_THRESHOLD_M = 2.5;
export const MAX_REPROMPTS_PER_ENCOUNTER = 1;

export interface OnboardingPromptContent {
  readonly stage: OnboardingPromptStage;
  readonly title: string;
  readonly message: string;
  readonly controlsHint: string;
  readonly optional: boolean;
}

const PROMPT_CONTENT_BY_STAGE: Readonly<
  Record<Exclude<OnboardingPromptStage, 'completed'>, OnboardingPromptContent>
> = {
  move: {
    stage: 'move',
    title: 'Awaken in Ashen March',
    message: 'Move along the ruined approach and survey your surroundings.',
    controlsHint: 'WASD Move · Mouse Look · Shift Sprint',
    optional: false,
  },
  'light-heavy': {
    stage: 'light-heavy',
    title: 'Strike the Hollowed',
    message: 'Lock onto the fallen sentry and commit deliberate sword strikes.',
    controlsHint: 'Tab Lock-On · LMB Light Combo · F Heavy Cleave',
    optional: false,
  },
  'dodge-block': {
    stage: 'dodge-block',
    title: 'Endure or Evade',
    message: 'Raise your shield against steel or dodge through telegraphed blows.',
    controlsHint: 'RMB Hold Guard · Space Dodge',
    optional: false,
  },
  'parry-riposte': {
    stage: 'parry-riposte',
    title: 'Turn the Blade',
    message: 'Time a parry as the strike lands to break posture and riposte.',
    controlsHint: 'Q Parry · LMB Riposte',
    optional: true,
  },
  'shrine-heal': {
    stage: 'shrine-heal',
    title: 'Kindle the Ember',
    message: 'Draw from your Ember Flask when wounded, or rest at a Shrine to restore strength.',
    controlsHint: 'R Ember Flask · E Interact / Shrine',
    optional: false,
  },
};

export interface OnboardingObservedActions {
  readonly dtSec?: number;
  readonly movedDistanceM?: number;
  readonly lookMoved?: boolean;
  readonly lightAttackPerformed?: boolean;
  readonly heavyAttackPerformed?: boolean;
  readonly dodgePerformed?: boolean;
  readonly blockPerformed?: boolean;
  readonly parryPerformed?: boolean;
  readonly ripostePerformed?: boolean;
  readonly shrineRested?: boolean;
  readonly healPerformed?: boolean;
}

export interface OnboardingPromptSnapshot {
  readonly stage: OnboardingPromptStage;
  readonly visible: boolean;
  readonly blocking: false;
  readonly prompt: OnboardingPromptContent | null;
  readonly completedStages: readonly OnboardingPromptStage[];
  readonly dismissedCount: number;
  readonly repromptCount: number;
  readonly moveTimeSec: number;
  readonly movedDistanceM: number;
}

export interface OnboardingPromptStateMachine {
  observe(actions: OnboardingObservedActions): OnboardingPromptSnapshot;
  dismissCurrent(): OnboardingPromptSnapshot;
  repromptOnFailure(): boolean;
  reset(): OnboardingPromptSnapshot;
  restoreSnapshot(snapshot: OnboardingPromptSnapshot): void;
  exportSnapshot(): OnboardingPromptSnapshot;
}

export function createOnboardingPromptStateMachine(
  initialSnapshot?: OnboardingPromptSnapshot,
): OnboardingPromptStateMachine {
  let stage: OnboardingPromptStage = initialSnapshot?.stage ?? 'move';
  let visible: boolean =
    initialSnapshot !== undefined ? initialSnapshot.visible : stage !== 'completed';
  let completedStages = new Set<OnboardingPromptStage>(initialSnapshot?.completedStages ?? []);
  let dismissedCount = initialSnapshot?.dismissedCount ?? 0;
  let repromptCount = initialSnapshot?.repromptCount ?? 0;
  let moveTimeSec = initialSnapshot?.moveTimeSec ?? 0;
  let movedDistanceM = initialSnapshot?.movedDistanceM ?? 0;

  function advanceFromCurrent(markCompleted: boolean): void {
    if (stage === 'completed') {
      visible = false;
      return;
    }
    if (markCompleted) {
      completedStages.add(stage);
    }
    const idx = ONBOARDING_STAGE_ORDER.indexOf(stage);
    const next = ONBOARDING_STAGE_ORDER[idx + 1] ?? 'completed';
    stage = next;
    visible = stage !== 'completed';
  }

  function buildSnapshot(): OnboardingPromptSnapshot {
    const prompt = stage === 'completed' || !visible ? null : PROMPT_CONTENT_BY_STAGE[stage];
    return {
      stage,
      visible,
      blocking: false,
      prompt,
      completedStages: [...completedStages],
      dismissedCount,
      repromptCount,
      moveTimeSec,
      movedDistanceM,
    };
  }

  return {
    observe(actions: OnboardingObservedActions): OnboardingPromptSnapshot {
      if (stage === 'completed') {
        return buildSnapshot();
      }

      const safeDt =
        actions.dtSec !== undefined && Number.isFinite(actions.dtSec) && actions.dtSec > 0
          ? actions.dtSec
          : 0;
      const safeDist =
        actions.movedDistanceM !== undefined &&
        Number.isFinite(actions.movedDistanceM) &&
        actions.movedDistanceM > 0
          ? actions.movedDistanceM
          : 0;

      if (safeDist > 0.001) {
        moveTimeSec += safeDt;
        movedDistanceM += safeDist;
      }

      switch (stage) {
        case 'move': {
          if (
            moveTimeSec >= ONBOARDING_MOVE_THRESHOLD_SEC ||
            movedDistanceM >= ONBOARDING_MOVE_THRESHOLD_M ||
            actions.lookMoved
          ) {
            advanceFromCurrent(true);
          }
          break;
        }
        case 'light-heavy': {
          if (actions.lightAttackPerformed || actions.heavyAttackPerformed) {
            advanceFromCurrent(true);
          }
          break;
        }
        case 'dodge-block': {
          if (actions.dodgePerformed || actions.blockPerformed) {
            advanceFromCurrent(true);
          }
          break;
        }
        case 'parry-riposte': {
          if (
            actions.parryPerformed ||
            actions.ripostePerformed ||
            actions.shrineRested ||
            actions.healPerformed
          ) {
            const performedParry = Boolean(actions.parryPerformed || actions.ripostePerformed);
            advanceFromCurrent(performedParry);
            if (!performedParry && (actions.shrineRested || actions.healPerformed)) {
              advanceFromCurrent(true);
            }
          }
          break;
        }
        case 'shrine-heal': {
          if (actions.shrineRested || actions.healPerformed) {
            advanceFromCurrent(true);
          }
          break;
        }
      }

      return buildSnapshot();
    },

    dismissCurrent(): OnboardingPromptSnapshot {
      if (stage === 'completed') {
        return buildSnapshot();
      }
      dismissedCount += 1;
      advanceFromCurrent(false);
      return buildSnapshot();
    },

    repromptOnFailure(): boolean {
      if (stage === 'completed' || repromptCount >= MAX_REPROMPTS_PER_ENCOUNTER) {
        return false;
      }
      repromptCount += 1;
      visible = true;
      return true;
    },

    reset(): OnboardingPromptSnapshot {
      stage = 'move';
      visible = true;
      completedStages = new Set<OnboardingPromptStage>();
      dismissedCount = 0;
      repromptCount = 0;
      moveTimeSec = 0;
      movedDistanceM = 0;
      return buildSnapshot();
    },

    restoreSnapshot(snapshot: OnboardingPromptSnapshot): void {
      stage = snapshot.stage;
      visible = snapshot.visible && snapshot.stage !== 'completed';
      completedStages = new Set(snapshot.completedStages);
      dismissedCount = snapshot.dismissedCount;
      repromptCount = snapshot.repromptCount;
      moveTimeSec = snapshot.moveTimeSec;
      movedDistanceM = snapshot.movedDistanceM;
    },

    exportSnapshot(): OnboardingPromptSnapshot {
      return buildSnapshot();
    },
  };
}
