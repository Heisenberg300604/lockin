import { CheckInOutcome, CommitmentStatus } from '../generated/prisma/client.js';
import {
  addDays,
  DAILY_BACKFILL_DAYS,
  dateFromKey,
  dateKey,
  daysBetween,
  eligibleDays,
  evaluateLifecycle,
  rulePeriods,
  type LifecycleCommitment,
} from '../commitments/commitment-lifecycle.js';

/** When an at-risk commitment has no reminder time, its nudge goes out at this local time. */
export const NUDGE_DEFAULT_TIME = '18:00';
export const REMINDER_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export type ReminderKind = 'reminder' | 'nudge';

export type ReminderCandidate = LifecycleCommitment & {
  reminderTime: string | null;
  lastRemindedOn: Date | null;
};

export type LocalClock = { date: string; time: string };

/** The calendar date and "HH:MM" wall-clock time in a time zone. */
export function localClock(now: Date, timeZone: string): LocalClock {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '00';
  return { date: `${part('year')}-${part('month')}-${part('day')}`, time: `${part('hour')}:${part('minute')}` };
}

/** The earliest local time an email could be due today; cheap pre-filter before loading check-ins. */
export const earliestSendTime = (reminderTime: string | null) =>
  reminderTime && reminderTime < NUDGE_DEFAULT_TIME ? reminderTime : NUDGE_DEFAULT_TIME;

/**
 * True when the commitment breaks tomorrow if nothing more is logged, yet
 * logging today (and backfilling any open days) would still save it. Built on
 * evaluateLifecycle, so it covers every break rule: inactivity, daily
 * backfill deadlines, and weekly/monthly targets closing today.
 */
export function atRisk(item: LifecycleCommitment, today: string) {
  const tomorrow = addDays(today, 1);
  if (!evaluateLifecycle(item, tomorrow)) return false;

  const answered = new Set(item.checkIns.map((entry) => dateKey(entry.date)));
  const start = dateKey(item.startDate);
  const end = dateKey(item.endDate);
  const from = addDays(today, -DAILY_BACKFILL_DAYS) > start ? addDays(today, -DAILY_BACKFILL_DAYS) : start;
  const to = today < end ? today : end;
  if (from > to) return false;
  const savable = eligibleDays({ start: from, end: to }, item.scheduledDays)
    .filter((day) => !answered.has(day))
    .map((day) => ({ date: dateFromKey(day), outcome: CheckInOutcome.KEPT }));
  if (!savable.length) return false;
  return !evaluateLifecycle({ ...item, checkIns: [...item.checkIns, ...savable] }, tomorrow);
}

/** Whether today still calls for a check-in: an eligible, unlogged day in an unsecured period. */
function needsCheckInToday(item: LifecycleCommitment, today: string) {
  if (today < dateKey(item.startDate) || today > dateKey(item.endDate)) return false;
  if (!eligibleDays({ start: today, end: today }, item.scheduledDays).length) return false;
  if (item.checkIns.some((entry) => dateKey(entry.date) === today)) return false;
  const period = rulePeriods(item).find((entry) => entry.start <= today && today <= entry.end);
  if (!period) return false;
  const kept = new Set(
    item.checkIns.filter((entry) => entry.outcome === CheckInOutcome.KEPT).map((entry) => dateKey(entry.date)),
  );
  return eligibleDays(period, item.scheduledDays).filter((day) => kept.has(day)).length < item.targetCount;
}

/**
 * Decides which email, if any, is due for a commitment right now. At most one
 * email per commitment per local day: on an at-risk day the nudge replaces the
 * plain reminder. Nudges go out even when daily reminders are off.
 */
export function reminderDue(item: ReminderCandidate, clock: LocalClock): ReminderKind | null {
  if (item.status !== CommitmentStatus.ACTIVE) return null;
  if (item.lastRemindedOn && dateKey(item.lastRemindedOn) === clock.date) return null;
  // Already broken or completed by the rules; the next read reconciles it.
  if (evaluateLifecycle(item, clock.date)) return null;

  const risky = atRisk(item, clock.date);
  const sendAt = item.reminderTime ?? (risky ? NUDGE_DEFAULT_TIME : null);
  if (!sendAt || clock.time < sendAt) return null;
  if (risky) return 'nudge';
  return item.reminderTime && needsCheckInToday(item, clock.date) ? 'reminder' : null;
}

/** Eligible days in a row, ending yesterday, with no check-in at all. */
export function silentStreak(item: LifecycleCommitment, today: string) {
  const answered = new Set(item.checkIns.map((entry) => dateKey(entry.date)));
  const watched = item.inactivityStart ? dateKey(item.inactivityStart) : dateKey(item.startDate);
  const from = watched > dateKey(item.startDate) ? watched : dateKey(item.startDate);
  let count = 0;
  for (let day = addDays(today, -1); day >= from; day = addDays(day, -1)) {
    if (!eligibleDays({ start: day, end: day }, item.scheduledDays).length) continue;
    if (answered.has(day)) break;
    count += 1;
  }
  return count;
}

export const dayNumber = (item: Pick<LifecycleCommitment, 'startDate'>, today: string) =>
  daysBetween(dateKey(item.startDate), today) + 1;
