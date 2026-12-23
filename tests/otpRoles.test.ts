import assert from 'node:assert/strict';
import test from 'node:test';
import { getEmailOtpRoleLabel, isEligibleForEmailOtpReset } from '../src/lib/otpAuth';

test('Email OTP allowed for Platform Admin, Head Teacher, DOS, Manager, Director, Principal, and Deputy Head', () => {
  // Platform Admin
  assert.equal(
    getEmailOtpRoleLabel({ id: 'pa-1', username: 'superadmin', role: 'admin', school_id: null }),
    'Platform Admin'
  );
  assert.equal(
    isEligibleForEmailOtpReset({ id: 'pa-1', username: 'superadmin', role: 'admin', school_id: null }),
    true
  );

  // Head Teacher / School Admin
  assert.equal(
    getEmailOtpRoleLabel({ id: 'ht-1', username: 'head.m', role: 'admin', school_id: 'sch-1' }),
    'Head Teacher'
  );
  assert.equal(
    isEligibleForEmailOtpReset({ id: 'ht-2', username: 'ht.m', role: 'teacher', trole: 'head', school_id: 'sch-1' }),
    true
  );

  // DOS via trole
  assert.equal(
    getEmailOtpRoleLabel({ id: 'dos-1', username: 'dos.k', role: 'teacher', trole: 'dos', school_id: 'sch-1' }),
    'DOS'
  );

  // DOS via school/settings assignment
  assert.equal(
    getEmailOtpRoleLabel(
      { id: 't-dos', username: 'wanjiku.dos', role: 'teacher', trole: 'subject', school_id: 'sch-1' },
      { schoolSettingsBody: { dos: 't-dos' } }
    ),
    'DOS'
  );
  assert.equal(
    isEligibleForEmailOtpReset(
      { id: 't-dos2', username: 'kamau.dos', role: 'teacher', trole: 'class', school_id: 'sch-1' },
      { schoolSettingsBody: { dosIds: ['kamau.dos'] } }
    ),
    true
  );

  // Manager & Director via staff_contacts/main roles map
  assert.equal(
    getEmailOtpRoleLabel(
      { id: 'mgr-1', username: 'manager.a', role: 'teacher', trole: 'subject', school_id: 'sch-1' },
      { staffContactsRoles: { 'mgr-1': { category: 'manager', label: 'School Manager' } } }
    ),
    'School Manager'
  );
  assert.equal(
    getEmailOtpRoleLabel(
      { id: 'dir-1', username: 'director.a', role: 'teacher', trole: 'subject', school_id: 'sch-1' },
      { staffContactsRoles: { 'dir-1': { category: 'director', label: 'Director' } } }
    ),
    'Director'
  );

  // Principal & Deputy Head via title / label
  assert.equal(
    isEligibleForEmailOtpReset(
      { id: 'dep-1', username: 'deputy.a', role: 'teacher', trole: 'subject', school_id: 'sch-1' },
      { staffContactsRoles: { 'dep-1': { category: 'other', label: 'Deputy Head Teacher' } } }
    ),
    true
  );
  assert.equal(
    isEligibleForEmailOtpReset({
      id: 'prin-1',
      username: 'principal.a',
      role: 'teacher',
      position: 'Principal',
      school_id: 'sch-1',
    }),
    true
  );
});

test('Email OTP blocked for Learners, regular Teachers, and non-leadership staff', () => {
  // Learners can never self-reset even if a stray label/setting exists
  assert.equal(
    isEligibleForEmailOtpReset(
      { id: 'st-1', username: 'adm101', role: 'student', school_id: 'sch-1' },
      {
        schoolSettingsBody: { dos: 'st-1' },
        staffContactsRoles: { 'st-1': { category: 'director', label: 'Director' } },
      }
    ),
    false
  );

  // Regular subject teacher
  assert.equal(
    isEligibleForEmailOtpReset({
      id: 't-1',
      username: 'njeri.m',
      role: 'teacher',
      trole: 'subject',
      school_id: 'sch-1',
    }),
    false
  );

  // Class teacher (not DOS / Head / Manager / Director)
  assert.equal(
    isEligibleForEmailOtpReset({
      id: 't-2',
      username: 'otieno.c',
      role: 'teacher',
      trole: 'class',
      school_id: 'sch-1',
    }),
    false
  );

  // Non-leadership staff (secretary, accountant, security, other)
  for (const category of ['secretary', 'accountant', 'security', 'other']) {
    assert.equal(
      isEligibleForEmailOtpReset(
        { id: `staff-${category}`, username: category, role: 'teacher', school_id: 'sch-1' },
        { staffContactsRoles: { [`staff-${category}`]: { category } } }
      ),
      false,
      `Expected ${category} to be blocked from Email OTP self-reset`
    );
  }
});
