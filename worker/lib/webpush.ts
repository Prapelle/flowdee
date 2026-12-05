// Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID) ด้วย WebCrypto ล้วน ใช้บน Cloudflare Workers ได้โดยไม่ต้องพึ่งไลบรารี
// คีย์ VAPID สร้างครั้งแรกอัตโนมัติและเก็บใน D1 (ตาราง app_settings) ไม่ต้องตั้งค่าเพิ่ม

const enc = new TextEncoder();
export const b64u = (b: ArrayBuffer | Uint8Array) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const unb64u = (s: string) => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  return Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
};
const concat = (...a: Uint8Array[]) => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of a) { out.set(x, o); o += x.length; }
  return out;
};

export interface Vapid { publicKey: string; privateJwk: JsonWebKey }
export interface PushSub { endpoint: string; p256dh: string; auth: string }

export async function generateVapid(): Promise<Vapid> {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer;
  const privateJwk = (await crypto.subtle.exportKey('jwk', kp.privateKey)) as JsonWebKey;
  return { publicKey: b64u(raw), privateJwk };
}

/** โหลดคีย์ VAPID จาก D1 หรือสร้างใหม่ครั้งแรก */
export async function getVapid(db: D1Database): Promise<Vapid> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'vapid'").first<{ value: string }>();
  if (row) return JSON.parse(row.value) as Vapid;
  const v = await generateVapid();
  await db.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES ('vapid', ?)").bind(JSON.stringify(v)).run();
  // อีก request อาจสร้างพร้อมกัน → อ่านค่าที่บันทึกจริงกลับมา
  const saved = await db.prepare("SELECT value FROM app_settings WHERE key = 'vapid'").first<{ value: string }>();
  return JSON.parse(saved!.value) as Vapid;
}

async function vapidAuth(endpoint: string, v: Vapid, subject: string) {
  const aud = new URL(endpoint).origin;
  const header = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', v.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${payload}`));
  return `vapid t=${header}.${payload}.${b64u(sig)}, k=${v.publicKey}`;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}

/** เข้ารหัสข้อความตาม RFC 8291 (aes128gcm) · test ส่ง asKeys/salt เพื่อให้ผลคงที่ได้ */
export async function encryptPayload(sub: PushSub, plaintext: Uint8Array, opts: { asKeys?: CryptoKeyPair; salt?: Uint8Array } = {}) {
  const uaPublic = unb64u(sub.p256dh);
  const authSecret = unb64u(sub.auth);
  const as = opts.asKeys ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair);
  const asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', as.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, as.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(plaintext, new Uint8Array([2]))));
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, ct);
}

export interface PushPayload { title: string; body: string; url?: string; tag?: string; count?: number }

/** ส่ง 1 ข้อความ · คืน 'gone' เมื่อ subscription หมดอายุ (ควรลบทิ้ง) */
export async function sendPush(sub: PushSub, payload: PushPayload, v: Vapid, subject = 'mailto:noreply@flowdee.app'): Promise<'ok' | 'gone' | 'error'> {
  try {
    const body = await encryptPayload(sub, enc.encode(JSON.stringify(payload)));
    const r = await fetch(sub.endpoint, {
      method: 'POST',
      headers: { Authorization: await vapidAuth(sub.endpoint, v, subject), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' },
      body,
    });
    if (r.status === 404 || r.status === 410) return 'gone';
    return r.ok ? 'ok' : 'error';
  } catch {
    return 'error';
  }
}
