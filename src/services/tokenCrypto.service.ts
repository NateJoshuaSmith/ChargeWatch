import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export function encryptToken(plain: string, key: Buffer): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    iv.toString("base64"),
    authTag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(".");
}

export function decryptToken(stored: string, key: Buffer): string {
  const parts = stored.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted token format.");
  }

  const [ivPart, authTagPart, ciphertextPart] = parts;
  if (
    ivPart === undefined ||
    authTagPart === undefined ||
    ciphertextPart === undefined
  ) {
    throw new Error("Invalid encrypted token format.");
  }

  const iv = Buffer.from(ivPart, "base64");
  const authTag = Buffer.from(authTagPart, "base64");
  const ciphertext = Buffer.from(ciphertextPart, "base64");

  if (iv.length !== IV_LENGTH) {
    throw new Error("Invalid encrypted token IV length.");
  }

  if (authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error("Invalid encrypted token auth tag length.");
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  return plain.toString("utf8");
}
