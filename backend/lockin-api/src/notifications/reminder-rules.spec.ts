import {
  CheckInOutcome,
  CommitmentKind,
  CommitmentStatus,
  RuleFrequency,
} from '../generated/prisma/client.js';
import { atRisk, localClock, reminderDue, silentStreak, type ReminderCandidate } from './reminder-rules.js';
import { reminderEmail } from './reminder-email.js';

const date = (value: string) => new Date(`${value}T00:00:00.000Z`);
const kept = (value: string) => ({ date: date(value), outcome: CheckInOutcome.KEPT });
const skipped = (value: string) => ({ date: date(value), outcome: CheckInOutcome.SKIPPED });
const at = (day: string, time: string) => ({ date: day, time });

function commitment(overrides: Partial<ReminderCandidate> = {}): ReminderCandidate {
  return {
    kind: CommitmentKind.BUILD,
    status: CommitmentStatus.ACTIVE,
    startDate: date('2026-11-30'),
    endDate: date('2026-12-31'),
    ruleFrequency: RuleFrequency.DAILY,
    targetCount: 1,
    windowDays: null,
    scheduledDays: [],
    inactivityStart: date('2026-11-30'),
    checkIns: [],
    reminderTime: '20:00',
    lastRemindedOn: null,
    ...overrides,
  };
}

describe('localClock', () => {
  it('reads the wall clock in the commitment time zone', () => {
    const now = new Date('2026-12-02T14:45:00.000Z');
    expect(localClock(now, 'Asia/Kolkata')).toEqual({ date: '2026-12-02', time: '20:15' });
    expect(localClock(now, 'America/Los_Angeles')).toEqual({ date: '2026-12-02', time: '06:45' });
    expect(localClock(new Date('2026-12-02T20:30:00.000Z'), 'Asia/Kolkata')).toEqual({ date: '2026-12-03', time: '02:00' });
  });

  it('uses 00 for midnight, not 24', () => {
    expect(localClock(new Date('2026-12-02T00:05:00.000Z'), 'UTC').time).toBe('00:05');
  });
});

describe('daily reminders', () => {
  const healthy = commitment({ checkIns: [kept('2026-11-30'), kept('2026-12-01')] });

  it('sends at the chosen time when today is not logged', () => {
    expect(reminderDue(healthy, at('2026-12-02', '19:59'))).toBeNull();
    expect(reminderDue(healthy, at('2026-12-02', '20:00'))).toBe('reminder');
    expect(reminderDue(healthy, at('2026-12-02', '23:10'))).toBe('reminder');
  });

  it('skips a day already logged, one already reminded, and reminders that are off', () => {
    expect(reminderDue({ ...healthy, checkIns: [...healthy.checkIns, kept('2026-12-02')] }, at('2026-12-02', '21:00'))).toBeNull();
    expect(reminderDue({ ...healthy, lastRemindedOn: date('2026-12-02') }, at('2026-12-02', '21:00'))).toBeNull();
    expect(reminderDue({ ...healthy, reminderTime: null }, at('2026-12-02', '21:00'))).toBeNull();
  });

  it('never emails inactive commitments or days outside the timeline', () => {
    expect(reminderDue({ ...healthy, status: CommitmentStatus.PAUSED }, at('2026-12-02', '21:00'))).toBeNull();
    expect(reminderDue({ ...healthy, status: CommitmentStatus.BROKEN }, at('2026-12-02', '21:00'))).toBeNull();
    expect(reminderDue(commitment({ startDate: date('2026-12-05'), inactivityStart: date('2026-12-05') }), at('2026-12-02', '21:00'))).toBeNull();
  });

  it('skips unscheduled weekdays on a fixed schedule', () => {
    // 2026-12-02 is a Wednesday (3); schedule is Mon/Fri.
    const fixed = commitment({ ruleFrequency: RuleFrequency.WEEKLY, targetCount: 2, scheduledDays: [1, 5], startDate: date('2026-11-30'), inactivityStart: date('2026-11-30'), checkIns: [kept('2026-11-30')] });
    expect(reminderDue(fixed, at('2026-12-02', '21:00'))).toBeNull();
    expect(reminderDue(fixed, at('2026-12-04', '21:00'))).toBe('reminder');
  });

  it('stays quiet once a flexible weekly target is secured', () => {
    const weekly = commitment({ ruleFrequency: RuleFrequency.WEEKLY, targetCount: 2, startDate: date('2026-11-30'), inactivityStart: date('2026-11-30'), checkIns: [kept('2026-11-30'), kept('2026-12-01')] });
    expect(reminderDue(weekly, at('2026-12-02', '21:00'))).toBeNull();
    expect(reminderDue({ ...weekly, checkIns: [kept('2026-11-30'), skipped('2026-12-01')] }, at('2026-12-02', '21:00'))).toBe('reminder');
  });
});

describe('about-to-break nudges', () => {
  it('nudges after two silent days (the third would break it)', () => {
    const silent = commitment({ startDate: date('2026-11-29'), checkIns: [kept('2026-11-29')] });
    expect(silentStreak(silent, '2026-12-02')).toBe(2);
    expect(atRisk(silent, '2026-12-02')).toBe(true);
    expect(reminderDue(silent, at('2026-12-02', '20:00'))).toBe('nudge');
  });

  it('nudges at 18:00 even when daily reminders are off', () => {
    const silent = commitment({ startDate: date('2026-11-29'), reminderTime: null, checkIns: [kept('2026-11-29')] });
    expect(reminderDue(silent, at('2026-12-02', '17:59'))).toBeNull();
    expect(reminderDue(silent, at('2026-12-02', '18:00'))).toBe('nudge');
  });

  it('does not nudge after just one silent day', () => {
    const quiet = commitment({ ruleFrequency: RuleFrequency.WEEKLY, targetCount: 1, startDate: date('2026-11-30'), inactivityStart: date('2026-11-30'), checkIns: [kept('2026-11-30')], reminderTime: null });
    expect(silentStreak(quiet, '2026-12-02')).toBe(1);
    expect(atRisk(quiet, '2026-12-02')).toBe(false);
    expect(reminderDue(quiet, at('2026-12-02', '21:00'))).toBeNull();
  });

  it('warns on the last backfill day for a missed daily check-in', () => {
    // 11-29 was missed but 11-30 and 12-01 were logged: 11-29 can only be backfilled until 12-01.
    const gap = commitment({ startDate: date('2026-11-28'), checkIns: [kept('2026-11-28'), kept('2026-11-30'), kept('2026-12-01')] });
    expect(atRisk(gap, '2026-12-01')).toBe(true);
    expect(reminderDue({ ...gap, checkIns: [kept('2026-11-28'), kept('2026-11-30')] }, at('2026-12-01', '20:30'))).toBe('nudge');
  });

  it('nudges on the last day of a weekly target that one more check-in still saves', () => {
    // Week of 11-30 (Mon) to 12-06 (Sun), target 3, two done; Sunday is the last chance.
    const weekly = commitment({ ruleFrequency: RuleFrequency.WEEKLY, targetCount: 3, startDate: date('2026-11-30'), inactivityStart: date('2026-12-05'), checkIns: [kept('2026-12-01'), kept('2026-12-03')] });
    expect(atRisk(weekly, '2026-12-06')).toBe(true);
    expect(reminderDue(weekly, at('2026-12-06', '20:00'))).toBe('nudge');
  });

  it('counts backfillable days when deciding a period can still be saved', () => {
    // Needs 2 more on Sunday; 12-04 can still be backfilled, so it is savable.
    const savable = commitment({ ruleFrequency: RuleFrequency.WEEKLY, targetCount: 3, startDate: date('2026-11-30'), inactivityStart: date('2026-12-05'), checkIns: [kept('2026-12-01'), skipped('2026-12-05')] });
    expect(atRisk(savable, '2026-12-06')).toBe(true);
  });

  it('stays silent when the period is already lost', () => {
    const lost = commitment({ ruleFrequency: RuleFrequency.WEEKLY, targetCount: 3, startDate: date('2026-11-30'), inactivityStart: date('2026-12-05'), checkIns: [kept('2026-12-01'), skipped('2026-12-04'), skipped('2026-12-05')] });
    expect(atRisk(lost, '2026-12-06')).toBe(false);
    expect(reminderDue({ ...lost, reminderTime: null }, at('2026-12-06', '21:00'))).toBeNull();
  });

  it('nudges a quit commitment by inactivity alone', () => {
    const quit = commitment({ kind: CommitmentKind.QUIT, startDate: date('2026-11-29'), checkIns: [kept('2026-11-29')] });
    expect(reminderDue(quit, at('2026-12-02', '20:00'))).toBe('nudge');
  });
});

describe('reminderEmail', () => {
  const base = {
    name: 'Sam Rivera',
    title: 'Run <5k>',
    reward: 'New shoes & socks',
    isQuit: false,
    dayNumber: 17,
    durationDays: 46,
    silentDays: 2,
    commitmentUrl: 'https://app.example/commitments/abc',
    settingsUrl: 'https://app.example/settings',
    unsubscribeUrl: 'https://api.example/api/v1/notifications/unsubscribe?token=t',
  };

  it('escapes user content in HTML and names the risk in a nudge', () => {
    const email = reminderEmail({ ...base, kind: 'nudge' });
    expect(email.subject).toContain('breaks tomorrow');
    expect(email.html).toContain('Run &lt;5k&gt;');
    expect(email.html).toContain('New shoes &amp; socks');
    expect(email.html).not.toContain('<5k>');
    expect(email.text).toContain('No check-in for 2 days.');
    expect(email.text).toContain(base.unsubscribeUrl);
  });

  it('shows progress in a plain reminder', () => {
    const email = reminderEmail({ ...base, kind: 'reminder', silentDays: 0 });
    expect(email.subject).toBe('Time to check in: Run <5k>');
    expect(email.text).toContain('Day 17 of 46');
    expect(email.text.startsWith('Hi Sam,')).toBe(true);
  });
});
