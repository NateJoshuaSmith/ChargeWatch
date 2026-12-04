import type { Request, Response } from "express";
import {
  getUserById,
  updateSettings,
  type UserSettingsUpdate,
} from "../services/auth.service.js";
import { sendTestText } from "../services/reminder.service.js";

const E164_PHONE = /^\+[1-9]\d{7,14}$/;
const HOME_CURRENCY_VALUES = [
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "MXN",
  "AUD",
] as const;
type HomeCurrency = (typeof HOME_CURRENCY_VALUES)[number];
const PATCH_FIELDS = new Set<string>([
  "phoneNumber",
  "reminderDaysBefore",
  "homeCurrency",
]);
const HOME_CURRENCIES = new Set<string>(HOME_CURRENCY_VALUES);

export async function getMe(req: Request, res: Response): Promise<void> {
  if (req.userId === undefined) {
    throw unauthorized("Authentication required.");
  }

  const user = await getUserById(req.userId);
  res.status(200).json({ user });
}

export async function patchMe(req: Request, res: Response): Promise<void> {
  if (req.userId === undefined) {
    throw unauthorized("Authentication required.");
  }

  const settings = readSettingsBody(req.body);
  const user = await updateSettings(req.userId, settings);
  res.status(200).json({ user });
}

export async function postTestText(req: Request, res: Response): Promise<void> {
  if (req.userId === undefined) {
    throw unauthorized("Authentication required.");
  }

  await sendTestText(req.userId);
  res.status(200).json({ sent: true });
}

function readSettingsBody(body: unknown): UserSettingsUpdate {
  if (!isRecord(body)) {
    throw badRequest("Request body must be an object.");
  }

  for (const key of Object.keys(body)) {
    if (!PATCH_FIELDS.has(key)) {
      throw badRequest(`Unknown field: ${key}.`);
    }
  }

  if (Object.keys(body).length === 0) {
    throw badRequest(
      "At least one field is required: phoneNumber, reminderDaysBefore, or homeCurrency.",
    );
  }

  const settings: UserSettingsUpdate = {};

  if ("phoneNumber" in body) {
    if (body.phoneNumber === null) {
      settings.phoneNumber = null;
    } else if (
      typeof body.phoneNumber === "string" &&
      E164_PHONE.test(body.phoneNumber)
    ) {
      settings.phoneNumber = body.phoneNumber;
    } else {
      throw badRequest(
        "Enter a phone number like +15551234567, or leave it blank.",
      );
    }
  }

  if ("reminderDaysBefore" in body) {
    if (
      typeof body.reminderDaysBefore !== "number" ||
      !Number.isInteger(body.reminderDaysBefore) ||
      body.reminderDaysBefore < 1 ||
      body.reminderDaysBefore > 14
    ) {
      throw badRequest(
        "reminderDaysBefore must be a whole number from 1 to 14.",
      );
    }

    settings.reminderDaysBefore = body.reminderDaysBefore;
  }

  if ("homeCurrency" in body) {
    if (
      typeof body.homeCurrency !== "string" ||
      !HOME_CURRENCIES.has(body.homeCurrency)
    ) {
      throw badRequest(
        "homeCurrency must be one of: USD, EUR, GBP, CAD, MXN, AUD.",
      );
    }

    settings.homeCurrency = body.homeCurrency as HomeCurrency;
  }

  return settings;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function badRequest(message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function unauthorized(message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode: 401 });
}
