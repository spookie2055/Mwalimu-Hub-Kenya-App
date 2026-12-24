import assert from 'node:assert/strict';
import test from 'node:test';
import { formatSubjectRoleLabel, resolveTeacherRoleLabel } from '../src/lib/teacherRoleLabel.ts';
import type { UserProfile } from '../src/types/app.ts';

test('formatSubjectRoleLabel converts subject codes and names to role labels', () => {
  assert.equal(formatSubjectRoleLabel('Mathematics'), 'Mathematics Teacher');
  assert.equal(formatSubjectRoleLabel('English Teacher'), 'English Teacher');
  assert.equal(formatSubjectRoleLabel('General'), 'Subject Teacher');
  assert.equal(formatSubjectRoleLabel(''), 'School Teacher');
});

test('formatSubjectRoleLabel normalizes legacy facilitator text and ignores emails', () => {
  assert.equal(
    formatSubjectRoleLabel('Mathematics', 'Mathematics facilitator'),
    'Mathematics Teacher'
  );
  assert.equal(
    formatSubjectRoleLabel('Mathematics', 'jane.doe@school.ac.ke'),
    'Mathematics Teacher'
  );
  assert.equal(
    formatSubjectRoleLabel('Mathematics', 'facilitator'),
    'Mathematics Teacher'
  );
});

test('resolveTeacherRoleLabel never leaks personal teacher names or emails', () => {
  const teacher: UserProfile = {
    id: 'u1',
    username: 'jdoe',
    name: 'Jane Official Name',
    role: 'teacher',
    trole: 'class',
    cgrade: '6',
    assign: {},
    school_id: 's1',
    must_change: false,
    photo: null,
    learner_id: null,
  };
  const label = resolveTeacherRoleLabel(teacher);
  assert.equal(label.includes('Jane'), false);
  assert.equal(label.includes('Official'), false);
  assert.equal(label.toLowerCase().includes('facilitator'), false);
  assert.equal(label, 'Grade 6 Class Teacher');

  const head: UserProfile = { ...teacher, role: 'admin', name: 'Mr Principal Secret' };
  assert.equal(resolveTeacherRoleLabel(head), 'Head Teacher');
});
