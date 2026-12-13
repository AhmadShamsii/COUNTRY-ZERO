/**
 * Logged-out redditors can play too. Their game is saved under a random id kept in this browser (Reddit clears
 * localStorage when the app updates, so a logged-out game in progress may restart then; logged-in games are kept).
 */
const KEY = 'kz.anon';
let fallback: string | null = null;
export function anonId(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id || !/^[a-z0-9-]{16,64}$/.test(id)) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    // No storage (blocked webview): keep one id for this page, so start and submit find the same game.
    fallback ??= 'nostorage-' + Math.random().toString(36).slice(2, 14).padEnd(12, '0');
    return fallback;
  }
}

export async function call<T>(path: string, init: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', 'x-kliminate-anon': anonId() },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const json = (await res.json().catch(() => null)) as T | { error?: { message?: string } } | null;
  if (!res.ok) throw new Error((json as { error?: { message?: string } } | null)?.error?.message ?? `http_${res.status}`);
  return json as T;
}
