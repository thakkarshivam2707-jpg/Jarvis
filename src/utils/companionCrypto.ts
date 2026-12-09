export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export function spkiBufferToPem(buf: ArrayBuffer): string {
  const b64 = arrayBufferToBase64(buf);
  const lines = b64.match(/.{1,64}/g)?.join('\n') ?? b64;
  return `-----BEGIN PUBLIC KEY-----\n${lines}\n-----END PUBLIC KEY-----`;
}

export async function generateBrowserEd25519Identity(): Promise<{
  publicKeyPem: string;
  privateKey: CryptoKey;
}> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this browser context.');
  }
  const keyPair = (await crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;
  const spki = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  return {
    publicKeyPem: spkiBufferToPem(spki),
    privateKey: keyPair.privateKey,
  };
}

export async function signUtf8Ed25519(privateKey: CryptoKey, message: string): Promise<string> {
  const bytes = new TextEncoder().encode(message);
  const sig = await crypto.subtle.sign('Ed25519', privateKey, bytes);
  return arrayBufferToBase64(sig);
}

export interface ParsedCompanionUri {
  pairingId: string;
  pairCode: string;
  relayUrl: string;
  fingerprint: string;
  scopes: string[];
}

export function parseCompanionPairUri(raw: string): ParsedCompanionUri | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('jarvis://pair')) return null;
  try {
    const parsed = new URL(trimmed.replace(/^jarvis:\/\//i, 'https://jarvis.local/'));
    const pairingId = parsed.searchParams.get('id')?.trim() ?? '';
    const pairCode = parsed.searchParams.get('code')?.trim() ?? '';
    const relayUrl = parsed.searchParams.get('relay')?.trim() ?? '';
    const fingerprint = parsed.searchParams.get('fp')?.trim() ?? '';
    const scopes = (parsed.searchParams.get('scopes') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!pairingId || !pairCode) return null;
    return { pairingId, pairCode, relayUrl, fingerprint, scopes };
  } catch {
    return null;
  }
}

/**
 * Generates a compact visual 21x21 finder-framed matrix from the pairing URI
 * for clear visual verification alongside copyable jarvis://pair URI and code.
 */
export function buildPairingMatrix(payload: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const placeFinder = (rowOffset: number, colOffset: number) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const edge = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[rowOffset + r]![colOffset + c] = edge || core;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      if (r === 6 || c === 6) {
        grid[r]![c] = (r + c) % 2 === 0;
        continue;
      }
      const idx = (r * size + c) % Math.max(1, payload.length);
      const ch = payload.charCodeAt(idx) || 31;
      hash ^= ch + r * 17 + c * 31;
      hash = Math.imul(hash, 16777619);
      grid[r]![c] = ((hash >>> 3) & 1) === 1;
    }
  }

  return grid;
}

export function playCompanionAlertTone(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.09);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 320);
  } catch {
    // Ignore autoplay restrictions
  }
}
