/** The small part of Discord's HTTP API the bot needs: signature checks and posting to a channel. */

const API = 'https://discord.com/api/v10';

const hexBytes = (hex: string) => new Uint8Array((hex.match(/.{2}/g) ?? []).map((b) => parseInt(b, 16)));

/** Discord signs every interaction with the app's Ed25519 key; anything that fails this check is rejected. */
export async function verifySignature(publicKeyHex: string, signatureHex: string, timestamp: string, body: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/i.test(publicKeyHex) || !/^[0-9a-f]{128}$/i.test(signatureHex)) return false;
  try {
    const key = await crypto.subtle.importKey('raw', hexBytes(publicKeyHex), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, hexBytes(signatureHex), new TextEncoder().encode(timestamp + body));
  } catch {
    return false;
  }
}

/** Posts a message as the bot. Mentions show as names but never ping anyone. */
export async function postMessage(token: string, channelId: string, content: string, fetcher: typeof fetch = fetch): Promise<Response> {
  return fetcher(`${API}/channels/${channelId}/messages`, {
    method: 'POST',
    headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  });
}

export const InteractionType = { PING: 1, COMMAND: 2 } as const;
export const Reply = { PONG: 1, MESSAGE: 4, DEFERRED: 5 } as const;
export const EPHEMERAL = 64;

export const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

/** A command's answer. Private answers are seen only by the person who ran the command. */
export interface Answer {
  content: string;
  private?: boolean;
}
export const say = (content: string, opts: { private?: boolean } = {}): Answer => ({ content, private: !!opts.private });

/**
 * Finishes a deferred interaction (Discord wants a first response within 3 seconds, so slow commands answer
 * "thinking…" first). A public answer replaces the placeholder; a private one deletes it and follows up privately.
 */
export async function completeDeferred(appId: string, token: string, a: Answer, deferredPrivately: boolean, fetcher: typeof fetch = fetch): Promise<void> {
  const hook = `${API}/webhooks/${appId}/${token}`;
  const data = { content: a.content, allowed_mentions: { parse: [] } };
  const send = (url: string, method: string, body?: unknown) =>
    fetcher(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!a.private || deferredPrivately) {
    await send(`${hook}/messages/@original`, 'PATCH', data);
    return;
  }
  await send(`${hook}/messages/@original`, 'DELETE');
  await send(hook, 'POST', { ...data, flags: EPHEMERAL });
}
