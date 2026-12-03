import { plaidConfig } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { BillingCycle, SubscriptionSource } from "../generated/prisma/enums.js";
import { decryptToken, encryptToken } from "./tokenCrypto.service.js";

const REQUEST_TIMEOUT_MS = 10_000;
const PLAID_BASE_URL = "https://sandbox.plaid.com";
const MAX_NAME_LENGTH = 100;
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const FREQUENCY_TO_BILLING_CYCLE: Record<string, BillingCycle> = {
  WEEKLY: BillingCycle.WEEKLY,
  MONTHLY: BillingCycle.MONTHLY,
  ANNUALLY: BillingCycle.YEARLY,
};

export class BankLinkingNotConfiguredError extends Error {
  readonly statusCode = 503;

  constructor() {
    super("Bank linking is not configured.");
    this.name = "BankLinkingNotConfiguredError";
  }
}

export class BankNotLinkedError extends Error {
  readonly statusCode = 404;

  constructor() {
    super("Link a bank first.");
    this.name = "BankNotLinkedError";
  }
}

export class BankNotReadyError extends Error {
  readonly statusCode = 409;

  constructor() {
    super("Your bank is still getting ready. Try again in a few seconds.");
    this.name = "BankNotReadyError";
  }
}

export class BankServiceError extends Error {
  readonly statusCode = 502;
  readonly errorCode?: string;

  constructor(cause?: unknown, errorCode?: string) {
    super(
      "Could not reach the bank service.",
      cause === undefined ? undefined : { cause },
    );
    this.name = "BankServiceError";
    if (errorCode !== undefined) {
      this.errorCode = errorCode;
    }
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

  const accountsPayload = await plaidRequest("/accounts/get", {
    client_id: plaidConfig.clientId,
    secret: plaidConfig.secret,
    access_token: payload.access_token,
  });

  if (!isRecord(accountsPayload)) {
    throw new BankServiceError(
      new Error("Plaid accounts response was not an object."),
    );
  }

  const institutionName =
    isRecord(accountsPayload.item) &&
    typeof accountsPayload.item.institution_name === "string"
      ? accountsPayload.item.institution_name
      : null;

  const accounts = parseAccounts(accountsPayload.accounts);

  const item = await prisma.plaidItem.create({
    data: {
      userId,
      plaidItemId: payload.item_id,
      accessTokenEncrypted,
      institutionName,
      accounts: {
        create: accounts,
      },
    },
    select: {
      id: true,
      createdAt: true,
    },
  });

  return item;
}

export async function getLinkedBank(userId: string): Promise<{
  institutionName: string | null;
  accounts: { name: string; mask: string | null }[];
} | null> {
  const item = await prisma.plaidItem.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      institutionName: true,
      accounts: {
        select: {
          name: true,
          mask: true,
        },
      },
    },
  });

  if (item === null) {
    return null;
  }

  return {
    institutionName: item.institutionName,
    accounts: item.accounts,
  };
}

export async function findSubscriptions(
  userId: string,
): Promise<{ added: number }> {
  if (plaidConfig === null) {
    throw new BankLinkingNotConfiguredError();
  }

  const item = await prisma.plaidItem.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { accessTokenEncrypted: true },
  });

  if (item === null) {
    throw new BankNotLinkedError();
  }

  const accessToken = decryptToken(
    item.accessTokenEncrypted,
    plaidConfig.tokenKey,
  );

  let payload: unknown;
  try {
    payload = await plaidRequest("/transactions/recurring/get", {
      client_id: plaidConfig.clientId,
      secret: plaidConfig.secret,
      access_token: accessToken,
    });
  } catch (error: unknown) {
    if (
      error instanceof BankServiceError &&
      error.errorCode === "PRODUCT_NOT_READY"
    ) {
      throw new BankNotReadyError();
    }
    throw error;
  }

  if (!isRecord(payload) || !Array.isArray(payload.outflow_streams)) {
    throw new BankServiceError(
      new Error("Plaid response missing outflow_streams."),
    );
  }

  const rows = [];
  for (const stream of payload.outflow_streams) {
    const row = parseOutflowStream(userId, stream);
    if (row !== null) {
      rows.push(row);
    }
  }

  if (rows.length === 0) {
    return { added: 0 };
  }

  const result = await prisma.subscription.createMany({
    data: rows,
    skipDuplicates: true,
  });

  return { added: result.count };
}

function parseAccounts(accounts: unknown): {
  plaidAccountId: string;
  name: string;
  mask: string | null;
  type: string;
  currency: string;
}[] {
  if (!Array.isArray(accounts)) {
    return [];
  }

  const rows = [];
  for (const account of accounts) {
    const row = parseAccount(account);
    if (row !== null) {
      rows.push(row);
    }
  }
  return rows;
}

function parseAccount(account: unknown): {
  plaidAccountId: string;
  name: string;
  mask: string | null;
  type: string;
  currency: string;
} | null {
  if (!isRecord(account)) {
    return null;
  }

  if (typeof account.account_id !== "string" || account.account_id === "") {
    return null;
  }

  if (typeof account.name !== "string" || account.name === "") {
    return null;
  }

  if (typeof account.type !== "string" || account.type === "") {
    return null;
  }

  const mask = typeof account.mask === "string" ? account.mask : null;

  let currency = "USD";
  if (
    isRecord(account.balances) &&
    typeof account.balances.iso_currency_code === "string" &&
    account.balances.iso_currency_code !== ""
  ) {
    currency = account.balances.iso_currency_code;
  }

  return {
    plaidAccountId: account.account_id,
    name: account.name,
    mask,
    type: account.type,
    currency,
  };
}

function parseOutflowStream(
  userId: string,
  stream: unknown,
): {
  userId: string;
  name: string;
  amountCents: number;
  currency: string;
  billingCycle: BillingCycle;
  nextRenewalDate: Date;
  source: typeof SubscriptionSource.PLAID;
  plaidKey: string;
} | null {
  if (!isRecord(stream)) {
    return null;
  }

  if (stream.is_active !== true || stream.status !== "MATURE") {
    return null;
  }

  if (typeof stream.merchant_name !== "string" || stream.merchant_name === "") {
    return null;
  }

  if (
    typeof stream.predicted_next_date !== "string" ||
    !isCalendarDate(stream.predicted_next_date)
  ) {
    return null;
  }

  if (!isRecord(stream.last_amount)) {
    return null;
  }

  if (
    typeof stream.last_amount.amount !== "number" ||
    !Number.isFinite(stream.last_amount.amount) ||
    stream.last_amount.amount <= 0
  ) {
    return null;
  }

  if (
    typeof stream.frequency !== "string" ||
    !(stream.frequency in FREQUENCY_TO_BILLING_CYCLE)
  ) {
    return null;
  }

  const billingCycle = FREQUENCY_TO_BILLING_CYCLE[stream.frequency];
  if (billingCycle === undefined) {
    return null;
  }

  const name = stream.merchant_name.slice(0, MAX_NAME_LENGTH);
  const amountCents = Math.round(stream.last_amount.amount * 100);
  if (amountCents <= 0) {
    return null;
  }

  const currency =
    typeof stream.last_amount.iso_currency_code === "string" &&
    stream.last_amount.iso_currency_code !== ""
      ? stream.last_amount.iso_currency_code
      : "USD";

  return {
    userId,
    name,
    amountCents,
    currency,
    billingCycle,
    nextRenewalDate: new Date(`${stream.predicted_next_date}T00:00:00.000Z`),
    source: SubscriptionSource.PLAID,
    plaidKey: `${name.toLowerCase()}|${billingCycle}`,
  };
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
    throw new BankServiceError(
      new Error(detail),
      errorCode === null ? undefined : errorCode,
    );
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

function isCalendarDate(value: string): boolean {
  const match = CALENDAR_DATE.exec(value);
  if (match === null) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
