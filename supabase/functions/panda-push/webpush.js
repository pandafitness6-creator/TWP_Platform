// Train With Panda · Web Push with WebCrypto only: message encryption (RFC 8291, aes128gcm) and the VAPID
// signature (RFC 8292). Plain JavaScript, so Deno and the Node test suite run the same module.
const text = new TextEncoder();
export const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = value => Uint8Array.from(atob(String(value).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...parts) => {const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) {out.set(p, at); at += p.length;} return out;};
const curve = {name: 'ECDH', namedCurve: 'P-256'};

async function hkdf(salt, secret, info, length) {
 const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
 return new Uint8Array(await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info}, key, length * 8));
}

// One encrypted record. salt and keys are for the test vector; normally both are new for every message.
export async function encrypt(message, {p256dh, auth}, {salt = crypto.getRandomValues(new Uint8Array(16)), keys} = {}) {
 keys ??= await crypto.subtle.generateKey(curve, true, ['deriveBits']);
 const theirs = unb64u(p256dh), ours = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
 const shared = new Uint8Array(await crypto.subtle.deriveBits({name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, [])}, keys.privateKey, 256));
 const secret = await hkdf(unb64u(auth), shared, join(text.encode('WebPush: info\0'), theirs, ours), 32);
 const key = await hkdf(salt, secret, text.encode('Content-Encoding: aes128gcm\0'), 16);
 const nonce = await hkdf(salt, secret, text.encode('Content-Encoding: nonce\0'), 12);
 const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
 const body = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv: nonce}, aes, join(text.encode(message), Uint8Array.of(2))));
 return join(salt, Uint8Array.of(0, 0, 16, 0), Uint8Array.of(ours.length), ours, body);
}

// The key pair as this function stores it: the public point (65 bytes) and the private number (32 bytes), base64url.
export async function vapidKey(publicKey, privateKey) {
 const point = unb64u(publicKey);
 if (point.length !== 65 || point[0] !== 4 || unb64u(privateKey).length !== 32) throw new Error('The VAPID keys are not valid.');
 return crypto.subtle.importKey('jwk', {kty: 'EC', crv: 'P-256', x: b64u(point.slice(1, 33)), y: b64u(point.slice(33)), d: privateKey}, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
}
// Proves to the push service that the message comes from this portal. Valid for 12 hours, for one push service.
export async function vapidHeader(endpoint, {key, publicKey, subject, now = Date.now()}) {
 const part = value => b64u(text.encode(JSON.stringify(value)));
 const unsigned = part({typ: 'JWT', alg: 'ES256'}) + '.' + part({aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 43200, sub: subject});
 const signature = await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, text.encode(unsigned));
 return `vapid t=${unsigned}.${b64u(signature)}, k=${publicKey}`;
}
