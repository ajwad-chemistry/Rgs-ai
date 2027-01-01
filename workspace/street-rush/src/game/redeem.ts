/** Creator redeem codes: client calls a server-validated edge function and NOTHING else.
 *  Credit amounts are read from the database by the function — the client never sends or
 *  invents an amount, and failures produce honest messages (no fake success). */

export const REDEEM_URL = "https://bxmofvjkaimwcbgnhuxk.supabase.co/functions/v1/redeem";

export const CODE_RE = /^[A-Za-z0-9_-]{3,24}$/;

export interface RedeemOutcome {
  ok: boolean;
  credits: number;
  text: string;
}

const REASONS: Record<string, string> = {
  invalid: "This code is not valid.",
  expired: "This code has expired.",
  exhausted: "This code has no redemptions left.",
  already_used: "You already used this code on this device.",
  rate_limited: "Too many attempts — wait a minute and try again.",
  bad_identity: "Device identity problem — reload the page.",
  bad_code: "Code format is wrong.",
  method: "Service method not allowed.",
  db: "Code service error — try again later.",
  bad_request: "The service rejected the request.",
};

/** Pure response parser (tested): status + JSON body → outcome. */
export function parseRedeem(status: number, body: unknown): RedeemOutcome {
  if (status === 200 && (body as { ok?: boolean })?.ok === true) {
    const credits = Math.max(0, Math.round(Number((body as { credits?: unknown }).credits)));
    if (!Number.isFinite(credits) || credits <= 0) return { ok: false, credits: 0, text: "The service returned no credit amount." };
    return { ok: true, credits, text: `Code accepted — +${credits.toLocaleString()} credits!` };
  }
  const reason = typeof (body as { reason?: unknown })?.reason === "string" ? ((body as { reason: string }).reason as string) : "";
  return { ok: false, credits: 0, text: REASONS[reason] ?? "Code service unavailable — try again later." };
}
