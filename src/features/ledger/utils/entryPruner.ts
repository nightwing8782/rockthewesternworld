import { Entry } from '@/types/database';

function hasText(val?: string | null): boolean {
  return typeof val === 'string' && val.trim().length > 0;
}

function hasHtmlContent(html?: string | null): boolean {
  if (!html) return false;
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  return text.length > 0;
}

function hasNonEmptyStrings(arr?: unknown): boolean {
  return Array.isArray(arr) && arr.some((item) => typeof item === 'string' && item.trim().length > 0);
}

/**
 * Returns true if a Passion Ledger entry contains no user-entered content
 * (no journal text, no habits, no triad reflections, no tasks, no goals, no values).
 * Used to safely prune blank placeholder entries created while browsing empty months/weeks/days.
 */
export function isLedgerEntryEmpty(entry: Entry): boolean {
  if (hasHtmlContent(entry.body_html)) return false;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const meta: any = entry.metadata || {};
  const horizon = meta.horizon;

  if (horizon === 'compass') {
    if (meta.isLocked) return false;
    const gc = meta.annualGamechanger || {};
    if (hasText(gc.goal) || hasText(gc.vision) || hasText(gc.whyMatters)) return false;
    if (
      Array.isArray(meta.coreValues) &&
      meta.coreValues.some(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (v: any) =>
          hasText(v?.value) ||
          hasText(v?.whyImportant) ||
          hasText(v?.howEmbodiedNow) ||
          hasText(v?.actionableSteps)
      )
    ) {
      return false;
    }
    const rm = meta.roadmap || {};
    if (
      hasNonEmptyStrings(rm.lifetime) ||
      hasNonEmptyStrings(rm.threeYears) ||
      hasNonEmptyStrings(rm.oneYear) ||
      hasNonEmptyStrings(rm.threeMonths)
    ) {
      return false;
    }
    return true;
  }

  if (horizon === 'monthly') {
    if (hasText(meta.monthFocus)) return false;
    const gc = meta.gamechanger || {};
    if (hasText(gc.title) || hasText(gc.targetDate) || hasText(gc.whyWin) || hasText(gc.challenges)) {
      return false;
    }
    if (
      Array.isArray(gc.subtasks) &&
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      gc.subtasks.some((st: any) => hasText(st?.title) || st?.done)
    ) {
      return false;
    }
    const quads = meta.quads || {};
    if (
      hasNonEmptyStrings(quads.peopleToSee) ||
      hasNonEmptyStrings(quads.placesToGo) ||
      hasNonEmptyStrings(quads.thingsToLearn)
    ) {
      return false;
    }
    const projects = meta.projects || {};
    if (
      (Array.isArray(projects.personal) &&
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        projects.personal.some((p: any) => hasText(p?.title) || p?.done)) ||
      (Array.isArray(projects.work) &&
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        projects.work.some((p: any) => hasText(p?.title) || p?.done))
    ) {
      return false;
    }
    const ref = meta.reflection || {};
    if (
      hasText(ref.accomplishments) ||
      hasText(ref.lessons) ||
      hasText(ref.memorableMoments) ||
      hasText(ref.focusesNextMonth)
    ) {
      return false;
    }
    return true;
  }

  if (horizon === 'weekly') {
    if (hasText(meta.weekFocus) || hasText(meta.infiniteSpace)) return false;
    if (hasNonEmptyStrings(meta.goodThings)) return false;
    const tasks = meta.tasks || {};
    if (
      (Array.isArray(tasks.personal) &&
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        tasks.personal.some((t: any) => hasText(t?.title) || t?.done)) ||
      (Array.isArray(tasks.work) &&
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        tasks.work.some((t: any) => hasText(t?.title) || t?.done))
    ) {
      return false;
    }
    return true;
  }

  // Daily ledger (default)
  const legacyLedger = meta.ledger || {};
  if (
    hasText(meta.todayFocus) ||
    hasText(meta.gamechangerStep) ||
    hasText(meta.todayLearned) ||
    hasText(meta.dayInOneWord)
  ) {
    return false;
  }
  if (typeof meta.mood === 'number' && meta.mood > 0) return false;
  if (meta.energy || legacyLedger.energy) return false;

  const habits = meta.habits || legacyLedger.habits || {};
  if (Object.values(habits).some(Boolean)) return false;

  const triad = meta.triad || legacyLedger.triad || {};
  if (hasText(triad.bright_spot) || hasText(triad.calibration) || hasText(triad.working_thought)) {
    return false;
  }

  return true;
}
