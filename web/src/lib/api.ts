// Thin fetch wrapper that injects the auth token and normalizes errors.

const TOKEN_KEY = 'neowatch.token';
// Some TV/embedded browsers and strict-privacy contexts THROW on any localStorage
// access. This module is imported at boot, so an unguarded read would white-screen
// the whole app -- guard every access and degrade to an in-memory token.
let token: string | null = null;
try { token = localStorage.getItem(TOKEN_KEY); } catch { /* storage blocked */ }

// Hooks the auth store registers (this module stays free of store imports).
//   tokenChanged: another tab signed in, signed out or switched account.
//   authLost: the server answered as if we were anonymous while we sent a token.
type TokenListener = (next: string | null, prev: string | null) => void;
let tokenListener: TokenListener | null = null;
let authLostListener: (() => void) | null = null;
export function onTokenChanged(fn: TokenListener | null) { tokenListener = fn; }
export function onAuthLost(fn: (() => void) | null) { authLostListener = fn; }

// Reflect login/logout that happened in another tab. The auth store decides what it
// means for the signed-in user (sign out, refresh the account, or nothing).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== TOKEN_KEY && e.key !== null) return; // null = localStorage.clear()
    const next = e.key === null ? null : e.newValue;
    if (next === token) return;
    const prev = token;
    token = next;
    try { tokenListener?.(next, prev); } catch { /* listener errors never break storage sync */ }
  });
}

export function setToken(t: string | null) {
  token = t;
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage blocked -- token still held in memory for this session */ }
}

export function getToken() {
  return token;
}

// Unverified read of the JWT payload (the server is the only verifier; this is just to
// compare a handed token with the one we hold).
export function claims(t: string): { sub?: string; iat?: number; tv?: number } | null {
  try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; }
}
// A handed token is adopted only for the SAME account, for a session generation (`tv`,
// bumped by a password change) that is not older than ours, and only if it is not older
// (`iat`) than the one held. The server marks renewing responses no-store, but should any
// cache (browser, proxy) ever replay a stored X-Renewed-Token, or a renewal signed just
// before a password change arrive after it (same second, so same iat), it can never
// switch this device to another account nor roll it back to a revoked token.
function acceptable(next: string, cur: string) {
  const n = claims(next), c = claims(cur);
  return !!n && !!c && !!n.sub && n.sub === c.sub && (n.tv ?? 0) >= (c.tv ?? 0) && (n.iat ?? 0) >= (c.iat ?? 0);
}

// Adopt a token the server handed to us (X-Renewed-Token header, `token` in a body).
// Returns true when it was taken. Besides the claims guard, localStorage is re-read right
// before writing: a page restored from the back/forward cache (Safari) still holds the
// token it was frozen with in memory while another tab may have signed out or signed in
// as someone else since, without this page receiving the `storage` event. A token is
// adopted only when storage still holds exactly the token this module believes it holds.
export function adoptToken(next: string | null | undefined): boolean {
  if (!next || !token || next === token || !acceptable(next, token)) return false;
  let stored: string | null = token;
  try { stored = localStorage.getItem(TOKEN_KEY); } catch { /* storage blocked: memory is the truth */ }
  if (stored !== token) { // the session moved under us: follow it
    const prev = token;
    token = stored;
    try { tokenListener?.(stored, prev); } catch { /* */ }
    return false;
  }
  setToken(next);
  return true;
}

/** A GET that has not fully answered by then is abandoned (a stalled network, a TV
 *  on a dying Wi-Fi): the caller's retry path runs instead of an endless spinner. */
export const GET_TIMEOUT_MS = 25_000;

async function request<T>(path: string, opts: RequestInit = {}, timeoutMs = 0): Promise<T> {
  const headers = new Headers(opts.headers);
  const sent = token;
  if (sent) headers.set('Authorization', `Bearer ${sent}`);
  if (opts.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  // The timer covers the headers AND the body (a body that trickles in is a stall too).
  const ctrl = timeoutMs > 0 && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  // A caller's own signal (a newer search) stops the request too; the timer still runs.
  const outer = opts.signal;
  const stop = () => ctrl?.abort();
  if (ctrl && outer) { if (outer.aborted) stop(); else outer.addEventListener('abort', stop, { once: true }); }
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(`/api${path}`, ctrl ? { ...opts, headers, signal: ctrl.signal } : { ...opts, headers });
    // Sliding session: the server hands back a fresh token once the current one is past
    // its renewal threshold. Swap it in (and to the other tabs via localStorage) -- but
    // never resurrect a session that was signed out while this request was in flight.
    adoptToken(res.headers.get('X-Renewed-Token'));
    const ct = res.headers.get('content-type') || '';
    data = ct.includes('application/json') ? await res.json() : await res.text();
  } catch (e) {
    // Status 0 = no answer (offline, timeout): never an HTTP verdict about the account.
    if (ctrl?.signal.aborted) throw new ApiError('timeout', 0, null);
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
    outer?.removeEventListener('abort', stop);
  }
  if (!res.ok) {
    const msg = (data && (data as any).error) || res.statusText;
    // WEB-11: a revoked or expired token is ignored by the server (requests run as
    // anonymous), and user routes answer 401 'authentication required'. Only that exact
    // answer, for the token we still hold, asks the auth store to re-check /auth/me (a
    // wrong current password is a 401 with another message and must not sign out).
    if (res.status === 401 && sent && sent === token && msg === 'authentication required' && !path.startsWith('/auth/me')) {
      try { authLostListener?.(); } catch { /* */ }
    }
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(message: string, status: number, data: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export const api = {
  get: <T>(p: string, o: { timeoutMs?: number; signal?: AbortSignal } = {}) => request<T>(p, { signal: o.signal }, o.timeoutMs ?? GET_TIMEOUT_MS),
  post: <T>(p: string, body?: unknown, signal?: AbortSignal) =>
    request<T>(p, { method: 'POST', signal, body: body ? JSON.stringify(body) : undefined }),
  put: <T>(p: string, body?: unknown) =>
    request<T>(p, { method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(p: string, body?: unknown) =>
    request<T>(p, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
  del: <T>(p: string, body?: unknown) => request<T>(p, { method: 'DELETE', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }),
};
