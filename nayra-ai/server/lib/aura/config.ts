/**
 * AURA AI shared configuration loader.
 *
 * The canonical file is `aura-core/aura-config.json` at the repository root.
 * Byte-identical copies live next to each consumer so a standalone deployment
 * of `nayra-ai/` or a Gradle build of `aura-engine/` still works:
 *   - nayra-ai/server/lib/aura/aura-config.json
 *   - aura-engine/app/src/main/assets/aura-config.json
 * `scripts/verify-aura-config.mjs` enforces that all three stay in sync.
 *
 * This module is read-only: nothing here mutates user data or API contracts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface AuraModeDefinition {
  id: string;
  label: string;
  style: string;
}

export interface AuraConfig {
  schemaVersion: number;
  brand: {
    name: string;
    previousName: string;
    tagline: string;
    assistant: string;
    creatorOwner: string;
    birthday: string;
    birthdayDisplay: string;
  };
  persona: {
    id: string;
    displayName: string;
    traits: string[];
    defaultLanguage: string;
    supportedLanguages: string[];
    modes: AuraModeDefinition[];
  };
  owner: {
    role: string;
    enforcement: string;
    trustedSources: string[];
    neverTrust: string[];
    confirmationRequired: string[];
  };
  subscription: {
    policy: string;
    ownerNote: string;
    enforcePayment: boolean;
    activation: string;
    oneUidPerAccount: boolean;
    preserveSafepay: boolean;
    archivedPlanRulesPreserved: boolean;
    archivedSpec: string;
  };
  engine: {
    source: string;
    role: string;
    ui: string;
    bridge: string;
    applicationId: string;
    nativeNamespace: string;
    integration: string;
  };
  preserve: string[];
  limits: {
    toolTimeoutMs: number;
    toolMaxRetries: number;
    brainMaxSteps: number;
    brainMaxWallMs: number;
    maxMemoryItems: number;
    maxTaskHistory: number;
    maxAuditEntries: number;
  };
  voice: {
    wakeWord: string;
    wakeWordRequiresConsent: boolean;
    manualMicAlwaysAvailable: boolean;
    bargeIn: boolean;
    languages: string[];
    hybrid: string;
    echoCancellation: string;
  };
  memory: {
    name: string;
    operations: string[];
    shortTermLimit: number;
    longTermLimit: number;
    secretPolicy: string;
    userControl: string[];
  };
  tasks: {
    operations: string[];
    doSilently: string;
  };
  security: {
    apiKeyStorage: string;
    rbac: string;
    rateLimitPerMinute: number;
    auditLog: string;
    network: string;
    externalContent: string;
  };
}

const here = path.dirname(fileURLToPath(import.meta.url));

/** Load and validate the shared config. Throws on malformed data. */
export function loadAuraConfig(filePath = path.join(here, 'aura-config.json')): AuraConfig {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as AuraConfig;
  if (raw.schemaVersion !== 1) throw new Error('Unsupported AURA config schemaVersion');
  if (raw.brand?.assistant !== 'Zoya') throw new Error('AURA config: assistant identity mismatch');
  if (!Array.isArray(raw.persona?.modes) || raw.persona.modes.length !== 7) {
    throw new Error('AURA config: exactly 7 Zoya modes are required');
  }
  if (raw.owner?.enforcement !== 'server-side-only') throw new Error('AURA config: owner role must be server-side only');
  if (raw.subscription?.enforcePayment !== false) throw new Error('AURA config: payment must not be enforced in free policy');
  return raw;
}

export const AURA_CONFIG: AuraConfig = loadAuraConfig();

export const AURA_BRAND = AURA_CONFIG.brand;
export const AURA_LIMITS = AURA_CONFIG.limits;
export const AURA_MODES: readonly AuraModeDefinition[] = Object.freeze(
  AURA_CONFIG.persona.modes.map((m) => Object.freeze({ ...m })),
);
export const AURA_MODE_IDS: readonly string[] = Object.freeze(AURA_MODES.map((m) => m.id));
