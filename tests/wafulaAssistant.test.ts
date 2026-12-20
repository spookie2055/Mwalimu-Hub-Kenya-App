import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

test('Wafula AI backend enforces free-tier model, no login, ticket quotas, and concurrency cap', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'server/wafulaAssistant.ts'), 'utf8');
  const clientSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/geminiClient.ts'), 'utf8');
  assert.match(clientSrc, /DEFAULT_GEMINI_MODEL\s*=\s*'gemini-helium'/);
  assert.match(clientSrc, /process\.env\.GEMINI_API_KEY/);
  assert.match(src, /FREE_MODEL\s*=\s*DEFAULT_GEMINI_MODEL/);
  assert.match(src, /from\s+'\.\/geminiClient(?:\.ts)?'/);
  assert.match(src, /getSharedGeminiClient/);
  assert.match(src, /store:\s*false/);
  assert.match(src, /MAX_DAILY_PER_TICKET/);
  assert.match(src, /MAX_DAILY_PER_IP/);
  assert.match(src, /MAX_CONCURRENT_REQUESTS/);
  assert.match(src, /\/api\/wafula\/chat/);
  assert.match(src, /\/api\/wafula\/status/);
  // Must never use client-exposed VITE_GEMINI or hardcoded keys
  assert.equal(src.includes('VITE_GEMINI'), false);
  assert.equal(/AIza[0-9A-Za-z_-]{20,}/.test(src), false);
  assert.equal(/AIza[0-9A-Za-z_-]{20,}/.test(clientSrc), false);
  // Must use Interactions API (not legacy generateContent)
  assert.match(src, /ai\.interactions\.create/);
  assert.equal(src.includes('generateContent'), false);
});

test('Wafula the bird is wired across tour, help, career, library, and platform logo stays in NavRail', () => {
  const navRail = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ui/NavRail.tsx'), 'utf8');
  assert.match(navRail, /<ProductLogo/);

  const tour = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WafulaTour.tsx'), 'utf8');
  assert.match(tour, /<WafulaAvatar/);

  const help = fs.readFileSync(path.resolve(process.cwd(), 'src/screens/teach/TeachHelpScreen.tsx'), 'utf8');
  assert.match(help, /<WafulaAvatar/);

  const career = fs.readFileSync(path.resolve(process.cwd(), 'src/screens/CareerGuidanceScreen.tsx'), 'utf8');
  assert.match(career, /<WafulaAvatar/);

  const router = fs.readFileSync(path.resolve(process.cwd(), 'src/components/RoleRouter.tsx'), 'utf8');
  assert.match(router, /path="\/wafula"/);
  assert.match(router, /<WafulaAssistantWidget \/>/);
});

test('Cloudflare deploy workflow and catch-all no-cache headers are configured', () => {
  const wf = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/cloudflare.yml'), 'utf8');
  assert.match(wf, /cloudflare\/wrangler-action@v3/);
  assert.match(wf, /CLOUDFLARE_API_TOKEN/);

  const headers = fs.readFileSync(path.resolve(process.cwd(), 'public/_headers'), 'utf8');
  assert.match(headers, /^\/\*[\s\S]*no-cache, no-store, must-revalidate/m);
  assert.match(headers, /\/assets\/\*[\s\S]*immutable/);

  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>;
  };
  assert.equal(pkg.scripts?.deploy, 'npm run build && wrangler deploy');
});
