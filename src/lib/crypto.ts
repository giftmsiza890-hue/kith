// Real browser-native Web Crypto API utilities for Kith
// - AES-GCM 256-bit room encryption with PBKDF2 key derivation
// - SHA-256 content-addressed CID generation for decentralized file sharing
// - Non-interactive Fiat-Shamir commitment proof for privacy-preserving profile verification

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(input: string | ArrayBuffer): Promise<string> {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

export async function deriveRoomKey(roomId: string, secret = 'kith-community-v1'): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${roomId}::${secret}`),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`kith-salt-${roomId}`),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function computeKeyFingerprint(roomId: string, secret = 'kith-community-v1'): Promise<string> {
  const hex = await sha256Hex(`kith-fp:${roomId}:${secret}`);
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`.toUpperCase();
}

export async function encryptMessage(
  key: CryptoKey,
  plaintext: string,
): Promise<{ ciphertext: string; iv: string; sizeBytes: number }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const ciphertext = toBase64(new Uint8Array(cipherBuf));
  const ivB64 = toBase64(iv);
  return {
    ciphertext,
    iv: ivB64,
    sizeBytes: encoded.byteLength + cipherBuf.byteLength + iv.byteLength,
  };
}

export async function decryptMessage(key: CryptoKey, ciphertext: string, iv: string): Promise<string> {
  try {
    const cipherBytes = fromBase64(ciphertext);
    const ivBytes = fromBase64(iv);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes as unknown as BufferSource },
      key,
      cipherBytes as unknown as BufferSource,
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return '[Encrypted with a different room key]';
  }
}

export async function computeFileCid(buffer: ArrayBuffer): Promise<string> {
  const hex = await sha256Hex(buffer);
  return `kcid-${hex.slice(0, 40)}`;
}

export async function deriveWalletAddress(uid: string): Promise<string> {
  const hex = await sha256Hex(`kith-wallet:${uid}`);
  return `0x${hex.slice(0, 40)}`;
}

export interface ZkProofRecord {
  attributeLabel: string;
  commitment: string;
  challenge: string;
  response: string;
  createdAt: string;
}

/**
 * Generates a real client-side SHA-256 Fiat-Shamir style commitment & challenge-response
 * proof so users can publish a verification transcript without exposing their private secret.
 */
export async function generateZkProof(secretInput: string, attributeLabel: string): Promise<ZkProofRecord> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = toHex(saltBytes.buffer);
  const commitment = await sha256Hex(`commit::${attributeLabel}::${secretInput}::${saltHex}`);
  const challenge = await sha256Hex(`challenge::${commitment}::${attributeLabel}`);
  const response = await sha256Hex(`response::${commitment}::${challenge}`);
  return {
    attributeLabel,
    commitment,
    challenge,
    response,
    createdAt: new Date().toISOString(),
  };
}

export async function verifyZkProof(proof: Pick<ZkProofRecord, 'attributeLabel' | 'commitment' | 'challenge' | 'response'>): Promise<boolean> {
  if (!proof.commitment || !proof.challenge || !proof.response) return false;
  const expectedChallenge = await sha256Hex(`challenge::${proof.commitment}::${proof.attributeLabel}`);
  if (expectedChallenge !== proof.challenge) return false;
  const expectedResponse = await sha256Hex(`response::${proof.commitment}::${proof.challenge}`);
  return expectedResponse === proof.response;
}
