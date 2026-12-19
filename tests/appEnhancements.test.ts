import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLoginEmailCandidates,
  isRetryableAuthOrServerError,
} from '../src/lib/authHelpers';
import { formatServerError } from '../src/lib/errors';
import { computeUpdateMarker, shouldAutoOpenWhatsNew } from '../src/lib/appVersion';
import {
  computeThemeCssVars,
  hexToRgbTriplet,
  resolveEffectiveAppIconUrl,
} from '../src/lib/themePresets';

test('Teacher login handles @username, spaces, uppercase, and email inputs cleanly', () => {
  assert.deepEqual(buildLoginEmailCandidates('@Wanjiku.M'), ['wanjiku.m@mwalimuhub.app']);
  assert.deepEqual(buildLoginEmailCandidates('  Wanjiku M  '), [
    'wanjiku m@mwalimuhub.app',
    'wanjiku.m@mwalimuhub.app',
    'wanjiku_m@mwalimuhub.app',
    'wanjikum@mwalimuhub.app',
  ]);
  assert.deepEqual(buildLoginEmailCandidates('teacher@school.ac.ke'), [
    'teacher@school.ac.ke',
    'teacher_at_school.ac.ke@mwalimuhub.app',
  ]);
});

test('Retryable auth & friendly error formatting eliminate raw server error alerts', () => {
  assert.equal(isRetryableAuthOrServerError({ status: 500, message: 'Server error' }), true);
  assert.equal(isRetryableAuthOrServerError({ status: 502, message: 'Bad Gateway' }), true);
  assert.equal(isRetryableAuthOrServerError({ status: 400, message: 'Invalid login credentials' }), false);

  const formatted = formatServerError({ status: 500, message: 'Server error' });
  assert.equal(formatted.toLowerCase().includes('server error'), false);
  assert.match(formatted, /busy/i);
});

test('WhatsNew auto-open only triggers after a genuine version/commit/build update transition', () => {
  const curMarker = computeUpdateMarker('1.1.0', 'build-2026-12-17', 'abc123456789');
  assert.equal(curMarker, '1.1.0::build-2026-12-17::abc123456789');

  // First-time visit (no previous marker) should NOT auto-open
  assert.equal(
    shouldAutoOpenWhatsNew({
      currentMarker: curMarker,
      previousMarker: '',
      ackKey: '',
      hasUpdParam: false,
    }),
    false
  );

  // Repeat load with same marker should NOT auto-open
  assert.equal(
    shouldAutoOpenWhatsNew({
      currentMarker: curMarker,
      previousMarker: curMarker,
      ackKey: '',
      hasUpdParam: false,
    }),
    false
  );

  // Actual update transition without prior ack MUST auto-open
  assert.equal(
    shouldAutoOpenWhatsNew({
      currentMarker: curMarker,
      previousMarker: '1.0.9::build-2026-12-10::111222333444',
      ackKey: '1.0.9::build-2026-12-10::111222333444',
      hasUpdParam: false,
    }),
    true
  );

  // Once acknowledged, repeat load MUST NOT auto-open again
  assert.equal(
    shouldAutoOpenWhatsNew({
      currentMarker: curMarker,
      previousMarker: '1.0.9::build-2026-12-10::111222333444',
      ackKey: curMarker,
      hasUpdParam: false,
    }),
    false
  );

  // Fresh reload via ?_upd param triggers What's New if not already acknowledged
  assert.equal(
    shouldAutoOpenWhatsNew({
      currentMarker: curMarker,
      previousMarker: '',
      ackKey: '',
      hasUpdParam: true,
    }),
    true
  );
});

test('School theme presets, custom hex colors, and main app icon resolver produce valid CSS tokens', () => {
  assert.equal(hexToRgbTriplet('#0b7a4b'), '11, 122, 75');

  const emeraldLight = computeThemeCssVars(
    { presetId: 'emerald', appIconMode: 'school' },
    false
  );
  assert.equal(emeraldLight.cssVars['--mh-primary'], '#0b7a4b');
  assert.equal(emeraldLight.cssVars['--mh-primary-rgb'], '11, 122, 75');
  assert.equal(emeraldLight.cssVars['--mh-gold'], '#e0a91f');

  const customDark = computeThemeCssVars(
    {
      presetId: 'custom',
      primaryHex: '#b91c1c',
      accentHex: '#facc15',
      appIconMode: 'custom',
      customIconUrl: 'https://example.com/icon.png',
    },
    true
  );
  assert.match(customDark.cssVars['--mh-primary'], /^#[0-9a-f]{6}$/);
  assert.notEqual(customDark.cssVars['--mh-primary'], '#0038c7');
  assert.equal(customDark.cssVars['--mh-gold'], '#facc15');

  assert.equal(
    resolveEffectiveAppIconUrl(
      { presetId: 'emerald', appIconMode: 'school' },
      'https://example.com/school-badge.png'
    ),
    'https://example.com/school-badge.png'
  );
  assert.equal(
    resolveEffectiveAppIconUrl(
      { presetId: 'emerald', appIconMode: 'custom', customIconUrl: 'https://example.com/my-icon.png' },
      'https://example.com/school-badge.png'
    ),
    'https://example.com/my-icon.png'
  );
});

test('Cloudflare static build has public Supabase key, no-cache entry headers, and .workers.dev support', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { isSafeApkUrl } = await import('../src/lib/appVersion');
  const { SUPABASE_ANON_KEY, isSupabaseConfigured } = await import('../src/lib/supabase');

  assert.equal(isSupabaseConfigured, true);
  assert.ok(SUPABASE_ANON_KEY.startsWith('sb_publishable_') || SUPABASE_ANON_KEY.startsWith('eyJ'));
  assert.equal(SUPABASE_ANON_KEY.includes('sb_secret_'), false);

  assert.equal(
    isSafeApkUrl('https://mwalimu-hub-kenya-app.hart.workers.dev/mwalimu-hub.apk'),
    'https://mwalimu-hub-kenya-app.hart.workers.dev/mwalimu-hub.apk'
  );

  const headersText = fs.readFileSync(path.resolve(process.cwd(), 'public/_headers'), 'utf8');
  assert.match(headersText, /\/index\.html[\s\S]*no-cache, no-store, must-revalidate/);
  assert.match(headersText, /\/sw\.js[\s\S]*no-cache, no-store, must-revalidate/);
  assert.match(headersText, /\/version\.json[\s\S]*no-cache, no-store, must-revalidate/);
  assert.match(headersText, /\/assets\/\*[\s\S]*immutable/);

  const viteCfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
  assert.match(viteCfg, /navigateFallback:\s*null/);
  assert.match(viteCfg, /handler:\s*'NetworkFirst'/);
  assert.match(viteCfg, /\*\*\/index\.html/);

  const appUpdateSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/AppUpdateContext.tsx'),
    'utf8'
  );
  const unregisterIdx = appUpdateSrc.indexOf('r.unregister()');
  const cacheDeleteIdx = appUpdateSrc.indexOf('caches.delete(');
  assert.ok(unregisterIdx > -1, 'Service workers must be unregistered before cache deletion');
  assert.ok(cacheDeleteIdx > unregisterIdx, 'caches.delete must run after unregister()');
});
