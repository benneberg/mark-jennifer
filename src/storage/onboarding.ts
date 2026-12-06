import { LS_KEYS } from '../constants';
import type { OnboardingState } from '../types';
import { nowIso } from '../utils/dates';

export const ONBOARDING_VERSION = 1;

export interface OnboardingVisibilityContext {
  hasUserMessages: boolean;
  hasPackages: boolean;
}

export function getDefaultStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isValidStatus(value: unknown): value is OnboardingState['status'] {
  return value === 'pending' || value === 'completed' || value === 'skipped';
}

export function loadOnboardingState(storage: Storage | null = getDefaultStorage()): OnboardingState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LS_KEYS.ONBOARDING_STATE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OnboardingState> | null;
    if (!parsed || typeof parsed !== 'object' || !isValidStatus(parsed.status)) {
      return null;
    }
    return {
      version: typeof parsed.version === 'number' ? parsed.version : ONBOARDING_VERSION,
      status: parsed.status,
      lastStepIndex:
        typeof parsed.lastStepIndex === 'number' && Number.isFinite(parsed.lastStepIndex)
          ? Math.max(0, Math.floor(parsed.lastStepIndex))
          : 0,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : nowIso(),
    };
  } catch {
    return null;
  }
}

export function saveOnboardingState(
  state: OnboardingState,
  storage: Storage | null = getDefaultStorage()
): OnboardingState {
  if (storage) {
    try {
      storage.setItem(LS_KEYS.ONBOARDING_STATE, JSON.stringify(state));
    } catch {
      // Ignore storage quota / restricted iframe failures
    }
  }
  return state;
}

export function markOnboardingCompleted(
  lastStepIndex: number,
  storage: Storage | null = getDefaultStorage()
): OnboardingState {
  return saveOnboardingState(
    {
      version: ONBOARDING_VERSION,
      status: 'completed',
      lastStepIndex: Math.max(0, Math.floor(lastStepIndex)),
      updatedAt: nowIso(),
    },
    storage
  );
}

export function markOnboardingSkipped(
  lastStepIndex: number,
  storage: Storage | null = getDefaultStorage()
): OnboardingState {
  return saveOnboardingState(
    {
      version: ONBOARDING_VERSION,
      status: 'skipped',
      lastStepIndex: Math.max(0, Math.floor(lastStepIndex)),
      updatedAt: nowIso(),
    },
    storage
  );
}

export function resetOnboardingState(storage: Storage | null = getDefaultStorage()): OnboardingState {
  return saveOnboardingState(
    {
      version: ONBOARDING_VERSION,
      status: 'pending',
      lastStepIndex: 0,
      updatedAt: nowIso(),
    },
    storage
  );
}

export function shouldAutoShowOnboarding(
  context: OnboardingVisibilityContext,
  storage: Storage | null = getDefaultStorage()
): boolean {
  const state = loadOnboardingState(storage);
  if (state) {
    return state.status === 'pending';
  }

  // Respect existing returning users who already created content or validated setup before this tour existed.
  try {
    if (storage?.getItem(LS_KEYS.ONBOARDED) === 'true') {
      return false;
    }
  } catch {
    // Ignore storage read error
  }

  if (context.hasUserMessages || context.hasPackages) {
    return false;
  }

  return true;
}
