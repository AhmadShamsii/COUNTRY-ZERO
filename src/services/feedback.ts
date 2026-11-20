/**
 * Sends a feedback/contact message.
 *
 * 1. The send-feedback Edge Function stores the message (with the player's own session) and emails it.
 * 2. If that function cannot be reached at all (not deployed, network), the message is stored directly
 *    through the submit_feedback_v2 RPC; it stays queued and is emailed by the next delivery run.
 *
 * Either way the message is stored before we report success. The admin inbox address never reaches the browser.
 */
import { supabase } from '@/lib/supabase';

export type FeedbackCategory = 'bug' | 'idea' | 'question' | 'content' | 'account' | 'other';
export interface FeedbackInput {
  kind: 'feedback' | 'contact';
  category: FeedbackCategory;
  message: string;
  email: string | null;
  context: Record<string, string>;
  requestId: string;
  honeypot: string;
  elapsedMs: number;
}
export interface FeedbackResult {
  stored: true;
  delivered: boolean;
  deliveryStatus: string;
}

export class FeedbackError extends Error {}

const VALIDATION = new Set(['feedback_invalid', 'feedback_too_short', 'feedback_too_long', 'email_invalid', 'rate_limited', 'not_authenticated']);

export async function sendFeedback(input: FeedbackInput): Promise<FeedbackResult> {
  const body = {
    action: 'submit',
    kind: input.kind,
    category: input.category,
    message: input.message,
    email: input.email,
    context: input.context,
    request_id: input.requestId,
    hp: input.honeypot,
    elapsed_ms: input.elapsedMs,
  };
  const { data, error } = await supabase.functions.invoke('send-feedback', { body });
  if (!error) {
    const d = data as { stored?: boolean; delivered?: boolean; delivery_status?: string };
    if (d?.stored) return { stored: true, delivered: !!d.delivered, deliveryStatus: d.delivery_status ?? 'pending' };
  } else {
    // The function answered with a validation error: show it, do not fall back.
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function' && ctx.status !== 404 && ctx.status < 500) {
      const code = await ctx
        .json()
        .then((j: { error?: string }) => j.error ?? 'feedback_failed')
        .catch(() => 'feedback_failed');
      if (VALIDATION.has(code)) throw new FeedbackError(code);
    }
  }
  // Function unavailable: store directly. The same request id makes this safe if the function did store it.
  const r = await supabase.rpc('submit_feedback_v2', {
    p_kind: input.kind,
    p_category: input.category,
    p_message: input.message,
    p_email: input.email,
    p_context: input.context,
    p_request_id: input.requestId,
    p_honeypot: input.honeypot,
    p_elapsed_ms: input.elapsedMs,
  });
  if (r.error) throw new FeedbackError(VALIDATION.has(r.error.message) ? r.error.message : 'feedback_failed');
  const saved = r.data as { delivery_status?: string };
  return { stored: true, delivered: saved?.delivery_status === 'sent', deliveryStatus: saved?.delivery_status ?? 'pending' };
}
