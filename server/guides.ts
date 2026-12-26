import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import type { EducationalGuideArticle } from '../src/lib/guidesTypes.ts';
import type { PublicLibAuthVerifier } from './publicLibrary.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const GUIDES_FILE = path.join(DATA_DIR, 'guides_store.json');

interface GuidesStore {
  articles: EducationalGuideArticle[];
}

function cleanStr(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

function makeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 72) || `guide-${crypto.randomBytes(3).toString('hex')}`
  );
}

function isSafeUrl(raw: string): boolean {
  if (!raw) return true;
  if (raw.startsWith('/')) return true;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function loadStore(): GuidesStore {
  try {
    if (fs.existsSync(GUIDES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(GUIDES_FILE, 'utf8')) as Partial<GuidesStore>;
      if (Array.isArray(parsed.articles)) {
        return { articles: parsed.articles };
      }
    }
  } catch {
    // Fall back safely to empty store (never invent fake articles)
  }
  return { articles: [] };
}

function saveStore(store: GuidesStore): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${GUIDES_FILE}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, GUIDES_FILE);
}

export function getPublishedGuidesForSeo(): EducationalGuideArticle[] {
  return loadStore()
    .articles.filter((a) => a.status === 'published')
    .sort((a, b) => Date.parse(b.publishedAt || b.updatedAt) - Date.parse(a.publishedAt || a.updatedAt));
}

export function findPublishedGuideBySlug(slug: string): EducationalGuideArticle | null {
  const key = cleanStr(slug, 120);
  if (!key) return null;
  return loadStore().articles.find((a) => a.status === 'published' && (a.slug === key || a.id === key)) ?? null;
}

export function registerGuidesRoutes(app: Express, verifySession: PublicLibAuthVerifier): void {
  app.get('/api/guides', (_req: Request, res: Response) => {
    const articles = getPublishedGuidesForSeo();
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ ok: true, articles });
  });

  app.get('/api/guides/:slug', (req: Request, res: Response) => {
    const article = findPublishedGuideBySlug(req.params.slug);
    if (!article) {
      return void res.status(404).json({ error: 'Guide article not found.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ ok: true, article });
  });

  app.get('/api/admin/guides', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Platform admin access required.' });
    }
    const store = loadStore();
    res.json({ ok: true, articles: store.articles });
  });

  app.post('/api/admin/guides', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Platform admin access required.' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = cleanStr(body.title, 180);
    const content = cleanStr(body.content, 40000);
    if (!title || !content) {
      return void res.status(400).json({ error: 'Title and article content are required.' });
    }
    const featuredImageUrl = cleanStr(body.featuredImageUrl, 500);
    if (!isSafeUrl(featuredImageUrl)) {
      return void res.status(400).json({ error: 'Invalid featured image URL.' });
    }
    const store = loadStore();
    let slug = makeSlug(cleanStr(body.slug, 80) || title);
    if (store.articles.some((a) => a.slug === slug)) {
      slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
    }
    const status = body.status === 'published' ? 'published' : 'draft';
    const now = new Date().toISOString();
    const article: EducationalGuideArticle = {
      id: `guide_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      slug,
      title,
      excerpt: cleanStr(body.excerpt, 320) || content.slice(0, 180),
      content,
      featuredImageUrl,
      category: cleanStr(body.category, 80) || 'CBC Schemes of Work',
      authorName: cleanStr(body.authorName, 100) || 'Hart Technologies Editorial Team',
      authorRole: cleanStr(body.authorRole, 100) || 'Mwalimu Hub Educator',
      relatedCategorySlugs: Array.isArray(body.relatedCategorySlugs)
        ? body.relatedCategorySlugs.map((x) => cleanStr(x, 60)).filter(Boolean).slice(0, 6)
        : [],
      relatedProductIds: Array.isArray(body.relatedProductIds)
        ? body.relatedProductIds.map((x) => cleanStr(x, 80)).filter(Boolean).slice(0, 6)
        : [],
      seoTitle: cleanStr(body.seoTitle, 120),
      seoDescription: cleanStr(body.seoDescription, 260),
      status,
      publishedAt: status === 'published' ? now : null,
      createdAt: now,
      updatedAt: now,
    };
    store.articles.unshift(article);
    saveStore(store);
    res.status(201).json({ ok: true, article });
  });

  app.put('/api/admin/guides/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Platform admin access required.' });
    }
    const id = cleanStr(req.params.id, 100);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const store = loadStore();
    const article = store.articles.find((a) => a.id === id);
    if (!article) return void res.status(404).json({ error: 'Article not found.' });

    if (typeof body.title === 'string' && body.title.trim()) article.title = cleanStr(body.title, 180);
    if (typeof body.excerpt === 'string') article.excerpt = cleanStr(body.excerpt, 320);
    if (typeof body.content === 'string' && body.content.trim()) article.content = cleanStr(body.content, 40000);
    if (typeof body.featuredImageUrl === 'string' && isSafeUrl(body.featuredImageUrl)) {
      article.featuredImageUrl = cleanStr(body.featuredImageUrl, 500);
    }
    if (typeof body.category === 'string') article.category = cleanStr(body.category, 80);
    if (typeof body.authorName === 'string') article.authorName = cleanStr(body.authorName, 100);
    if (typeof body.authorRole === 'string') article.authorRole = cleanStr(body.authorRole, 100);
    if (typeof body.seoTitle === 'string') article.seoTitle = cleanStr(body.seoTitle, 120);
    if (typeof body.seoDescription === 'string') article.seoDescription = cleanStr(body.seoDescription, 260);
    if (Array.isArray(body.relatedCategorySlugs)) {
      article.relatedCategorySlugs = body.relatedCategorySlugs.map((x) => cleanStr(x, 60)).filter(Boolean).slice(0, 6);
    }
    if (Array.isArray(body.relatedProductIds)) {
      article.relatedProductIds = body.relatedProductIds.map((x) => cleanStr(x, 80)).filter(Boolean).slice(0, 6);
    }
    if (body.status === 'published' || body.status === 'draft') {
      article.status = body.status;
      if (body.status === 'published' && !article.publishedAt) {
        article.publishedAt = new Date().toISOString();
      }
    }
    article.updatedAt = new Date().toISOString();
    saveStore(store);
    res.json({ ok: true, article });
  });

  app.delete('/api/admin/guides/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Platform admin access required.' });
    }
    const id = cleanStr(req.params.id, 100);
    const store = loadStore();
    const exists = store.articles.some((a) => a.id === id);
    if (!exists) return void res.status(404).json({ error: 'Article not found.' });
    store.articles = store.articles.filter((a) => a.id !== id);
    saveStore(store);
    res.json({ ok: true });
  });
}
