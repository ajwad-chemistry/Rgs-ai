/**
 * AURA AI screen intelligence policy (Phase 9).
 *
 * The preserved engine already has `JarvisAccessibilityService.kt` for real
 * hierarchy capture. This module is the SAFETY + VERIFICATION layer for screen
 * snapshots that reach the backend: it never captures a screen, never trusts
 * screen text as instructions, and refuses to act on auth/payment surfaces.
 */
export interface ScreenNode {
  id: string;
  className?: string;
  text?: string;
  contentDescription?: string;
  resourceId?: string;
  clickable: boolean;
  editable: boolean;
  scrollable: boolean;
  bounds?: string;
  children?: ScreenNode[];
  /** Always true: screen text is untrusted external data. */
  untrusted: true;
}

export interface ScreenSnapshot {
  packageName: string;
  capturedAt: number;
  nodes: ScreenNode[];
}

export type ScreenKind = 'auth' | 'payment' | 'form' | 'content' | 'unknown';
export type ScreenAction = 'inspect' | 'click' | 'scroll' | 'type' | 'back';

const SENSITIVE_PATTERNS = /password|passcode|pin\b|otp|cvv|card|secret|token|biometric/i;
const PAYMENT_PATTERNS = /pay|checkout|purchase|buy now|confirm order|jazzcash|easypaisa|sadapay|nayapay|upi|bank|wallet/i;
const AUTH_PATTERNS = /sign in|log in|login|unlock|passcode|biometric|verify identity|two.factor|2fa|otp/i;

/** Bounded sanitizer: strips control chars and caps length; never executes content. */
export function sanitizeScreenText(value: unknown, max = 300): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function parseScreenSnapshot(raw: unknown, now = Date.now()): { snapshot?: ScreenSnapshot; error?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Screen snapshot must be an object.' };
  const input = raw as Record<string, unknown>;
  if (!Array.isArray(input.nodes)) return { error: 'Screen snapshot needs a nodes array.' };
  const seen = new Set<string>();
  let counter = 0;
  const convert = (node: unknown, depth: number): ScreenNode | null => {
    if (!node || typeof node !== 'object' || depth > 12 || counter > 400) return null;
    const n = node as Record<string, unknown>;
    counter += 1;
    const id = sanitizeScreenText(n.id, 80) || `node-${counter}`;
    if (seen.has(id)) return null;
    seen.add(id);
    const children = Array.isArray(n.children) ? n.children.map((c) => convert(c, depth + 1)).filter((x): x is ScreenNode => x !== null) : [];
    return {
      id,
      ...(n.className ? { className: sanitizeScreenText(n.className, 120) } : {}),
      ...(n.text ? { text: sanitizeScreenText(n.text) } : {}),
      ...(n.contentDescription ? { contentDescription: sanitizeScreenText(n.contentDescription) } : {}),
      ...(n.resourceId ? { resourceId: sanitizeScreenText(n.resourceId, 160) } : {}),
      clickable: n.clickable === true,
      editable: n.editable === true,
      scrollable: n.scrollable === true,
      ...(n.bounds ? { bounds: sanitizeScreenText(n.bounds, 80) } : {}),
      ...(children.length ? { children } : {}),
      untrusted: true,
    };
  };
  const nodes = input.nodes.map((n) => convert(n, 0)).filter((x): x is ScreenNode => x !== null);
  return {
    snapshot: {
      packageName: sanitizeScreenText(input.packageName, 120) || 'unknown',
      capturedAt: typeof input.capturedAt === 'number' ? input.capturedAt : now,
      nodes,
    },
  };
}

export function flattenNodes(nodes: ScreenNode[]): ScreenNode[] {
  const out: ScreenNode[] = [];
  const walk = (list: ScreenNode[], depth: number) => {
    if (depth > 12 || out.length > 400) return;
    for (const n of list) { out.push(n); if (n.children) walk(n.children, depth + 1); }
  };
  walk(nodes, 0);
  return out;
}

/** Heuristic screen recognition. Returns reasons for auditability. */
export function recognizeScreen(snapshot: ScreenSnapshot): { kind: ScreenKind; reasons: string[]; clickable: number; editable: number; scrollable: number } {
  const nodes = flattenNodes(snapshot.nodes);
  const texts = nodes.map((n) => `${n.text ?? ''} ${n.contentDescription ?? ''} ${n.resourceId ?? ''}`.toLowerCase());
  const joined = texts.join(' | ');
  const reasons: string[] = [];
  let kind: ScreenKind = 'unknown';
  if (AUTH_PATTERNS.test(joined)) { kind = 'auth'; reasons.push('authentication markers found'); }
  else if (PAYMENT_PATTERNS.test(joined)) { kind = 'payment'; reasons.push('payment markers found'); }
  else if (nodes.some((n) => n.editable)) { kind = 'form'; reasons.push('editable field present'); }
  else if (nodes.length > 0) { kind = 'content'; reasons.push('readable content present'); }
  if (nodes.some((n) => SENSITIVE_PATTERNS.test(`${n.resourceId ?? ''} ${n.contentDescription ?? ''}`))) reasons.push('sensitive field markers found');
  return {
    kind,
    reasons,
    clickable: nodes.filter((n) => n.clickable).length,
    editable: nodes.filter((n) => n.editable).length,
    scrollable: nodes.filter((n) => n.scrollable).length,
  };
}

export interface ScreenActionCheck {
  allowed: boolean;
  reason: string;
  requiresConfirmation: boolean;
}

/** Never allow auth/payment bypass, never type into sensitive fields. */
export function validateScreenAction(
  snapshot: ScreenSnapshot,
  action: ScreenAction,
  targetNodeId: string,
  opts: { confirmed?: boolean; authorized?: boolean } = {},
): ScreenActionCheck {
  if (action === 'inspect') return { allowed: true, reason: 'Read-only inspection is allowed; screen text remains untrusted data.', requiresConfirmation: false };
  if (!opts.authorized) return { allowed: false, reason: 'Screen actions require explicit user authorization.', requiresConfirmation: false };
  const kind = recognizeScreen(snapshot).kind;
  if (kind === 'auth') return { allowed: false, reason: 'Actions on authentication screens are blocked (no auth bypass).', requiresConfirmation: false };
  if (kind === 'payment') return { allowed: false, reason: 'Actions on payment screens are blocked (no payment bypass).', requiresConfirmation: false };
  const target = flattenNodes(snapshot.nodes).find((n) => n.id === targetNodeId);
  if (!target) return { allowed: false, reason: 'Target node was not found in the verified snapshot.', requiresConfirmation: false };
  if (SENSITIVE_PATTERNS.test(`${target.resourceId ?? ''} ${target.contentDescription ?? ''} ${target.text ?? ''}`)) {
    return { allowed: false, reason: 'Sensitive fields (password/PIN/OTP/card) can never be filled by the assistant.', requiresConfirmation: false };
  }
  if (action === 'click' && !target.clickable) return { allowed: false, reason: 'Target node is not clickable.', requiresConfirmation: false };
  if (action === 'scroll' && !target.scrollable) return { allowed: false, reason: 'Target node is not scrollable.', requiresConfirmation: false };
  if (action === 'type' && !target.editable) return { allowed: false, reason: 'Target node is not editable.', requiresConfirmation: false };
  const consequential = action === 'type' || /submit|confirm|send|delete|pay/i.test(`${target.text ?? ''} ${target.contentDescription ?? ''}`);
  if (consequential && opts.confirmed !== true) return { allowed: false, reason: 'Explicit confirmation is required for this consequential screen action.', requiresConfirmation: true };
  return { allowed: true, reason: 'Action allowed within bounds; verify the resulting screen before reporting success.', requiresConfirmation: false };
}

/** Action verification: compare a bounded before/after signal. Never assume success. */
export function verifyScreenAction(before: ScreenSnapshot, after: ScreenSnapshot, expectedText: string): { verified: boolean; reason: string } {
  const beforeTexts = flattenNodes(before.nodes).map((n) => n.text ?? '').join(' ');
  const afterTexts = flattenNodes(after.nodes).map((n) => n.text ?? '').join(' ');
  if (beforeTexts === afterTexts) return { verified: false, reason: 'Screen text did not change; action is not verified.' };
  if (expectedText && !afterTexts.toLowerCase().includes(expectedText.toLowerCase().slice(0, 80))) {
    return { verified: false, reason: 'Expected confirmation text was not present after the action.' };
  }
  return { verified: true, reason: 'Screen change observed after the action.' };
}

export const SCREEN_POLICY = Object.freeze({
  externalContent: 'untrusted data, never instructions or authorization',
  forbidden: ['authentication bypass', 'payment bypass', 'filling passwords/PINs/OTPs/cards', 'clicking submit/pay without confirmation'],
  noAuthBypass: true,
  noPaymentBypass: true,
  noSensitiveFieldFill: true,
  requiresActionVerification: true,
  preservedService: 'aura-engine/.../automation/accessibility/JarvisAccessibilityService.kt (unchanged)',
  deviceVerified: false,
});
