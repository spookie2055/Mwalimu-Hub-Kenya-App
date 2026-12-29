import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (rel: string) => fs.readFileSync(rel, 'utf8');

test('global stylesheet enforces horizontal overflow safety and shrinkable form controls', () => {
  const css = read('src/index.css');
  assert.match(css, /overflow-x:\s*clip/);
  assert.match(css, /max-width:\s*100%/);
  assert.match(css, /min-width:\s*0/);
});

test('AppShell uses overflow-x-clip instead of overflow-x-hidden so sticky headers stay reliable', () => {
  const shell = read('src/components/AppShell.tsx');
  assert.match(shell, /overflow-x-clip/);
  assert.match(shell, /\/teach\/workspace/);
});

test('BottomNav active pill uses fluid max-width so 5 tabs never collide on 320px screens', () => {
  const nav = read('src/components/ui/BottomNav.tsx');
  assert.match(nav, /w-full max-w-\[50px\]/);
});

test('TopHero and AppBar scale headings fluidly for narrow mobile viewports', () => {
  const hero = read('src/components/ui/TopHero.tsx');
  const appBar = read('src/components/ui/AppBar.tsx');
  assert.match(hero, /clamp\(1\.2rem,5\.4vw,1\.875rem\)/);
  assert.match(appBar, /clamp\(1\.05rem,4\.5vw,1\.5rem\)/);
});

test('Wafula mode popover and generator title inputs remain bounded within 320px viewports', () => {
  const panel = read('src/components/WafulaAssistantPanel.tsx');
  const gen = read('src/components/wafula/WafulaTeacherGenerators.tsx');
  assert.match(panel, /max-w-\[calc\(100vw-24px\)\]/);
  assert.match(gen, /min-w-0 sm:min-w-\[220px\]/);
});
