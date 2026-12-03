import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { cronSecret } from "../config/env.js";

const BEARER_PREFIX = "Bearer ";

export function requireCronSecret(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (cronSecret === null) {
    throw notConfigured();
  }

  const presented = readBearerToken(req.header("authorization"));
  if (presented === null || !secretsMatch(presented, cronSecret)) {
    throw invalidCredentials();
  }

  next();
}

function readBearerToken(header: string | undefined): string | null {
  if (header === undefined || !header.startsWith(BEARER_PREFIX)) {
    return null;
  }

  const token = header.slice(BEARER_PREFIX.length);
  if (token === "" || token.includes(" ")) {
    return null;
  }

  return token;
}

function secretsMatch(presented: string, expected: string): boolean {
  const presentedHash = createHash("sha256").update(presented).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(presentedHash, expectedHash);
}

function notConfigured(): Error & { statusCode: number } {
  return Object.assign(new Error("Scheduled jobs are not configured."), {
    statusCode: 503,
  });
}

function invalidCredentials(): Error & { statusCode: number } {
  return Object.assign(new Error("Invalid job credentials."), {
    statusCode: 401,
  });
}
