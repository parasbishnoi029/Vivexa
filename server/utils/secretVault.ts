import crypto from "crypto";
import { shouldFailFastOnMissingSecrets } from "./runtimeSecrets";

/**
 * AES-256-GCM Envelope Secret Vault for Read-Only Data Connector Credentials.
 *
 * Key source:
 * - Production: process.env.CONNECTOR_ENCRYPTION_KEY (32+ char secret, derived via scrypt with domain salt)
 * - Local dev / managed Cloud Run fallback: ephemeral per-boot random 256-bit key (never written to disk or committed)
 *
 * Ciphertext format: "v1:<iv_base64>:<authTag_base64>:<ciphertext_base64>"
 */

const EPHEMERAL_DEV_KEY = crypto.randomBytes(32);
let cachedKeySource = "";
let cachedDerivedKey: Buffer | null = null;

function getMasterKey(): Buffer {
  const configured = (
    process.env.CONNECTOR_ENCRYPTION_KEY ||
    process.env.LOCAL_AUTH_SECRET ||
    ""
  ).trim();

  if (!configured) {
    if (shouldFailFastOnMissingSecrets()) {
      throw new Error(
        "CONNECTOR_ENCRYPTION_KEY must be set in production to encrypt saved connector credentials."
      );
    }
    return EPHEMERAL_DEV_KEY;
  }

  if (cachedDerivedKey && cachedKeySource === configured) {
    return cachedDerivedKey;
  }

  cachedKeySource = configured;
  cachedDerivedKey = crypto.scryptSync(configured, "vivexa-connector-vault-v1", 32);
  return cachedDerivedKey;
}

export function encryptConnectorSecret(plaintextObj: Record<string, any>): string {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12); // 96-bit NIST recommended nonce for AES-GCM
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const serialized = JSON.stringify(plaintextObj);
  const encrypted = Buffer.concat([cipher.update(serialized, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptConnectorSecret<T = Record<string, any>>(ciphertext: string): T {
  if (typeof ciphertext !== "string" || !ciphertext.startsWith("v1:")) {
    throw new Error("Invalid encrypted credential payload format.");
  }
  const parts = ciphertext.split(":");
  if (parts.length !== 4) {
    throw new Error("Corrupted encrypted credential envelope.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const encrypted = Buffer.from(dataB64, "base64");

  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Invalid AES-GCM nonce or authentication tag length.");
  }

  const key = getMasterKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  return JSON.parse(decrypted) as T;
}

export function isVaultKeyConfiguredInEnv(): boolean {
  return Boolean(
    (process.env.CONNECTOR_ENCRYPTION_KEY || process.env.LOCAL_AUTH_SECRET || "").trim()
  );
}
