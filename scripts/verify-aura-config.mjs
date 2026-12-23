#!/usr/bin/env node
// Phase 15 gate: the shared AURA config must stay valid and in sync across
// the web backend and the native engine. No network, no side effects.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

const config = readJson('aura-core/aura-config.json');
const native = readJson('aura-engine/app/src/main/assets/aura-config.json');
const backend = readJson('nayra-ai/server/lib/aura/aura-config.json');
const errors = [];

const expect = (cond, msg) => { if (!cond) errors.push(msg); };
expect(config.schemaVersion === 1, 'schemaVersion must be 1');
expect(config.brand.name === 'AURA AI', 'brand.name must be AURA AI');
expect(config.brand.tagline === 'Now Aura in Your Pocket.', 'tagline mismatch');
expect(config.brand.assistant === 'Zoya', 'assistant must be Zoya');
expect(config.brand.creatorOwner === 'Abdurrehman Sir', 'creator/owner mismatch');
expect(config.brand.birthday === '11-05', 'birthday must be 11-05');
expect(config.persona.modes.length === 7, 'exactly 7 Zoya modes required');
expect(new Set(config.persona.modes.map((m) => m.id)).size === 7, 'duplicate mode ids');
expect(config.memory.operations.length === 6, '6 Yaaddasht operations required');
expect(config.tasks.operations.length === 6, '6 task operations required');
expect(config.subscription.policy === 'free', 'owner policy: free for now');
expect(config.subscription.enforcePayment === false, 'payment must NOT be enforced');
expect(config.subscription.preserveSafepay === true, 'Safepay rules must be preserved');
expect(config.owner.enforcement === 'server-side-only', 'owner role must be server-side only');
expect(JSON.stringify(config) === JSON.stringify(native), 'native aura-config.json is out of sync with aura-core/aura-config.json');
expect(JSON.stringify(config) === JSON.stringify(backend), 'backend aura-config.json is out of sync with aura-core/aura-config.json');
const canonical = fs.readFileSync(path.join(root, 'aura-core/aura-config.json'), 'utf8');
expect(canonical === fs.readFileSync(path.join(root, 'aura-engine/app/src/main/assets/aura-config.json'), 'utf8'), 'native asset copy must be byte-identical');
expect(canonical === fs.readFileSync(path.join(root, 'nayra-ai/server/lib/aura/aura-config.json'), 'utf8'), 'backend asset copy must be byte-identical');

// Phase 6: tool catalog must stay in sync and cover 60+ audited tools.
const catalog = readJson('aura-core/tool-catalog.json');
const catalogPaths = [
  'nayra-ai/server/lib/aura/tool-catalog.json',
  'aura-engine/app/src/main/assets/tool-catalog.json',
];
expect(catalog.total >= 60, `tool catalog has only ${catalog.total} tools (need >= 60)`);
expect(Array.isArray(catalog.tools) && catalog.tools.length === catalog.total, 'tool catalog count mismatch');
expect(new Set(catalog.tools.map((t) => t.id)).size === catalog.tools.length, 'duplicate tool ids');
for (const t of catalog.tools) {
  expect(Boolean(t.id && t.function && t.category && t.source && t.status), `incomplete tool entry: ${t.id}`);
  expect(Boolean(t.inputSchema && t.outputSchema && t.errorHandling && t.security), `missing schema/security for ${t.id}`);
}
const canonicalCatalog = fs.readFileSync(path.join(root, 'aura-core/tool-catalog.json'), 'utf8');
for (const rel of catalogPaths) {
  expect(canonicalCatalog === fs.readFileSync(path.join(root, rel), 'utf8'), `${rel} is out of sync`);
}

if (errors.length) {
  console.error('AURA config verification FAILED:');
  for (const e of errors) console.error(' - ' + e);
  process.exit(1);
}
console.log(`AURA config OK: ${config.persona.modes.length} modes, ${config.memory.operations.length} memory ops, ${config.tasks.operations.length} task ops, ${catalog.total} tools, policy=${config.subscription.policy}`);
