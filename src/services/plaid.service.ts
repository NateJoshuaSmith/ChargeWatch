import { plaidConfig } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { encryptToken } from "./tokenCrypto.service.js";

const REQUEST_TIMEOUT_MS = 10_000;
const PLAID_BASE_URL = "https://sandbox.plaid.com";

export class BankLinkingNotConfiguredError extends Error {
  readonly statusCode = 503;

  constructor() {
    super("Bank linking is not configured.");
    this.name = "BankLinkingNotConfiguredError";
  }
}

export class BankServiceError extends Error {
  readonly statusCode = 502;

  constructor(cause?: unknown) {
    super(
      "Could not reach the bank service.",
      cause === undefined ? undefined : { cause },
    );
    this.name = "BankServiceError";
  }
}

export async function createLinkToken(userId: string): Promise<string> {
  if (plaidConfig === null) {
    throw new BankLinkingNotConfiguredError();
  }

  const payload = await plaidRequest("/link/token/create", {
    client_id: plaidConfig.clientId,
    secret: plaidConfig.secret,
    client_name: "ChargeWatch",
    language: "en",
    country_codes: ["US"],
    products: ["transactions"],
    transactions: { days_requested: 365 },
    user: { client_user_id: userId },
  });

  if (!isRecord(payload) || typeof payload.link_token !== "string") {
    throw new BankServiceError(new Error("Plaid response missing link_token."));
  }

  return payload.link_token;
}

export async function linkBank(
  userId: string,
  publicToken: string,
): Promise<{ id: string; createdAt: Date }> {
  if (plaidConfig === null) {
    throw new BankLinkingNotConfiguredError();
  }

  const payload = await plaidRequest("/item/public_token/exchange", {
    client_id: plaidConfig.clientId,
    secret: plaidConfig.secret,
    public_token: publicToken,
  });

  if (
    !isRecord(payload) ||
    typeof payload.access_token !== "string" ||
    typeof payload.item_id !== "string"
  ) {
    throw new BankServiceError(
      new Error("Plaid response missing access_token or item_id."),
    );
  }

  const accessTokenEncrypted = encryptToken(
    payload.access_token,
    plaidConfig.tokenKey,
  );

  const item = await prisma.plaidItem.create({
    data: {
      userId,
      plaidItemId: payload.item_id,
      accessTokenEncrypted,
    },
    select: {
      id: true,
      createdAt: true,
    },
  });

  return item;
}

async function plaidRequest(
  path: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(`${PLAID_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error: unknown) {
    throw new BankServiceError(error);
  }

  if (!response.ok) {
    const errorCode = await readPlaidErrorCode(response);
    const detail =
      errorCode === null
        ? `Plaid responded with status ${response.status}`
        : `Plaid responded with status ${response.status}, error_code ${errorCode}`;
    throw new BankServiceError(new Error(detail));
  }

  try {
    return await response.json();
  } catch {
    // Don't pass the parse error as cause — it can quote part of the response body.
    throw new BankServiceError(new Error("Plaid response was not valid JSON."));
  }
}

async function readPlaidErrorCode(response: Response): Promise<string | null> {
  try {
    const payload: unknown = await response.json();
    if (
      isRecord(payload) &&
      typeof payload.error_code === "string" &&
      payload.error_code !== ""
    ) {
      return payload.error_code;
    }
  } catch {
    // Ignore parse failures; the cause still holds the HTTP status.
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
