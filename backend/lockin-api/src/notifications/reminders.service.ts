import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClerkClient } from '@clerk/backend';
import { CommitmentKind, CommitmentStatus, type Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { dateFromKey, dateKey, daysBetween } from '../commitments/commitment-lifecycle.js';
import { MailService } from './mail.service.js';
import { reminderEmail } from './reminder-email.js';
import {
  dayNumber,
  earliestSendTime,
  localClock,
  reminderDue,
  silentStreak,
  type LocalClock,
  type ReminderKind,
} from './reminder-rules.js';

const TICK_MS = 60_000;

const deliveryInclude = {
  checkIns: { select: { date: true, outcome: true } },
  user: { select: { clerkId: true, displayName: true, unsubscribeToken: true, emailReminders: true } },
} satisfies Prisma.CommitmentInclude;
type DeliveryRow = Prisma.CommitmentGetPayload<{ include: typeof deliveryInclude }>;

/**
 * Every minute, finds active commitments whose reminder (or "about to break"
 * nudge) is due in their own time zone and emails the owner. Each send is
 * claimed first by stamping lastRemindedOn with a conditional update, so
 * overlapping ticks or several API instances never double-send; a failed send
 * releases the claim and is retried on the next tick.
 */
@Injectable()
export class RemindersService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RemindersService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    const disabled =
      this.config.get<string>('NODE_ENV') === 'test' ||
      String(this.config.get('REMINDERS_ENABLED') ?? 'true') === 'false';
    if (disabled) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
    this.logger.log(`Email reminders scheduled every ${TICK_MS / 1000}s.`);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      await this.runOnce(now);
    } catch (error) {
      this.logger.error(`Reminder tick failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async runOnce(now: Date) {
    // Cheap first pass: no check-ins, just enough to rule out most rows by clock.
    const summaries = await this.prisma.commitment.findMany({
      where: { status: CommitmentStatus.ACTIVE, user: { emailReminders: true } },
      select: { id: true, timeZone: true, reminderTime: true, lastRemindedOn: true },
    });
    const clocks = new Map<string, LocalClock>();
    const candidateIds = summaries.flatMap((item) => {
      const clock = this.clockFor(now, item.timeZone);
      if (!clock) return [];
      if (item.lastRemindedOn && dateKey(item.lastRemindedOn) === clock.date) return [];
      if (clock.time < earliestSendTime(item.reminderTime)) return [];
      clocks.set(item.id, clock);
      return [item.id];
    });
    if (!candidateIds.length) return;

    const candidates = await this.prisma.commitment.findMany({
      where: { id: { in: candidateIds }, status: CommitmentStatus.ACTIVE },
      include: deliveryInclude,
    });
    const due = candidates.flatMap((item) => {
      const kind = item.user.emailReminders ? reminderDue(item, clocks.get(item.id)!) : null;
      return kind ? [{ item, kind, clock: clocks.get(item.id)! }] : [];
    });
    if (!due.length) return;

    const emails = await this.emailsFor([...new Set(due.map((entry) => entry.item.user.clerkId))]);
    for (const entry of due) {
      const to = emails.get(entry.item.user.clerkId);
      if (!to) {
        this.logger.warn(`No email address on file for commitment ${entry.item.id}; skipped.`);
        continue;
      }
      await this.deliver(entry.item, entry.kind, entry.clock, to);
    }
  }

  private async deliver(
    item: DeliveryRow,
    kind: ReminderKind,
    clock: LocalClock,
    to: string,
  ) {
    const today = dateFromKey(clock.date);
    const claimed = await this.prisma.commitment.updateMany({
      where: {
        id: item.id,
        status: CommitmentStatus.ACTIVE,
        OR: [{ lastRemindedOn: null }, { lastRemindedOn: { not: today } }],
      },
      data: { lastRemindedOn: today },
    });
    if (claimed.count === 0) return;

    const appUrl = this.appUrl();
    const unsubscribeUrl = `${this.apiUrl()}/notifications/unsubscribe?token=${item.user.unsubscribeToken}`;
    const email = reminderEmail({
      kind,
      name: item.user.displayName,
      title: item.title,
      reward: item.reward,
      isQuit: item.kind === CommitmentKind.QUIT,
      dayNumber: dayNumber(item, clock.date),
      durationDays: daysBetween(dateKey(item.startDate), dateKey(item.endDate)) + 1,
      silentDays: silentStreak(item, clock.date),
      commitmentUrl: `${appUrl}/commitments/${item.id}`,
      settingsUrl: `${appUrl}/settings`,
      unsubscribeUrl,
    });

    try {
      await this.mail.send({
        to,
        ...email,
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
        idempotencyKey: `${kind}-${item.id}-${clock.date}`,
      });
      this.logger.log(`Sent ${kind} for commitment ${item.id} (${clock.date}).`);
    } catch (error) {
      // Release the claim so the next tick retries.
      await this.prisma.commitment.updateMany({
        where: { id: item.id, lastRemindedOn: today },
        data: { lastRemindedOn: item.lastRemindedOn },
      });
      this.logger.error(
        `Failed to send ${kind} for commitment ${item.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Primary addresses straight from Clerk, so LockIn never stores a copy. */
  private async emailsFor(clerkIds: string[]) {
    const clerk = createClerkClient({ secretKey: this.config.getOrThrow<string>('CLERK_SECRET_KEY') });
    const emails = new Map<string, string>();
    for (let index = 0; index < clerkIds.length; index += 100) {
      const { data } = await clerk.users.getUserList({ userId: clerkIds.slice(index, index + 100), limit: 100 });
      for (const user of data) {
        const address = user.primaryEmailAddress?.emailAddress;
        if (address) emails.set(user.id, address);
      }
    }
    return emails;
  }

  private clockFor(now: Date, timeZone: string) {
    try {
      return localClock(now, timeZone);
    } catch {
      return null;
    }
  }

  private appUrl() {
    const configured = this.config.get<string>('APP_URL');
    const fallback = this.config.get<string>('FRONTEND_ORIGINS')?.split(',')[0]?.trim();
    return (configured || fallback || 'http://localhost:3000').replace(/\/$/, '');
  }

  private apiUrl() {
    const configured = this.config.get<string>('API_PUBLIC_URL');
    return (configured || `http://localhost:${this.config.get('PORT') ?? 3001}/api/v1`).replace(/\/$/, '');
  }
}
