import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INITIAL_PRICING_CATALOGUE,
  calculateServiceChargeBreakdown,
  generateInvoiceNumber,
  isValidKenyanOrIntlPhone,
  resolveProviderTariffKes,
} from '../src/lib/monetisation.ts';
import {
  SCHOOL_THEME_PRESETS,
  computeThemeCssVars,
  contrastRatio,
  getReadableTextOnColor,
  sanitizeBrandThemeConfig,
} from '../src/lib/themePresets.ts';

test('initial approved pricing catalogue matches specification exactly', () => {
  const byKey = new Map(INITIAL_PRICING_CATALOGUE.map((p) => [p.serviceKey, p]));
  assert.equal(byKey.get('sms_segment')?.customerPriceKes, 1);
  assert.equal(byKey.get('sms_segment')?.providerCostKes, 0.8);
  assert.equal(byKey.get('sms_segment')?.platformFeeKes, 0.2);
  assert.equal(byKey.get('scheme_of_work')?.customerPriceKes, 20);
  assert.equal(byKey.get('timetable_generation')?.customerPriceKes, 50);
  assert.equal(byKey.get('lesson_plan')?.customerPriceKes, 10);
  assert.equal(byKey.get('digital_record_of_work')?.customerPriceKes, 25);
  assert.equal(byKey.get('admission_number_change')?.customerPriceKes, 30);
  assert.equal(byKey.get('app_branding_replacement')?.customerPriceKes, 50);
  assert.equal(byKey.get('marketplace_ebook_mentor_physics')?.customerPriceKes, 1500);
  assert.equal(byKey.get('marketplace_ebook_mentor_physics')?.commissionPct, 20);
  assert.equal(byKey.get('marketplace_ebook_scouts_handbook')?.customerPriceKes, 300);
  assert.equal(byKey.get('tuition_session')?.commissionPct, 15);
  assert.equal(byKey.get('tuition_session')?.creatorSharePct, 85);
});

test('SMS breakdown keeps external provider cost and PLATFORM FEES strictly inside total charge', () => {
  const sms = INITIAL_PRICING_CATALOGUE.find((p) => p.serviceKey === 'sms_segment')!;
  const breakdown = calculateServiceChargeBreakdown(sms, 1000, 0.8);
  assert.equal(breakdown.totalDeductedKes, 1000);
  assert.equal(breakdown.externalProviderCostKes, 800);
  assert.equal(breakdown.platformFeesKes, 200);
  assert.equal(breakdown.externalProviderCostKes + breakdown.platformFeesKes, breakdown.totalDeductedKes);
});

test('SMS provider volume tiers resolve discounted unit tariffs automatically', () => {
  const provider = {
    defaultTariffKes: 0.8,
    volumeTiers: [
      { minSegments: 10_000, tariffKes: 0.72 },
      { minSegments: 50_000, tariffKes: 0.65 },
    ],
  };
  assert.equal(resolveProviderTariffKes(provider, 1000), 0.8);
  assert.equal(resolveProviderTariffKes(provider, 15_000), 0.72);
  assert.equal(resolveProviderTariffKes(provider, 60_000), 0.65);
});

test('marketplace 20/80 and tuition 15/85 splits calculate exact payables', () => {
  const ebook = INITIAL_PRICING_CATALOGUE.find((p) => p.serviceKey === 'marketplace_ebook_mentor_physics')!;
  const ebookSplit = calculateServiceChargeBreakdown(ebook, 1);
  assert.equal(ebookSplit.platformFeesKes, 300);
  assert.equal(ebookSplit.creatorPayableKes, 1200);
  assert.equal(ebookSplit.totalDeductedKes, 1500);

  const tuition = INITIAL_PRICING_CATALOGUE.find((p) => p.serviceKey === 'tuition_session')!;
  const tuitionSplit = calculateServiceChargeBreakdown(tuition, 2);
  assert.equal(tuitionSplit.totalDeductedKes, 1000);
  assert.equal(tuitionSplit.platformFeesKes, 150);
  assert.equal(tuitionSplit.creatorPayableKes, 850);
});

test('invoice numbers follow MH-INV-YYYYMM-XXXXXX format', () => {
  const num = generateInvoiceNumber('tx_abc12345');
  assert.match(num, /^MH-INV-\d{6}-[A-Z0-9]{6}$/);
});

test('Kenyan and international phone number validation accepts all supported formats', () => {
  assert.equal(isValidKenyanOrIntlPhone('0712345678'), true);
  assert.equal(isValidKenyanOrIntlPhone('0112345678'), true);
  assert.equal(isValidKenyanOrIntlPhone('254712345678'), true);
  assert.equal(isValidKenyanOrIntlPhone('+254712345678'), true);
  assert.equal(isValidKenyanOrIntlPhone('+254112345678'), true);
  assert.equal(isValidKenyanOrIntlPhone('+447911123456'), true);
  assert.equal(isValidKenyanOrIntlPhone('0712 345 678'), true);
  assert.equal(isValidKenyanOrIntlPhone('12345'), false);
  assert.equal(isValidKenyanOrIntlPhone(''), false);
});

test('WCAG AA contrast adaptation picks readable foreground text on bright and dark presets', () => {
  assert.ok(SCHOOL_THEME_PRESETS.length >= 17);
  // Bright gold/yellow/sky backgrounds must receive dark text
  assert.equal(getReadableTextOnColor('#eab308'), '#0f172a');
  assert.equal(getReadableTextOnColor('#38bdf8'), '#0f172a');
  // Deep navy/purple/charcoal backgrounds must receive white text
  assert.equal(getReadableTextOnColor('#1e3a8a'), '#ffffff');
  assert.equal(getReadableTextOnColor('#7e22ce'), '#ffffff');
  assert.equal(getReadableTextOnColor('#27272a'), '#ffffff');
  assert.ok(contrastRatio('#1e3a8a', '#ffffff') >= 4.5);
  assert.ok(contrastRatio('#eab308', '#0f172a') >= 4.5);
});

test('computeThemeCssVars enforces permanent light mode and sanitizes tile styles', () => {
  const safe = sanitizeBrandThemeConfig({ presetId: 'gold', tileStyle: 'bordered' });
  assert.equal(safe.tileStyle, 'bordered');
  const computedEvenWithDarkFlag = computeThemeCssVars(safe, true);
  assert.equal(computedEvenWithDarkFlag.cssVars['--mh-surface-solid'], '#ffffff');
  assert.equal(computedEvenWithDarkFlag.primaryFg, '#0f172a');
  assert.equal(computedEvenWithDarkFlag.tileStyle, 'bordered');
});
