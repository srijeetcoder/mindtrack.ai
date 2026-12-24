// End-to-end peer chat crypto. Private key never leaves this device/browser.
const enc = new TextEncoder();
const dec = new TextDecoder();
export const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function ensurePeerKey(userId: string): Promise<{ privateKey: CryptoKey; publicKeyB64: string }> {
  const run = async () => {
    const storeKey = `mindtrack_peer_private_${userId}`;
    const saved = localStorage.getItem(storeKey);
    if (saved) {
      try {
        const jwk = JSON.parse(saved) as JsonWebKey;
        const privateKey = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
        const { d: _d, ...pub } = jwk;
        const publicKey = await crypto.subtle.importKey("jwk", pub, { name: "ECDH", namedCurve: "P-256" }, true, []);
        return { privateKey, publicKeyB64: b64(await crypto.subtle.exportKey("spki", publicKey)) };
      } catch {
        // Corrupted stored key: regenerate instead of bricking peer chat.
        localStorage.removeItem(storeKey);
      }
    }
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    localStorage.setItem(storeKey, JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)));
    return { privateKey: pair.privateKey, publicKeyB64: b64(await crypto.subtle.exportKey("spki", pair.publicKey)) };
  };
  // Serialize across tabs: two first-opens must not generate different pairs
  // and publish a public key that matches nobody's private key.
  const locks = (navigator as Navigator & { locks?: { request<T>(name: string, cb: () => Promise<T>): Promise<T> } }).locks;
  return locks ? locks.request(`mindtrack-peer-key-${userId}`, run) : run();
}

async function sharedKey(privateKey: CryptoKey, peerPublicB64: string) {
  const peer = await crypto.subtle.importKey("spki", unb64(peerPublicB64), { name: "ECDH", namedCurve: "P-256" }, false, []);
  return crypto.subtle.deriveKey({ name: "ECDH", public: peer }, privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptPeer(privateKey: CryptoKey, peerPublicB64: string, text: string) {
  const key = await sharedKey(privateKey, peerPublicB64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text));
  return { ciphertext: b64(ct), iv: b64(iv.buffer) };
}

export async function decryptPeer(privateKey: CryptoKey, peerPublicB64: string, ciphertext: string, iv: string) {
  const key = await sharedKey(privateKey, peerPublicB64);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ciphertext));
  return dec.decode(pt);
}
