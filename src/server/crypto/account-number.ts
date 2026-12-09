import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function parseKey(keyB64: string): Buffer {
  const key = Buffer.from(keyB64, "base64");
  if (key.length !== 32) throw new Error("ACCOUNT_ENC_KEY must be 32 bytes, base64-encoded");
  return key;
}

/** AES-256-GCM. Returns `v1:<iv b64>:<tag b64>:<ciphertext b64>`. */
export function encryptAccountNumber(plain: string, keyB64: string): string {
  const key = parseKey(keyB64);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
}

export function decryptAccountNumber(enc: string, keyB64: string): string {
  const key = parseKey(keyB64);
  const [version, ivB64, tagB64, ctB64, ...rest] = enc.split(":");
  if (version !== "v1" || !ivB64 || !tagB64 || !ctB64 || rest.length > 0) {
    throw new Error("Unsupported account number format");
  }
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error("Malformed account number");
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString("utf8");
}

/** Shows only the last 4 characters, e.g. `****5678`. */
export function maskAccountNumber(plain: string): string {
  return `****${plain.slice(-4)}`;
}

/** The key from the environment; throws when missing or malformed. */
export function getAccountEncKey(): string {
  const key = process.env.ACCOUNT_ENC_KEY;
  if (!key) throw new Error("ACCOUNT_ENC_KEY is not set");
  parseKey(key);
  return key;
}
