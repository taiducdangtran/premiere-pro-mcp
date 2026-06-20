// Stateless admin sessions for the CMS login.
// A session token is  base64url(JSON{u,exp}) + "." + base64url(HMAC-SHA256).
// Signed with a key derived from the account secrets (ADMIN_USER:ADMIN_PASS) →
// no session store needed; any colo can verify. Expires after TTL. Web Crypto
// (available in Workers).

const enc = new TextEncoder();

function b64urlFromBytes(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function bytesFromB64url(s: string): Uint8Array {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function hmac(secret: string, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return new Uint8Array(sig);
}

// Constant-time-ish string compare (avoids early-exit timing leaks).
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signSession(secret: string, user: string, ttlMs: number): Promise<string> {
  const payload = b64urlFromBytes(enc.encode(JSON.stringify({ u: user, exp: Date.now() + ttlMs })));
  const sig = b64urlFromBytes(await hmac(secret, payload));
  return `${payload}.${sig}`;
}

export async function verifySession(secret: string, token: string): Promise<{ u: string } | null> {
  if (!token || !secret) return null;
  const dot = token.indexOf(".");
  if (dot < 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = b64urlFromBytes(await hmac(secret, payload));
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(bytesFromB64url(payload))) as {
      u?: string;
      exp?: number;
    };
    if (!data.exp || data.exp < Date.now()) return null;
    return { u: data.u ?? "" };
  } catch {
    return null;
  }
}
