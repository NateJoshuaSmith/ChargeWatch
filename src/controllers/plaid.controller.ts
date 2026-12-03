import type { Request, Response } from "express";
import {
  createLinkToken,
  findSubscriptions,
  getLinkedBank,
  linkBank,
} from "../services/plaid.service.js";

const MAX_PUBLIC_TOKEN_LENGTH = 200;
const EXCHANGE_FIELDS = new Set<string>(["publicToken"]);

export async function postLinkToken(
  req: Request,
  res: Response,
): Promise<void> {
  if (req.userId === undefined) {
    throw unauthorized("Authentication required.");
  }

  const linkToken = await createLinkToken(req.userId);
  res.status(200).json({ linkToken });
}

export async function getBank(req: Request, res: Response): Promise<void> {
  if (req.userId === undefined) {
    throw unauthorized("Authentication required.");
  }

  const bank = await getLinkedBank(req.userId);
  res.status(200).json({ bank });
}

export async function postExchange(req: Request, res: Response): Promise<void> {
  if (req.userId === undefined) {
    throw unauthorized("Authentication required.");
  }

  const publicToken = readPublicTokenBody(req.body);
  const bank = await linkBank(req.userId, publicToken);
  res.status(201).json({ bank });
}

export async function postSync(req: Request, res: Response): Promise<void> {
  if (req.userId === undefined) {
    throw unauthorized("Authentication required.");
  }

  const result = await findSubscriptions(req.userId);
  res.status(200).json(result);
}

function readPublicTokenBody(body: unknown): string {
  if (!isRecord(body)) {
    throw badRequest("Request body must be an object.");
  }

  for (const key of Object.keys(body)) {
    if (!EXCHANGE_FIELDS.has(key)) {
      throw badRequest(`Unknown field: ${key}.`);
    }
  }

  if (
    typeof body.publicToken !== "string" ||
    body.publicToken.length === 0 ||
    body.publicToken.length > MAX_PUBLIC_TOKEN_LENGTH
  ) {
    throw badRequest(
      `publicToken must be a non-empty string of at most ${MAX_PUBLIC_TOKEN_LENGTH} characters.`,
    );
  }

  return body.publicToken;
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
