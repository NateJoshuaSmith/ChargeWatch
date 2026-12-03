import type { Request, Response } from "express";
import { sendDueReminders } from "../services/reminder.service.js";
import { advancePastRenewals } from "../services/subscription.service.js";

export async function sendReminders(
  _req: Request,
  res: Response,
): Promise<void> {
  const advanced = await advancePastRenewals(new Date());
  const counts = await sendDueReminders();
  res.status(200).json({ advanced, ...counts });
}
