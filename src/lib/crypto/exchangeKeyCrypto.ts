import crypto from "crypto";

// BINANCE_KEY_ENC_KEY expects a 32-byte key encoded as hex (64 chars) or base64.

const ENC_ENV = "BINANCE_KEY_ENC_KEY";
const PEPPER_ENV = "BINANCE_KEY_FINGERPRINT_PEPPER";

function readKey(): Buffer {
  const raw = String(process.env[ENC_ENV] ?? "").trim();
  if (!raw) {
    throw new Error(`${ENC_ENV} missing`);
  }
  const hexLike = /^[0-9a-fA-F]+$/.test(raw) && raw.length % 2 === 0;
  const buf = hexLike ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (buf.length !== 32) {
    throw new Error(`${ENC_ENV} must decode to 32 bytes (hex or base64)`);
  }
  return buf;
}

function readPepper(): string {
  const pepper = String(process.env[PEPPER_ENV] ?? "").trim();
  if (!pepper) {
    throw new Error(`${PEPPER_ENV} missing`);
  }
  return pepper;
}

export function encryptApiKey(apiKey: string): string {
  const key = readKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${ciphertext.toString("base64")}.${tag.toString("base64")}`;
}

export function decryptApiKey(payload: string): string {
  const key = readKey();
  const parts = String(payload ?? "").split(".");
  if (parts.length !== 3) {
    throw new Error("invalid_encrypted_payload");
  }
  const [ivB64, ctB64, tagB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const ciphertext = Buffer.from(ctB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString("utf8");
}

export function fingerprintApiKey(apiKey: string): string {
  const pepper = readPepper();
  return crypto.createHmac("sha256", pepper).update(apiKey, "utf8").digest("hex");
}

export function maskApiKey(apiKey: string): string {
  const trimmed = String(apiKey ?? "").trim();
  const last4 = trimmed.slice(-4);
  return `****${last4}`;
}
