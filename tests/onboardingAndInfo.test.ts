import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LS_KEYS } from '../src/constants';
import {
  buildFaqCategories,
  buildInfoOverview,
  buildManualSections,
  buildOnboardingSteps,
} from '../src/data/onboarding-and-info';
import {
  loadOnboardingState,
  markOnboardingCompleted,
  markOnboardingSkipped,
  resetOnboardingState,
  shouldAutoShowOnboarding,
} from '../src/storage/onboarding';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('onboarding storage state', () => {
  it('auto-shows onboarding for brand-new users with no messages, packages, or saved state', () => {
    const storage = createMemoryStorage();
    assert.equal(
      shouldAutoShowOnboarding({ hasUserMessages: false, hasPackages: false }, storage),
      true
    );
  });

  it('does not auto-show onboarding for returning users who already have chats, packages, or legacy onboarded flag', () => {
    const withMessages = createMemoryStorage();
    assert.equal(
      shouldAutoShowOnboarding({ hasUserMessages: true, hasPackages: false }, withMessages),
      false
    );

    const withPackages = createMemoryStorage();
    assert.equal(
      shouldAutoShowOnboarding({ hasUserMessages: false, hasPackages: true }, withPackages),
      false
    );

    const withLegacyFlag = createMemoryStorage({ [LS_KEYS.ONBOARDED]: 'true' });
    assert.equal(
      shouldAutoShowOnboarding({ hasUserMessages: false, hasPackages: false }, withLegacyFlag),
      false
    );
  });

  it('persists completion and skip decisions across reloads and resets cleanly from settings', () => {
    const storage = createMemoryStorage();

    markOnboardingCompleted(4, storage);
    assert.equal(
      shouldAutoShowOnboarding({ hasUserMessages: false, hasPackages: false }, storage),
      false
    );
    const completedState = loadOnboardingState(storage);
    assert.equal(completedState?.status, 'completed');
    assert.equal(completedState?.lastStepIndex, 4);

    // Explicit reset from Settings marks state as pending even if user already has chats/packages
    resetOnboardingState(storage);
    assert.equal(
      shouldAutoShowOnboarding({ hasUserMessages: true, hasPackages: true }, storage),
      true
    );
    const resetState = loadOnboardingState(storage);
    assert.equal(resetState?.status, 'pending');
    assert.equal(resetState?.lastStepIndex, 0);

    markOnboardingSkipped(2, storage);
    assert.equal(
      shouldAutoShowOnboarding({ hasUserMessages: false, hasPackages: false }, storage),
      false
    );
    assert.equal(loadOnboardingState(storage)?.status, 'skipped');
    assert.equal(loadOnboardingState(storage)?.lastStepIndex, 2);
  });

  it('handles corrupt JSON gracefully without throwing', () => {
    const storage = createMemoryStorage({
      [LS_KEYS.ONBOARDING_STATE]: '{not-valid-json',
    });
    assert.equal(loadOnboardingState(storage), null);
    assert.equal(
      shouldAutoShowOnboarding({ hasUserMessages: false, hasPackages: false }, storage),
      true
    );
  });
});

describe('onboarding and info data builders', () => {
  it('builds valid multi-step onboarding definitions with unique IDs and clear next actions', () => {
    const steps = buildOnboardingSteps('Hedetången');
    assert.ok(steps.length >= 4);

    const ids = new Set<string>();
    for (const step of steps) {
      assert.ok(step.id.length > 0);
      assert.ok(!ids.has(step.id), `Duplicate step id: ${step.id}`);
      ids.add(step.id);

      assert.ok(step.title.length > 0);
      assert.ok(step.explanation.length > 20);
      assert.ok(step.nextAction.length > 10);
      assert.ok(step.highlights.length >= 2);
    }
    assert.ok(steps[0].title.includes('Hedetången'));
  });

  it('builds overview data covering purpose, problem, target users, workflow, and value', () => {
    const overview = buildInfoOverview('');
    assert.ok(overview.headline.length > 10);
    assert.ok(overview.whatItIs.length > 30);
    assert.ok(overview.problemItSolves.length > 30);
    assert.ok(overview.targetUsers.length >= 3);
    assert.ok(overview.howItWorks.length >= 4);
    assert.ok(overview.whyValuable.length >= 3);
  });

  it('builds comprehensive manual sections with steps, examples, best practices, and tips', () => {
    const sections = buildManualSections('Nordic Cabins');
    assert.ok(sections.length >= 6);

    const ids = new Set<string>();
    for (const sec of sections) {
      assert.ok(!ids.has(sec.id), `Duplicate manual section id: ${sec.id}`);
      ids.add(sec.id);
      assert.ok(sec.title.length > 0);
      assert.ok(sec.summary.length > 15);
      assert.ok(sec.steps.length >= 2);
      assert.ok(sec.examples.length >= 1);
      assert.ok(sec.bestPractices.length >= 1);
      assert.ok(sec.tips.length >= 1);
    }
  });

  it('builds organized FAQ categories with unique item IDs', () => {
    const categories = buildFaqCategories('Hedetången');
    assert.ok(categories.length >= 3);

    const itemIds = new Set<string>();
    for (const cat of categories) {
      assert.ok(cat.title.length > 0);
      assert.ok(cat.items.length >= 2);
      for (const item of cat.items) {
        assert.ok(!itemIds.has(item.id), `Duplicate FAQ item id: ${item.id}`);
        itemIds.add(item.id);
        assert.ok(item.question.endsWith('?'));
        assert.ok(item.answer.length > 30);
      }
    }
  });
});
