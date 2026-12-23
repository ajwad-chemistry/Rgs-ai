#!/usr/bin/env node
/**
 * AURA AI Phase 15 static regression gate.
 *
 * Runs in CI without an APK, Android SDK, provider keys or database
 * credentials. It checks preserved identifiers, branding, configs, tool
 * catalog, reports, additive routes and the manual-only APK gate.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, p))).digest('hex');
const checks = [];
const check = (label, fn) => { fn(); checks.push(label); };

check('3 AURA config copies are byte-identical', () => {
  const canonical = sha('aura-core/aura-config.json');
  assert.equal(sha('nayra-ai/server/lib/aura/aura-config.json'), canonical);
  assert.equal(sha('aura-engine/app/src/main/assets/aura-config.json'), canonical);
});

check('brand, Zoya, owner, 7 modes, free policy and server-side owner gate', () => {
  const c = json('aura-core/aura-config.json');
  assert.equal(c.brand.name, 'AURA AI');
  assert.equal(c.brand.tagline, 'Now Aura in Your Pocket.');
  assert.equal(c.brand.assistant, 'Zoya');
  assert.equal(c.brand.creatorOwner, 'Abdurrehman Sir');
  assert.equal(c.brand.birthday, '11-05');
  assert.equal(c.persona.modes.length, 7);
  assert.equal(c.memory.operations.length, 6);
  assert.equal(c.tasks.operations.length, 6);
  assert.equal(c.voice.wakeWord, 'Hey Zoya');
  assert.equal(c.subscription.policy, 'free');
  assert.equal(c.subscription.enforcePayment, false);
  assert.equal(c.subscription.preserveSafepay, true);
  assert.match(c.owner.enforcement, /server/i);
  assert.ok(c.owner.neverTrust.length >= 3);
});

check('91-tool catalog is synced and preserves the 60+ tool inventory', () => {
  const canonical = sha('aura-core/tool-catalog.json');
  assert.equal(sha('nayra-ai/server/lib/aura/tool-catalog.json'), canonical);
  assert.equal(sha('aura-engine/app/src/main/assets/tool-catalog.json'), canonical);
  const catalog = json('aura-core/tool-catalog.json');
  assert.ok(catalog.total >= 60, 'at least 60 tools');
  assert.equal(catalog.total, 91);
  assert.equal(catalog.tools.length, 91);
  assert.equal(catalog.activeBackend + catalog.nativeArchived + catalog.disabledByPolicy, 91);
  assert.equal(catalog.activeBackend, 20);
  assert.equal(catalog.nativeArchived, 66);
  assert.equal(catalog.disabledByPolicy, 5);
  assert.ok(fs.statSync(path.join(ROOT, 'AURA-AI-TOOL-INVENTORY.md')).size > 1000);
});

check('web UI keeps AURA branding + legacy NAYRA_* globals', () => {
  const html = read('nayra-ai/index.html');
  for (const needle of ['AURA AI', 'Now Aura in Your Pocket.', 'Zoya']) assert.ok(html.includes(needle), needle);
  assert.match(html, /hey zoya/i, 'wake phrase preserved');
  assert.ok((html.match(/NAYRA_/g) || []).length >= 30, 'legacy window.NAYRA_* globals preserved');
  const shim = read('nayra-ai/public/nayra-config.js');
  assert.ok(shim.includes('AURA_BRAND'));
  assert.ok(shim.includes('AURA_VOICE'));
  assert.ok(shim.includes('NAYRA_'));
});

check('both native trees keep applicationId / namespace and AURA strings', () => {
  const wrapper = read('android/app/build.gradle.kts');
  assert.ok(wrapper.includes('applicationId = "ai.nayra.app"'));
  assert.ok(wrapper.includes('namespace = "ai.nayra.app"'));
  const engine = read('aura-engine/app/build.gradle.kts');
  assert.ok(engine.includes('applicationId = "com.jarvis.assistant"'));
  assert.ok(engine.includes('namespace = "com.jarvis.assistant"'));
  for (const strings of ['android/app/src/main/res/values/strings.xml', 'aura-engine/app/src/main/res/values/strings.xml']) {
    const s = read(strings);
    for (const needle of ['AURA AI', 'Now Aura in Your Pocket.', 'Zoya', 'Abdurrehman Sir']) assert.ok(s.includes(needle), `${strings}: ${needle}`);
  }
});

check('WebView wrapper keeps visible settings, native voice bridge and AURA shims', () => {
  const main = read('android/app/src/main/java/ai/nayra/app/MainActivity.kt');
  for (const needle of ['SETTINGS', 'NAYRA_NATIVE', 'NAYRA_BACKEND_READY', 'AURA_BRAND', 'AURA_VOICE']) assert.ok(main.includes(needle), needle);
});

check('existing Express API, DB, admin, subscriptions and auth surfaces preserved', () => {
  const server = read('nayra-ai/server.ts');
  for (const needle of ['/api/maya/', '/api/assistant/', '/api/providers/', '/api/agent/', '/api/mcp', '/api/admin/overview', '/ws/bridge', 'maya-store.json', 'admin_roles']) {
    assert.ok(server.includes(needle), needle);
  }
  const store = json('nayra-ai/data/maya-store.json');
  for (const key of ['agentJobs', 'chatHistory', 'devicesByUid', 'geminiActiveSlot', 'journal', 'leads', 'macros', 'memories', 'missions', 'profile', 'providerPrefs', 'relay', 'tasks', 'usage']) {
    assert.ok(Object.prototype.hasOwnProperty.call(store, key), `store key ${key}`);
  }
  assert.equal(Object.keys(store).length >= 14, true);
});

check('all AURA backend modules and native parity objects exist', () => {
  for (const file of ['config', 'persona', 'memory', 'audit', 'tasks', 'tools', 'brain', 'voice', 'screen', 'proactive', 'study', 'security', 'admin', 'performance', 'http', 'index']) {
    assert.ok(exists(`nayra-ai/server/lib/aura/${file}.ts`), file);
  }
  for (const file of ['AuraConfig.kt', 'ZoyaPersona.kt', 'AuraPromptComposer.kt', 'AuraToolRegistry.kt', 'AuraBrain.kt', 'AuraVoice.kt', 'AuraScreenGuard.kt', 'AuraProactive.kt', 'AuraStudyGuard.kt', 'AuraSecurity.kt', 'AuraPerformance.kt']) {
    assert.ok(exists(`aura-engine/app/src/main/java/com/jarvis/assistant/aura/${file}`), file);
  }
});

check('AURA HTTP surface is additive and >= 50 routes', () => {
  const http = read('nayra-ai/server/lib/aura/http.ts');
  const routes = (http.match(/app\.(?:get|post|patch|delete)\('\/api\/aura/g) || []).length;
  assert.ok(routes >= 50, `expected >=50 AURA routes, got ${routes}`);
  assert.ok(http.includes("app.use('/api/aura'"));
  assert.ok(!/app\.delete\('\/api\/maya/.test(http), 'legacy routes not removed by AURA http.ts');
});

check('phase reports 0–16 delivered; final report, inventory and rollback docs exist', () => {
  const reports = [
    'AURA-AI-PHASE0-AUDIT.md', 'AURA-AI-ARCHITECTURE.md', 'AURA-AI-BRANDING-REPORT.md',
    'AURA-AI-ZOYA-REPORT.md', 'AURA-AI-MEMORY-REPORT.md', 'AURA-AI-TASK-REPORT.md',
    'AURA-AI-TOOL-INVENTORY.md', 'AURA-AI-BRAIN-REPORT.md', 'AURA-AI-VOICE-REPORT.md',
    'AURA-AI-SCREEN-REPORT.md', 'AURA-AI-PROACTIVE-STUDY-REPORT.md',
    'AURA-AI-BACKEND-SECURITY-REPORT.md', 'AURA-AI-ADMIN-REPORT.md',
    'AURA-AI-PERFORMANCE-REPORT.md', 'AURA-AI-PHASE-REPORT.md',
    'AURA-AI-MODIFIED-FILE-INVENTORY.md', 'AURA-AI-FINAL-REPORT.md',
    'AURA-AI-DROIDPOD-IMPLANT-PLAN.md', 'AURA-AI-DROIDPOD-IMPLANT-REPORT.md',
    'AURA-AI-PHASE16-REPORT.md', 'AURA-AI-IRISX-IMPLANT-PLAN.md',
  ];
  for (const report of reports) assert.ok(exists(report) && fs.statSync(path.join(ROOT, report)).size > 200, report);
  const phase = read('AURA-AI-PHASE-REPORT.md');
  for (let p = 0; p <= 16; p++) {
    const row = phase.split('\n').find((line) => line.startsWith(`| ${p} |`));
    assert.ok(row, `phase ${p} row`);
    assert.ok(!row.includes('⏸'), `phase ${p} still pending`);
  }
  assert.ok(phase.includes('debug APK built and delivered after owner'));
  const final = read('AURA-AI-FINAL-REPORT.md');
  assert.match(final, /[Rr]ollback/);
  assert.match(final, /[Kk]nown limitations/);
});

check('DroidPod v0.8.1 contract extraction is synced, disabled and license-attributed', () => {
  const canonical = sha('aura-core/droidpod-tools.json');
  assert.equal(sha('nayra-ai/server/lib/aura/droidpod-tools.json'), canonical);
  assert.equal(sha('aura-engine/app/src/main/assets/droidpod-tools.json'), canonical);
  const d = json('aura-core/droidpod-tools.json');
  assert.equal(d.toolCount, 22);
  assert.equal(d.tools.length, 22);
  assert.equal(d.runtimeEnabled, false);
  assert.equal(d.deviceVerified, false);
  assert.equal(d.defaultNetworkMode, 'tailnet-only');
  assert.equal(d.policy.publicFunnelAllowed, false);
  assert.equal(d.policy.agentUpdates, false);
  assert.equal(d.policy.arbitraryScripts, false);
  assert.equal(d.policy.notificationWebhook, false);
  assert.equal(d.policy.authPaymentBypass, false);
  assert.equal(d.policy.sensitiveFieldFill, false);
  assert.ok(d.tools.every((t) => t.auraStatus === 'disabled-by-policy'));
  assert.ok(d.protectedApps.exact.length >= 50);
  assert.match(d.license, /MIT/);
  assert.match(d.attribution, /HyunSeob/);
  assert.ok(exists('scripts/generate-droidpod-contract.py'));
  assert.ok(exists('nayra-ai/server/lib/aura/droidpod.ts'));
  assert.ok(exists('aura-engine/app/src/main/java/com/jarvis/assistant/aura/AuraDroidPodGuard.kt'));
});

check('no APK build on push; no payment gate; CI regression gate present', () => {
  const apk = read('.github/workflows/build-apk.yml');
  assert.ok(apk.includes('workflow_dispatch'));
  assert.ok(apk.includes("confirm_build == 'BUILD'"));
  assert.ok(!/^\s*push:/m.test(apk), 'build-apk.yml must not run on push');
  const validate = read('.github/workflows/validate-aura.yml');
  assert.ok(validate.includes('node scripts/verify-aura-regression.mjs'));
  assert.ok(validate.includes('npm run lint') && validate.includes('npm test') && validate.includes('npm run build'));
  const config = read('aura-core/aura-config.json');
  assert.ok(!/"enforcePayment"\s*:\s*true/.test(config));
  assert.ok(config.includes('"policy": "free"'));
});

console.log(`AURA regression OK: ${checks.length} static gates passed`);
for (const label of checks) console.log(`  ✓ ${label}`);
