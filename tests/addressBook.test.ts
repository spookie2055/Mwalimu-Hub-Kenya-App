import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAddressBookEntry,
  cleanEmailValue,
  getStaffContactField,
} from '../src/lib/addressBook';

test('cleanEmailValue strips placeholder mwalimuhub.app addresses and normalizes valid emails', () => {
  assert.equal(cleanEmailValue('Teacher@School.AC.KE '), 'teacher@school.ac.ke');
  assert.equal(cleanEmailValue('u123@mwalimuhub.app'), '');
  assert.equal(cleanEmailValue('not-an-email'), '');
  assert.equal(cleanEmailValue(''), '');
});

test('buildAddressBookEntry captures phone, email, TSC, county, roleDetail, emergency contact, and photo', () => {
  const entry = buildAddressBookEntry({
    id: 'uid-1',
    username: 'heskey.h',
    name: 'Heskey Hamstring',
    kind: 'staff',
    role: 'admin',
    phone: '0712 345 678',
    email: 'Heskey@School.ac.ke',
    tsc: 'TSC-123456',
    county: 'Kiambu',
    roleDetail: 'Head Teacher',
    emergencyContact: 'Jane 0722 000 111',
    photo: 'data:image/webp;base64,AAA=',
  });

  assert.equal(entry.id, 'uid-1');
  assert.equal(entry.kind, 'staff');
  assert.equal(entry.phone, '0712 345 678');
  assert.equal(entry.email, 'heskey@school.ac.ke');
  assert.equal(entry.tsc, 'TSC-123456');
  assert.equal(entry.county, 'Kiambu');
  assert.equal(entry.roleDetail, 'Head Teacher');
  assert.equal(entry.emergencyContact, 'Jane 0722 000 111');
  assert.equal(entry.photo, 'data:image/webp;base64,AAA=');
});

test('getStaffContactField resolves phones, emails, tscs, and counties by id or username', () => {
  const docs = [
    {
      school: 'sch-1',
      path: 'staff_contacts/main',
      coll: 'staff_contacts',
      body: {
        phones: { 'u-1': '0712000111' },
        emails: { 'teacher.a': 'teacher.a@school.ac.ke' },
        tscs: { 'u-1': 'TSC-998877' },
        counties: { 'u-1': 'Nakuru' },
      },
    },
  ];

  assert.equal(getStaffContactField(docs, 'phones', 'u-1', 'teacher.a'), '0712000111');
  assert.equal(
    getStaffContactField(docs, 'emails', 'u-1', 'teacher.a'),
    'teacher.a@school.ac.ke'
  );
  assert.equal(getStaffContactField(docs, 'tscs', 'u-1', 'teacher.a'), 'TSC-998877');
  assert.equal(getStaffContactField(docs, 'counties', 'u-1', 'teacher.a'), 'Nakuru');
});
