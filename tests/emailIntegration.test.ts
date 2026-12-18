import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  SUPPORT_CATEGORY_OPTIONS,
  SUPPORT_DEPARTMENT_OPTIONS,
  TICKET_PRIORITY_META,
  TICKET_STATUS_META,
  buildComplaintReferenceLabel,
  isEmailOtpAuthRateLimit,
  isSecurityOtpEmailItem,
} from '../src/lib/emailService';
import { buildParentPortalUrl } from '../src/lib/portalSync';

test('Email service constants align with live Supabase support-ticket schema', () => {
  const categories = SUPPORT_CATEGORY_OPTIONS.map((c) => c.value);
  assert.deepEqual(categories, [
    'account',
    'technical',
    'billing',
    'security',
    'general',
    'complaint',
  ]);

  const departments = SUPPORT_DEPARTMENT_OPTIONS.map((d) => d.value);
  assert.deepEqual(departments, [
    'technical',
    'customer_service',
    'complaints',
    'general',
  ]);

  assert.deepEqual(Object.keys(TICKET_PRIORITY_META), [
    'NORMAL',
    'IMPORTANT',
    'URGENT',
    'CRITICAL',
  ]);

  assert.deepEqual(Object.keys(TICKET_STATUS_META), [
    'OPEN',
    'ACKNOWLEDGED',
    'IN_PROGRESS',
    'WAITING_FOR_USER',
    'RESOLVED',
    'CLOSED',
  ]);

  assert.equal(buildComplaintReferenceLabel('MH-SUP-000042'), 'MH-SUP-000042');
  assert.equal(buildComplaintReferenceLabel(''), 'Pending reference');
});

test('Security OTP protection identifies OTP/verification emails and auth rate-limits', () => {
  assert.equal(
    isSecurityOtpEmailItem({
      template_key: 'auth_otp',
      subject: 'Your verification code',
      sender_alias: 'noreply',
    }),
    true
  );
  assert.equal(
    isSecurityOtpEmailItem({
      template_key: 'password_reset',
      subject: 'Reset your password',
      sender_alias: 'noreply',
    }),
    true
  );
  assert.equal(
    isSecurityOtpEmailItem({
      template_key: 'support_ack',
      subject: 'Ticket MH-SUP-000010 received',
      sender_alias: 'supportdesk',
    }),
    false
  );

  assert.equal(isEmailOtpAuthRateLimit('Email rate limit exceeded'), true);
  assert.equal(isEmailOtpAuthRateLimit('For security purposes, you can only request this after 45 seconds'), true);
  assert.equal(isEmailOtpAuthRateLimit('Invalid token'), false);
});

test('Parent results view link contains zero learner marks or scores', () => {
  const url = buildParentPortalUrl('school-123', 'exam-456', 'Term 2 Opener', 'term-2-opener');
  assert.equal(/mark|score|grade|total|points/i.test(url), false);
});

test('Static security audit: zero secrets, zero raw SMTP credentials, and strict admin/OTP guards', () => {
  const root = process.cwd();
  const srcFiles = execSync('find src -type f', { cwd: root, encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean);

  for (const file of srcFiles) {
    const content = fs.readFileSync(path.join(root, file), 'utf8');
    assert.equal(
      /sb_secret_|SMTP_PASSWORD|RESEND_API_KEY|SUPABASE_SERVICE_ROLE_KEY/i.test(content),
      false,
      `Sensitive credential or secret variable found in ${file}`
    );
  }

  // Ensure emailService never passes Authorization header manually
  const emailSvcSrc = fs.readFileSync(path.join(root, 'src/lib/emailService.ts'), 'utf8');
  assert.equal(/Authorization['"\s]*:|Bearer\s+/i.test(emailSvcSrc), false);
  assert.equal(emailSvcSrc.includes('supabase.functions.invoke'), true);

  // Ensure RoleRouter strictly gates /teach/email-admin to isPlatformAdmin
  const routerSrc = fs.readFileSync(path.join(root, 'src/components/RoleRouter.tsx'), 'utf8');
  assert.ok(routerSrc.includes('{isPlatformAdmin && ('));
  assert.ok(routerSrc.includes('<Route path="email-admin" element={<TeachEmailAdminScreen />} />'));

  // Ensure TeachEmailAdminScreen enforces isPlatformAdmin & protects OTP items
  const adminSrc = fs.readFileSync(
    path.join(root, 'src/screens/teach/TeachEmailAdminScreen.tsx'),
    'utf8'
  );
  assert.ok(adminSrc.includes('if (!isPlatformAdmin)'));
  assert.ok(adminSrc.includes('isSecurityOtpEmailItem'));
  assert.ok(adminSrc.includes("value: 'spacemail'") && adminSrc.includes("value: 'smtp'") && adminSrc.includes("value: 'resend'"));

  // Ensure SupportCentreScreen stops using legacy /api/support/tickets and does not expose internal notes to non-admins
  const supportSrc = fs.readFileSync(
    path.join(root, 'src/screens/SupportCentreScreen.tsx'),
    'utf8'
  );
  assert.equal(supportSrc.includes('/api/support/tickets'), false);
  assert.ok(supportSrc.includes('if (isPlatformAdmin) return msgs;\n    return msgs.filter((m) => !m.internal);'));
});
