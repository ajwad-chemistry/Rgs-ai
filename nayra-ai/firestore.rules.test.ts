import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

test('firestore.rules enforces default-deny safety net and verified email auth', () => {
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
  assert.match(rules, /request\.auth != null && request\.auth\.token\.email_verified == true/);
});

test('every collection in firebase-blueprint.json has a matching rule block and strict validation', () => {
  const paths = Object.keys(blueprint.firestore);
  assert.equal(paths.length, 11);
  for (const collectionPath of paths) {
    const segment = collectionPath.split('/').slice(-2, -1)[0];
    assert.ok(rules.includes(`match /${segment}/`), `Missing match block for ${collectionPath}`);
  }
  assert.match(rules, /isValidUserProfile/);
  assert.match(rules, /personalityNames/);
  assert.match(rules, /data\.personality in \['girlfriend', 'jarvis_pro', 'boyfriend'\]/);
  assert.deepEqual(blueprint.entities.UserProfile.properties.personality.enum, ['girlfriend', 'jarvis_pro', 'boyfriend']);
  assert.deepEqual(blueprint.entities.UserProfile.properties.personalityNames.required, ['girlfriend', 'jarvis_pro', 'boyfriend']);
  assert.match(rules, /isValidProviderConfig/);
  assert.match(rules, /isValidMemoryItem/);
  assert.match(rules, /isValidTaskItem/);
  assert.match(rules, /isValidMacroItem/);
  assert.match(rules, /isValidMissionItem/);
  assert.match(rules, /isValidJournalEntry/);
  assert.match(rules, /isValidLeadItem/);
  assert.match(rules, /isValidRelayItem/);
  assert.match(rules, /isValidChatMessage/);
  assert.match(rules, /isValidPairedDevice/);
});

test('dirty dozen invariants: immutable ownerId/createdAt, terminal mission lock, no blanket list', () => {
  assert.doesNotMatch(rules, /allow list:\s*if\s*isSignedIn\(\)\s*;/);
  assert.match(rules, /existing\(\)\.status == 'running'/);
  assert.match(rules, /incoming\(\)\.ownerId == existing\(\)\.ownerId/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
});

test('all Firestore subcollection list queries scope by ownerId == uid to satisfy security rules', () => {
  const syncSrc = fs.readFileSync('src/firestoreSync.ts', 'utf8');
  const queryMatches = syncSrc.match(/query\(collection\(db,\s*'users',\s*uid,\s*'[^']+'\)[^)]*\)/g) || [];
  assert.equal(queryMatches.length, 7);
  for (const q of queryMatches) {
    assert.match(q, /where\('ownerId',\s*'==',\s*uid\)/, `Missing ownerId filter in query: ${q}`);
  }
});
