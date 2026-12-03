import type { Request, Response } from "express";
import { sendDueReminders } from "../services/reminder.service.js";

export async function sendReminders(
  _req: Request,
  res: Response,
): Promise<void> {
  const counts = await sendDueReminders();
  res.status(200).json(counts);
}
