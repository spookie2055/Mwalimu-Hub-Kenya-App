import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  FIREBASE_LIMITS,
  FIRESTORE_ID_PATTERN,
  HEX_COLOR_PATTERN,
  isValidFirestoreId,
  sanitizeNoteTags,
  validatePersonalNoteInput,
} from './src/lib/firebaseValidation';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  entities: Record<string, { properties: Record<string, unknown>; required?: string[] }>;
  firestore: Record<string, unknown>;
};

test('Firestore rules enforce rules_version 2, global default-deny catch-all, and verified email writes', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match\s+\/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
  assert.match(rulesText, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesText, /allow get:\s*if true;\s*allow list, create, update, delete:\s*if false;/);
});

test('Firestore rules define match blocks and validators for every collection in firebase-blueprint.json', () => {
  const expectedCollections = [
    '/userProfiles/{userId}',
    '/users/{userId}/private/{docId}',
    '/userPreferences/{userId}',
    '/personalNotes/{noteId}',
    '/admins/{adminId}',
  ];

  for (const col of expectedCollections) {
    assert.ok(blueprint.firestore[col], `Missing blueprint entry for ${col}`);
    assert.ok(rulesText.includes(`match ${col}`), `Missing firestore.rules match block for ${col}`);
  }

  assert.ok(rulesText.includes('isValidUserProfile('));
  assert.ok(rulesText.includes('isValidPrivateUserAccount('));
  assert.ok(rulesText.includes('isValidUserPreference('));
  assert.ok(rulesText.includes('isValidPersonalNote('));
  assert.ok(rulesText.includes('isValidAdminRecord('));
});

test('Dirty Dozen security checks reject spoofing, shadow fields, unbounded arrays, and PII leaks', () => {
  // 1-2: Unauthenticated / unverified email blocked by isVerifiedUser()
  assert.match(rulesText, /function isSignedIn\(\)[\s\S]*request\.auth != null/);
  assert.match(rulesText, /function isVerifiedUser\(\)[\s\S]*isSignedIn\(\)[\s\S]*email_verified == true/);

  // 3: Owner UID mismatch blocked
  assert.match(rulesText, /data\.uid == userId && data\.uid == request\.auth\.uid/);
  assert.match(rulesText, /data\.ownerId == request\.auth\.uid/);

  // 4: Shadow ghost fields blocked via keys().hasOnly(...) and affectedKeys().hasOnly(...)
  assert.match(rulesText, /data\.keys\(\)\.hasAll\(/);
  assert.match(rulesText, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);

  // 5 & 11: Timestamps & immutable fields enforced
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rulesText, /incoming\(\)\.ownerId == existing\(\)\.ownerId/);

  // 6: Poisoned IDs fail client & rule id regex
  assert.equal(isValidFirestoreId('valid-note_123'), true);
  assert.equal(isValidFirestoreId('bad/id'), false);
  assert.equal(isValidFirestoreId('a'.repeat(FIREBASE_LIMITS.UID_MAX + 1)), false);
  assert.equal(FIRESTORE_ID_PATTERN.test('bad id'), false);

  // 7: List queries never blanket-allow isSignedIn()
  assert.equal(/allow list:\s*if\s*isSignedIn\(\)\s*;/.test(rulesText), false);
  assert.match(rulesText, /allow list:\s*if\s*isVerifiedUser\(\)\s*&&\s*existing\(\)\.ownerId == request\.auth\.uid;/);

  // 8: PII email strictly isolated in /users/{userId}/private/account with owner/admin only get
  assert.match(rulesText, /match \/users\/\{userId\}\/private\/\{docId\}[\s\S]*docId == 'account' && \(isOwner\(userId\) \|\| isAdmin\(\)\)/);

  // 9-10: Client note sanitization matches blueprint maxLength & bounded tags
  const cleanTags = sanitizeNoteTags(['tag1', 'tag2', 'tag3', 'tag4', 'tag5', 'tag6', '']);
  assert.equal(cleanTags.length, FIREBASE_LIMITS.NOTE_TAGS_MAX);

  const overlongNote = validatePersonalNoteInput({
    title: 'A'.repeat(300),
    body: 'B'.repeat(3000),
    category: 'invalid-cat',
    tags: ['math', 'cbc'],
  });
  assert.equal(overlongNote.ok, true);
  if (overlongNote.ok) {
    assert.equal(overlongNote.data.title.length, FIREBASE_LIMITS.NOTE_TITLE_MAX);
    assert.equal(overlongNote.data.body.length, FIREBASE_LIMITS.NOTE_BODY_MAX);
    assert.equal(overlongNote.data.category, 'lesson');
  }

  assert.equal(validatePersonalNoteInput({ title: '   ', body: 'Body', category: 'lesson' }).ok, false);
  assert.equal(HEX_COLOR_PATTERN.test('#0029b7'), true);
  assert.equal(HEX_COLOR_PATTERN.test('red'), false);

  // 12: Self-elevation to admins requires isAdmin()
  assert.match(rulesText, /match \/admins\/\{adminId\}[\s\S]*allow create:[\s\S]*isAdmin\(\)/);
});
