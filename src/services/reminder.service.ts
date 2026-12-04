import { prisma } from "../db/prisma.js";
import {
  ReminderStatus,
  SubscriptionStatus,
} from "../generated/prisma/enums.js";
import { SubscriptionNotFoundError } from "./subscription.service.js";
import { ReminderSendError, sendSms } from "./twilio.service.js";

const CHANNEL_SMS = "sms";
const SEND_FAILED_ERROR = "send_failed";

const DUE_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.TRIAL,
];

export class PhoneNumberRequiredError extends Error {
  readonly statusCode = 400;

  constructor() {
    super("Add a phone number in Settings first.");
    this.name = "PhoneNumberRequiredError";
  }
}

export async function sendRenewalReminder(
  userId: string,
  subscriptionId: string,
) {
  const subscription = await prisma.subscription.findFirst({
    where: { id: subscriptionId, userId },
    select: {
      id: true,
      name: true,
      amountCents: true,
      currency: true,
      nextRenewalDate: true,
    },
  });

  if (subscription === null) {
    throw new SubscriptionNotFoundError();
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { phoneNumber: true },
  });

  if (user === null || user.phoneNumber === null) {
    throw new PhoneNumberRequiredError();
  }

  return deliverReminder(
    subscription.id,
    subscription.nextRenewalDate,
    user.phoneNumber,
    reminderMessage(subscription),
  );
}

export async function sendTestText(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { phoneNumber: true },
  });

  if (user === null || user.phoneNumber === null) {
    throw new PhoneNumberRequiredError();
  }

  await sendSms(
    user.phoneNumber,
    "ChargeWatch test: text reminders are working.",
  );
}

export async function sendDueReminders(): Promise<{
  due: number;
  sent: number;
  failed: number;
}> {
  const due = await findDueSubscriptions(new Date());
  let sent = 0;
  let failed = 0;

  for (const subscription of due) {
    const phoneNumber = subscription.user.phoneNumber;
    if (phoneNumber === null) {
      throw new Error("Due reminder is missing a phone number.");
    }

    try {
      await deliverReminder(
        subscription.id,
        subscription.nextRenewalDate,
        phoneNumber,
        reminderMessage(subscription),
      );
      sent += 1;
    } catch (error: unknown) {
      if (error instanceof ReminderSendError) {
        failed += 1;
        continue;
      }
      throw error;
    }
  }

  return { due: due.length, sent, failed };
}

async function deliverReminder(
  subscriptionId: string,
  renewalDate: Date,
  phoneNumber: string,
  body: string,
) {
  let message: { sid: string; status: string };

  try {
    message = await sendSms(phoneNumber, body);
  } catch (error: unknown) {
    if (error instanceof ReminderSendError) {
      await upsertReminder(subscriptionId, renewalDate, {
        status: ReminderStatus.FAILED,
        channel: CHANNEL_SMS,
        sentAt: null,
        error: SEND_FAILED_ERROR,
      });
    }
    throw error;
  }

  const reminder = await upsertReminder(subscriptionId, renewalDate, {
    status: ReminderStatus.SENT,
    channel: CHANNEL_SMS,
    sentAt: new Date(),
    error: null,
  });

  return {
    reminder: {
      id: reminder.id,
      subscriptionId: reminder.subscriptionId,
      renewalDate: formatRenewalDate(reminder.renewalDate),
      status: reminder.status,
      channel: reminder.channel,
      sentAt: reminder.sentAt,
    },
    message,
  };
}

function reminderMessage(subscription: {
  name: string;
  amountCents: number;
  currency: string;
  nextRenewalDate: Date;
}): string {
  const renewalDate = formatRenewalDate(subscription.nextRenewalDate);
  const amount = (subscription.amountCents / 100).toFixed(2);
  return `ChargeWatch reminder: ${subscription.name} renews on ${renewalDate} for ${amount} ${subscription.currency}.`;
}

async function findDueSubscriptions(now: Date) {
  const today = utcDate(now);
  const rows = await prisma.subscription.findMany({
    where: {
      status: { in: DUE_STATUSES },
      user: { phoneNumber: { not: null } },
      nextRenewalDate: { gte: today },
    },
    select: {
      id: true,
      name: true,
      amountCents: true,
      currency: true,
      nextRenewalDate: true,
      user: {
        select: { phoneNumber: true, reminderDaysBefore: true },
      },
      reminders: {
        where: { status: ReminderStatus.SENT },
        select: { renewalDate: true },
      },
    },
    orderBy: { nextRenewalDate: "asc" },
  });

  return rows.filter((row) => isDue(row, today));
}

function isDue(
  row: {
    nextRenewalDate: Date;
    user: { reminderDaysBefore: number };
    reminders: { renewalDate: Date }[];
  },
  today: Date,
): boolean {
  const renewalDate = formatRenewalDate(row.nextRenewalDate);
  const start = formatRenewalDate(today);
  const end = formatRenewalDate(addUtcDays(today, row.user.reminderDaysBefore));

  if (renewalDate < start || renewalDate > end) {
    return false;
  }

  return !row.reminders.some(
    (reminder) => formatRenewalDate(reminder.renewalDate) === renewalDate,
  );
}

function utcDate(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

function addUtcDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

async function upsertReminder(
  subscriptionId: string,
  renewalDate: Date,
  data: {
    status: ReminderStatus;
    channel: string;
    sentAt: Date | null;
    error: string | null;
  },
) {
  return prisma.reminder.upsert({
    where: {
      subscriptionId_renewalDate: {
        subscriptionId,
        renewalDate,
      },
    },
    create: {
      subscriptionId,
      renewalDate,
      status: data.status,
      channel: data.channel,
      sentAt: data.sentAt,
      error: data.error,
    },
    update: {
      status: data.status,
      channel: data.channel,
      sentAt: data.sentAt,
      error: data.error,
    },
    select: {
      id: true,
      subscriptionId: true,
      renewalDate: true,
      status: true,
      channel: true,
      sentAt: true,
    },
  });
}

function formatRenewalDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
