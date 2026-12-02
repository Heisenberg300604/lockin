import type { ReminderKind } from './reminder-rules.js';

export type ReminderEmailInput = {
  kind: ReminderKind;
  name: string | null;
  title: string;
  reward: string;
  isQuit: boolean;
  dayNumber: number;
  durationDays: number;
  /** Eligible days in a row with no check-in, ending yesterday. */
  silentDays: number;
  commitmentUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

export function reminderEmail(input: ReminderEmailInput) {
  const greeting = input.name ? `Hi ${input.name.split(' ')[0]},` : 'Hi,';
  const progress = `Day ${input.dayNumber} of ${input.durationDays}`;
  const nudge = input.kind === 'nudge';

  const subject = nudge
    ? `⚠️ "${input.title}" breaks tomorrow unless you check in today`
    : `Time to check in: ${input.title}`;
  const headline = nudge ? 'Your streak is about to break.' : input.isQuit ? 'Did you keep it today?' : 'Did you show up today?';
  const body = nudge
    ? `${input.silentDays > 0 ? `No check-in for ${input.silentDays} day${input.silentDays === 1 ? '' : 's'}. ` : ''}If today ends without a log, "${input.title}" breaks tomorrow. Check in now (and backfill any missed days) to keep it alive.`
    : `${progress} of "${input.title}". One honest check-in keeps your record true.`;
  const cta = nudge ? 'SAVE MY COMMITMENT →' : 'CHECK IN NOW →';

  const text = [
    greeting,
    '',
    headline,
    body,
    '',
    `${cta.replace(' →', '')}: ${input.commitmentUrl}`,
    '',
    `Waiting at the finish line: ${input.reward}`,
    '',
    `Email settings: ${input.settingsUrl}`,
    `Unsubscribe from all LockIn emails: ${input.unsubscribeUrl}`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f2ede6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#231f1c">
  <div style="max-width:520px;margin:0 auto;background:#faf8f4;border:1px solid #cfc8bd;padding:32px">
    <p style="margin:0 0 4px;font-size:11px;letter-spacing:2px;font-weight:700;color:${nudge ? '#b42318' : '#6b645c'}">${nudge ? 'ABOUT TO BREAK' : 'DAILY CHECK-IN'} · ${escapeHtml(progress.toUpperCase())}</p>
    <h1 style="margin:0 0 16px;font-size:26px;line-height:1.15">${escapeHtml(headline)}</h1>
    <p style="margin:0 0 8px;font-size:15px;line-height:1.5">${escapeHtml(greeting)}</p>
    <p style="margin:0 0 24px;font-size:15px;line-height:1.5">${escapeHtml(body)}</p>
    <a href="${escapeHtml(input.commitmentUrl)}" style="display:inline-block;background:#231f1c;color:#faf8f4;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:1px;padding:14px 22px">${escapeHtml(cta)}</a>
    <p style="margin:28px 0 0;padding-top:16px;border-top:1px solid #e3ddd4;font-size:13px;color:#6b645c">🎁 Waiting at the finish line: <b style="color:#231f1c">${escapeHtml(input.reward)}</b></p>
  </div>
  <p style="max-width:520px;margin:16px auto 0;font-size:12px;color:#8a8279;text-align:center">
    <a href="${escapeHtml(input.settingsUrl)}" style="color:#8a8279">Email settings</a> ·
    <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#8a8279">Unsubscribe from all LockIn emails</a>
  </p>
</body></html>`;

  return { subject, html, text };
}
