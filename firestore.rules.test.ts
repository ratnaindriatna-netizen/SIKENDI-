import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const specPath = path.resolve(process.cwd(), 'security_spec.md');

const rules = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  entities: Record<string, { required?: string[]; properties: Record<string, { maxLength?: number }> }>;
  firestore: Record<string, { schema: { $ref: string }; description: string }>;
};

test('Phase 0-6: security_spec.md, firebase-blueprint.json, and firestore.rules exist and cover every blueprint collection', () => {
  assert.ok(fs.existsSync(specPath), 'security_spec.md must exist');
  assert.ok(rules.includes("rules_version = '2';"), 'Rules must use rules_version 2');
  assert.ok(
    rules.includes('match /{document=**} {\n      allow read, write: if false;\n    }'),
    'Default-deny global safety net must be present'
  );

  const expectedCollections = [
    '/admins/{userId}',
    '/portal_accounts/{accountId}',
    '/staff_directory/{userId}',
    '/portal_units/{unitId}',
    '/portal_documents/{docId}',
  ];
  for (const col of expectedCollections) {
    assert.ok(blueprint.firestore[col], `Blueprint missing collection ${col}`);
    assert.ok(rules.includes(`match ${col}`), `firestore.rules missing match block for ${col}`);
  }
});

test('Dirty Dozen #1-#5: blocks unauthenticated access, unverified email spoofing, PII cross-user reads, self-admin, and role escalation', () => {
  assert.equal(rules.includes('allow read: if true'), false, 'No open reads allowed');
  assert.equal(rules.includes('allow write: if true'), false, 'No open writes allowed');
  assert.equal(rules.includes('allow read: if isSignedIn()'), false, 'No blanket isSignedIn() reads');
  assert.equal(rules.includes('allow list: if isSignedIn()'), false, 'No blanket isSignedIn() list queries');
  assert.ok(rules.includes('request.auth.token.email_verified == true'), 'Email verification must be strictly enforced');
  assert.ok(
    rules.includes("verifiedEmailLower() == 'ratna.indriatna@gmail.com'"),
    'Bootstrapped admin check must require verified email'
  );
  assert.ok(
    rules.includes('existing().email.lower() == verifiedEmailLower() || isAdmin()'),
    'portal_accounts PII must be isolated to owner email or admin'
  );
  assert.ok(
    rules.includes('get(acctPath).data.role == data.role'),
    'staff_directory must verify role against Admin-approved portal_accounts to prevent role escalation'
  );
});

test('Dirty Dozen #6-#12: enforces strict hasOnly keys, ID regex, size bounds, immutable fields, server timestamps, terminal state locking, and array bounds', () => {
  assert.ok(rules.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"), 'ID poisoning regex guard required');
  assert.ok(rules.includes('data.keys().hasAll('), 'Create must validate required keys');
  assert.ok(rules.includes('data.keys().hasOnly('), 'Create must block shadow fields');
  assert.ok(rules.includes('affectedKeys().hasOnly('), 'Update must enforce action-based affectedKeys allowlists');
  assert.ok(rules.includes('incoming().createdAt == request.time'), 'Create timestamp must equal request.time');
  assert.ok(rules.includes('incoming().updatedAt == request.time'), 'Update timestamp must equal request.time');
  assert.ok(rules.includes('incoming().createdAt == existing().createdAt'), 'createdAt must be immutable');
  assert.ok(rules.includes('incoming().ownerUid == existing().ownerUid'), 'ownerUid must be immutable');
  assert.ok(rules.includes("existing().stage != 'archived'"), 'Archived terminal state must be locked for non-admins');
  assert.ok(rules.includes('isNonTerminalContributorStage(incoming().stage)'), 'Non-admin contributors must not self-release or self-archive');
  assert.ok(rules.includes('listVal.size() <= maxItems'), 'Arrays must enforce strict upper bounds');
  assert.equal(rules.includes('password'), false, 'Firestore rules/schema must never accept password fields');
});
