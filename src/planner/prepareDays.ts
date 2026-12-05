// Prepare Sundays & Solemnities (a Holy Mass plan for each day given, with the day's readings saved into it: the CBCP's where they can be
// had, else drafted from the offline Bible, as opening a new plan does), and the duplicate plans Clean Up Plans offers to remove.
import { withAllReadings } from '../../shared/daily-readings.js';
import { bibleOf } from '../../shared/mass-language.js';
import { findDuplicatePlans } from '../../shared/planner-prep.js';
import { bridge } from '../live/bridge';
import { useLive } from '../live/store';
import { fillDayFromBible, notifyLectionaryChanged, ordoDay } from '../services/lectionaryService';
import { createMassPlan, templateFor } from './MassPlanner';
import type { PlanItem, PlanSummary } from './types';

export interface PrepareResult {
  created: number;
  /** Days made whose CBCP readings could not be had. */
  noCbcp: string[];
  /** Days that could not be made, or whose readings could not be saved. */
  failed: string[];
}

/**
 * Saves `date`'s readings into a plan. `cbcp`: whether the CBCP's text could be had; `placed`: how many readings went in. A vigil plan
 * passes the next day as `date`.
 */
export async function fillPlanReadings(planId: number, date: string): Promise<{ cbcp: boolean; placed: number }> {
  const fetched = await bridge.lectionary.ensureCbcp(date, 1).catch(() => []);
  const plan = await bridge.plans.get(planId);
  await fillDayFromBible(date, bibleOf(plan.language)).catch(() => undefined);
  const out = withAllReadings(plan.items, date, await bridge.lectionary.getDay(date));
  await bridge.plans.save(planId, out.items);
  return { cbcp: fetched.some((r) => r.ok), placed: out.placed.length };
}

let running: Promise<PrepareResult> | null = null;

/** One run at a time: a second press while one is going joins it, so no day is planned twice. */
export function prepareDays(isos: readonly string[], lang: 'en' | 'tl' | 'ceb', onProgress: (done: number, total: number) => void): Promise<PrepareResult> {
  running ??= run(isos, lang, onProgress).finally(() => {
    running = null;
  });
  return running;
}

async function run(isos: readonly string[], lang: 'en' | 'tl' | 'ceb', onProgress: (done: number, total: number) => void): Promise<PrepareResult> {
  const result: PrepareResult = { created: 0, noCbcp: [], failed: [] };
  // Read again: a sync may have brought a plan in since the calendar was drawn.
  const planned = new Set((await bridge.plans.list()).map((p) => p.liturgicalDate));
  const wanted = isos.filter((iso) => !planned.has(iso));
  for (const [i, iso] of wanted.entries()) {
    onProgress(i, wanted.length);
    try {
      const created = await createMassPlan({ name: ordoDay(iso).name.slice(0, 120), liturgicalDate: iso, template: templateFor(iso) }, lang);
      result.created += 1;
      const { cbcp } = await fillPlanReadings(created.id, iso);
      if (!cbcp) result.noCbcp.push(iso);
    } catch (err) {
      console.error(`Could not prepare ${iso}:`, err);
      result.failed.push(iso);
    }
  }
  if (result.created > 0) notifyLectionaryChanged();
  return result;
}

/** The plans repeating another on their date (see findDuplicatePlans). Only dates with several plans are read in full. */
export async function scanDuplicatePlans(): Promise<{ plan: PlanSummary; keep: PlanSummary }[]> {
  const list = await bridge.plans.list();
  const perDate = new Map<string, number>();
  for (const p of list) perDate.set(p.liturgicalDate, (perDate.get(p.liturgicalDate) ?? 0) + 1);
  const full: (PlanSummary & { items: PlanItem[] })[] = [];
  for (const p of list) {
    if ((perDate.get(p.liturgicalDate) ?? 0) > 1) full.push({ ...p, items: (await bridge.plans.get(p.id)).items });
  }
  const loaded = useLive.getState().state.queuePlanId;
  return findDuplicatePlans(full, loaded != null ? [loaded] : []);
}

/** Deletes the duplicates among `ids`, scanning again first so a plan edited since is left alone. Resolves the ids deleted. */
export async function removeDuplicatePlans(ids: readonly number[]): Promise<number[]> {
  const asked = new Set(ids);
  const removed: number[] = [];
  for (const { plan } of await scanDuplicatePlans()) {
    if (!asked.has(plan.id)) continue;
    await bridge.plans.deletePlan(plan.id);
    removed.push(plan.id);
  }
  return removed;
}
