import type { Meet } from './parser/types';

/**
 * Sharing a meet through a link.
 *
 * The meet is compressed and encrypted on the device, and the resulting blob is stored as a
 * file in a public GitHub repository. The link carries the name of the file and the key:
 * whoever has the link can read the meet, the repository alone reveals nothing.
 *
 * Writing needs a GitHub token with write access to that repository, entered by the person
 * who shares and kept on their device. Reading needs nothing.
 */
export const SHARE_REPO: string = import.meta.env?.VITE_SHARE_REPO ?? 'vamadou/swim-schedule-data';
const FOLDER = 'm';

export interface ShareRef {
  /** Name of the file in the repository. */
  id: string;
  /** Decryption key, base64url. Never sent anywhere: it stays in the fragment of the link. */
  key: string;
}

export type ShareErrorCode = 'token' | 'access' | 'not-found' | 'key' | 'network' | 'invalid';

export class ShareError extends Error {
  constructor(
    readonly code: ShareErrorCode,
    detail?: string,
  ) {
    super(detail ?? code);
  }
}

const MAGIC = 0x53; // "S"
const VERSION = 1;
const FLAG_DEFLATE = 1;
const HEADER = 3;
const IV = 12;

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function pipe(data: Uint8Array, transform: GenericTransformStream): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(transform as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function importKey(raw: Uint8Array, usage: KeyUsage): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, [usage]);
}

function randomId(): string {
  const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => alphabet[b % alphabet.length]).join('');
}

/** Compresses and encrypts a meet. Returns the blob to store and the reference to put in the link. */
export async function seal(meet: Meet): Promise<{ ref: ShareRef; bytes: Uint8Array }> {
  // Only what describes the programme: not which files it came from on the sharer's device.
  const payload = { v: VERSION, meet: { ...meet, sourceFiles: [], warnings: [] } };
  let data: Uint8Array = new TextEncoder().encode(JSON.stringify(payload));
  let flags = 0;
  if (typeof CompressionStream !== 'undefined') {
    data = await pipe(data, new CompressionStream('deflate-raw'));
    flags |= FLAG_DEFLATE;
  }
  const header = Uint8Array.of(MAGIC, VERSION, flags);
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const rawKey = crypto.getRandomValues(new Uint8Array(16));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, await importKey(rawKey, 'encrypt'), data as BufferSource);
  const bytes = new Uint8Array(HEADER + IV + cipher.byteLength);
  bytes.set(header, 0);
  bytes.set(iv, HEADER);
  bytes.set(new Uint8Array(cipher), HEADER + IV);
  return { ref: { id: randomId(), key: toBase64Url(rawKey) }, bytes };
}

/** Decrypts and decompresses a shared meet. */
export async function unseal(bytes: Uint8Array, key: string): Promise<Meet> {
  if (bytes.length < HEADER + IV + 16 || bytes[0] !== MAGIC || bytes[1] !== VERSION) throw new ShareError('invalid');
  const header = bytes.subarray(0, HEADER);
  let data: Uint8Array;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.subarray(HEADER, HEADER + IV) as BufferSource, additionalData: header as BufferSource },
      await importKey(fromBase64Url(key), 'decrypt'),
      bytes.subarray(HEADER + IV) as BufferSource,
    );
    data = new Uint8Array(plain);
  } catch {
    throw new ShareError('key');
  }
  if (bytes[2] & FLAG_DEFLATE) {
    if (typeof DecompressionStream === 'undefined') throw new ShareError('invalid', 'This browser cannot decompress the shared meet.');
    data = await pipe(data, new DecompressionStream('deflate-raw'));
  }
  const payload = JSON.parse(new TextDecoder().decode(data)) as { v?: number; meet?: Meet };
  const meet = payload.meet;
  if (!meet || typeof meet.id !== 'string' || typeof meet.title !== 'string' || !Array.isArray(meet.events)) throw new ShareError('invalid');
  return meet;
}

/** The link to send: everything after "#" stays in the browser, it is never sent to a server. */
export function shareLink(ref: ShareRef, base: string = location.origin + location.pathname): string {
  return `${base}#s=${ref.id}.${ref.key}`;
}

/** Reads a reference from a full link, from its fragment, or from the bare "id.key". */
export function parseShareLink(text: string): ShareRef | undefined {
  const match = /(?:#s=|^)([A-Za-z0-9]{6,40})\.([A-Za-z0-9_-]{16,64})\s*$/.exec(text.trim());
  return match ? { id: match[1], key: match[2] } : undefined;
}

/** Stores the encrypted blob in the repository, with the sharer's GitHub token. */
export async function upload(bytes: Uint8Array, id: string, token: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`https://api.github.com/repos/${SHARE_REPO}/contents/${FOLDER}/${id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Share a meet', content: toBase64(bytes) }),
    });
  } catch (error) {
    throw new ShareError('network', String(error));
  }
  if (response.ok) return;
  if (response.status === 401) throw new ShareError('token');
  if (response.status === 403 || response.status === 404) throw new ShareError('access', `HTTP ${response.status}`);
  throw new ShareError('network', `HTTP ${response.status}`);
}

/** Fetches a shared blob: no account or token is needed to read a public repository. */
export async function download(id: string): Promise<Uint8Array> {
  const sources: [string, HeadersInit?][] = [
    [`https://raw.githubusercontent.com/${SHARE_REPO}/HEAD/${FOLDER}/${id}`],
    // Fallback when the first address is unreachable or late to see a file just added.
    [`https://api.github.com/repos/${SHARE_REPO}/contents/${FOLDER}/${id}`, { Accept: 'application/vnd.github.raw+json' }],
  ];
  let missing = false;
  let failure = '';
  for (const [url, headers] of sources) {
    try {
      const response = await fetch(url, { headers, cache: 'no-store' });
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
      if (response.status === 404) missing = true;
      else failure = `HTTP ${response.status}`;
    } catch (error) {
      failure = String(error);
    }
  }
  throw missing && !failure ? new ShareError('not-found') : new ShareError('network', failure);
}
