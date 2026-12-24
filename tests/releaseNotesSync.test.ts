import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { getPendingReleasesForUser } from '../server/releaseNotes.ts';
import { CURRENT_RELEASE, RELEASE_ARCHIVE } from '../src/lib/currentRelease.ts';

test('package.json, public/version.json, and CURRENT_RELEASE versions are strictly in sync', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as {
    version: string;
  };
  const manifest = JSON.parse(fs.readFileSync(path.resolve('public/version.json'), 'utf8')) as {
    version: string;
    notes: string;
  };

  assert.equal(pkg.version, CURRENT_RELEASE.version);
  assert.equal(manifest.version, CURRENT_RELEASE.version);
  assert.match(manifest.notes, /popup/i);
  assert.match(manifest.notes, /Exams/i);
  assert.match(manifest.notes, /2026 Term 3/i);
  assert.doesNotMatch(manifest.notes, /friendly blue bird guide/i);
});

test('CURRENT_RELEASE is newest in RELEASE_ARCHIVE and contains no stale parallax copy', () => {
  assert.equal(RELEASE_ARCHIVE[0]?.id, CURRENT_RELEASE.id);
  const currentTs = Date.parse(CURRENT_RELEASE.publishedAt || '');
  for (const old of RELEASE_ARCHIVE.slice(1)) {
    const oldTs = Date.parse(old.publishedAt || '');
    assert.ok(currentTs > oldTs, `Expected ${CURRENT_RELEASE.id} to be newer than ${old.id}`);
  }
  const combinedText = [
    CURRENT_RELEASE.title,
    CURRENT_RELEASE.shortDescription,
    CURRENT_RELEASE.detailedDescription,
    ...CURRENT_RELEASE.newFeatures,
    ...CURRENT_RELEASE.improvements,
    ...CURRENT_RELEASE.bugFixes,
  ].join(' ');
  assert.doesNotMatch(combinedText, /parallax/i);
  assert.match(combinedText, /LUNCH BREAK/i);
  assert.match(combinedText, /8:00 am/i);
});

test('server releaseNotes returns CURRENT_RELEASE as the latest pending update for first-time users', () => {
  const result = getPendingReleasesForUser({
    userId: `test_user_${Date.now()}`,
    role: 'teacher',
    schoolId: 'school_1',
    isPlatformAdmin: false,
  });
  assert.equal(result.pending[0]?.id, CURRENT_RELEASE.id);
  assert.equal(result.pending[0]?.version, CURRENT_RELEASE.version);
});
