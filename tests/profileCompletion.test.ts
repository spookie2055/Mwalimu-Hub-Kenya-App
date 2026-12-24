import assert from 'node:assert/strict';
import test from 'node:test';
import { computeProfileCompletion } from '../src/lib/profileCompletion';
import type { UserProfile } from '../src/types/app';

const baseTeacher: UserProfile = {
  id: 't1',
  username: 'heskey',
  name: 'Heskey',
  role: 'teacher',
  assign: null,
  must_change: false,
  school_id: 's1',
  photo: null,
  trole: 'class',
  cgrade: 'Grade 9',
  learner_id: null,
  tsc: null,
};

const baseStudent: UserProfile = {
  id: 'st1',
  username: 'amina',
  name: 'Amina Ali',
  role: 'student',
  assign: null,
  must_change: false,
  school_id: 's1',
  photo: null,
  trole: null,
  cgrade: 'Grade 7',
  learner_id: 'l1',
  tsc: null,
};

test('staff profile completion counts 5 individual required fields (20% each)', () => {
  // Base teacher has fullName + roleDetail = 2/5 = 40%
  const initial = computeProfileCompletion({ profile: baseTeacher });
  assert.equal(initial.checks.length, 5);
  assert.equal(initial.pct, 40);
  assert.equal(initial.completed, false);

  // Add phone via userMeta.mh_profile => 3/5 = 60%
  const withPhone = computeProfileCompletion({
    profile: baseTeacher,
    userMeta: { mh_profile: { phone: '0712345678' } },
  });
  assert.equal(withPhone.pct, 60);

  // Add email => 4/5 = 80%
  const withEmail = computeProfileCompletion({
    profile: baseTeacher,
    userMeta: { mh_profile: { phone: '0712345678', email: 'heskey@ryal.ac.ke' } },
  });
  assert.equal(withEmail.pct, 80);

  // Add photo flag => 5/5 = 100% (TSC optional so non-TSC staff can reach 100%)
  const complete = computeProfileCompletion({
    profile: baseTeacher,
    userMeta: {
      mh_profile: {
        phone: '0712345678',
        email: 'heskey@ryal.ac.ke',
        hasPhoto: true,
      },
    },
  });
  assert.equal(complete.pct, 100);
  assert.equal(complete.completed, true);
  assert.deepEqual(complete.remainingSections, []);
});

test('student profile completion counts 6 individual required fields', () => {
  // Base student has roleDetail (Grade 7) = 1/6 = 17%
  const initial = computeProfileCompletion({ profile: baseStudent });
  assert.equal(initial.checks.length, 6);
  assert.equal(initial.pct, 17);

  // 3/6 = 50%
  const half = computeProfileCompletion({
    profile: baseStudent,
    userMeta: {
      mh_profile: {
        phone: '0722000111',
        county: 'Kiambu',
      },
    },
  });
  assert.equal(half.pct, 50);

  // 6/6 = 100%
  const full = computeProfileCompletion({
    profile: baseStudent,
    userMeta: {
      mh_profile: {
        phone: '0722000111',
        county: 'Kiambu',
        roleDetail: 'Grade 7',
        guardianName: 'Ali Hassan',
        kemisCode: 'KE-10293',
        upiOrTsc: 'UPI-55210',
      },
    },
  });
  assert.equal(full.pct, 100);
  assert.equal(full.completed, true);
});
