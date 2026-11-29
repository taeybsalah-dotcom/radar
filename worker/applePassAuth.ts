// Shared PassKit Web Service Authentication & Serial Helpers
// Used cleanly across both Cloudflare Worker (myradar.sarl) and Pages Functions (sdeemalathr.com)

export const APPLE_PASSKIT_WEB_SERVICE_URL = 'https://myradar.sarl/api/wallet/apple-passkit';

const UUID_PART_RE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const SERIAL_RE = new RegExp(`^(${UUID_PART_RE})_(${UUID_PART_RE})$`, 'i');

export function buildPassSerial(storeId: string, customerId: string): string {
  return `${String(storeId).trim().toLowerCase()}_${String(customerId).trim().toLowerCase()}`;
}

export function parsePassSerial(serial: string): { storeId: string; customerId: string } | null {
  const m = String(serial || '').trim().match(SERIAL_RE);
  if (!m) return null;
  return {
    storeId: m[1].toLowerCase(),
    customerId: m[2].toLowerCase(),
  };
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function deriveApplePassAuthToken(serialNumber: string, secret?: string): Promise<string> {
  const keyText = (secret && secret.trim()) || 'alathar_passkit_v1_hmac_key_2026';
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(keyText),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(serialNumber.trim().toLowerCase()));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
