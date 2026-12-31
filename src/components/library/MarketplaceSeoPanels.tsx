import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  HelpCircle,
  Layers,
  Megaphone,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router';
import {
  MARKETPLACE_AUDIENCES,
  MARKETPLACE_CATEGORY_BY_SLUG,
  MARKETPLACE_DESCRIPTION,
  MARKETPLACE_NAME,
  MARKETPLACE_TAGLINE,
  buildProductPath,
  getCategoriesForAudience,
  type MarketplaceAudienceConfig,
  type MarketplaceCategoryConfig,
} from '../../lib/marketplaceSeo';
import type { PublicLibraryItem } from '../../lib/wafulaApi';

export function ResourceTrustBadges({
  item,
  compact = false,
}: {
  item: Pick<
    PublicLibraryItem,
    'verificationStatus' | 'kicdApproved' | 'kicdApprovalRef' | 'isSponsored' | 'adType' | 'sponsorLabel'
  >;
  compact?: boolean;
}) {
  const isVerified = item.verificationStatus === 'verified';
  const hasKicdProof = Boolean(item.kicdApproved && item.kicdApprovalRef?.trim());
  const adType =
    item.adType && item.adType !== 'none'
      ? item.adType
      : item.isSponsored
        ? 'sponsored'
        : 'none';
  const sizeCls = compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]';

  if (!isVerified && !hasKicdProof && adType === 'none') return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {adType !== 'none' && (
        <span
          className={`${sizeCls} rounded-full bg-amber-50 text-amber-900 border border-amber-300 font-extrabold inline-flex items-center gap-1`}
          title="Paid placement. Does not indicate platform verification or higher quality."
        >
          <Megaphone className="h-3 w-3 shrink-0" aria-hidden="true" />
          {adType === 'advertisement' ? 'Advertisement' : 'Sponsored'}
          {item.sponsorLabel ? ` · ${item.sponsorLabel}` : ''}
        </span>
      )}
      {isVerified && (
        <span
          className={`${sizeCls} rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-extrabold inline-flex items-center gap-1`}
        >
          <BadgeCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
          Verified Resource
        </span>
      )}
      {hasKicdProof && (
        <span
          className={`${sizeCls} rounded-full bg-blue-50 text-[#1e40af] border border-blue-200 font-extrabold inline-flex items-center gap-1`}
          title={`Documented approval ref: ${item.kicdApprovalRef}`}
        >
          <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
          KICD Approved
        </span>
      )}
    </div>
  );
}

export function MarketplaceHeroBanner({
  teachingCount,
  learningCount,
  isSignedInReader,
  readerEmail,
  onOpenEmailAuth,
}: {
  teachingCount: number;
  learningCount: number;
  isSignedInReader: boolean;
  readerEmail?: string;
  onOpenEmailAuth: () => void;
}) {
  return (
    <section
      aria-label={MARKETPLACE_NAME}
      className="rounded-2xl bg-gradient-to-br from-[#eff6ff] via-white to-[#f0fdfa] border border-blue-100/90 p-4 sm:p-5 space-y-3.5 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#0f766e]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Part of Mwalimu Hub · Powered by Hart Technologies
          </div>
          <h1 className="text-lg sm:text-xl font-extrabold text-[#0f172a] tracking-tight">
            {MARKETPLACE_NAME}
          </h1>
          <p className="text-xs sm:text-sm font-bold text-[#1e40af]">
            {MARKETPLACE_TAGLINE}
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            {MARKETPLACE_DESCRIPTION}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenEmailAuth}
          className="text-[11px] font-extrabold text-[#0f766e] hover:underline whitespace-nowrap shrink-0"
        >
          {isSignedInReader && readerEmail
            ? `${readerEmail} · My Purchases →`
            : 'Email sign-in for purchases →'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <Link
          to="/library/teaching-resources"
          className="group rounded-xl bg-white border border-blue-100 hover:border-[#1e40af] p-3 flex items-center justify-between gap-3 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-9 w-9 rounded-xl bg-blue-50 text-[#1e40af] inline-flex items-center justify-center shrink-0">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[#0f172a] group-hover:text-[#1e40af]">
                Explore Teaching Resources
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                Schemes, lesson plans, notes, records &amp; teacher courses
                {teachingCount > 0 ? ` · ${teachingCount}` : ''}
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-[#1e40af] shrink-0" aria-hidden="true" />
        </Link>

        <Link
          to="/library/learning-resources"
          className="group rounded-xl bg-white border border-teal-100 hover:border-[#0f766e] p-3 flex items-center justify-between gap-3 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-9 w-9 rounded-xl bg-teal-50 text-[#0f766e] inline-flex items-center justify-center shrink-0">
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[#0f172a] group-hover:text-[#0f766e]">
                Explore Learning Resources
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                Textbooks, set books, past papers, exams &amp; study notes
                {learningCount > 0 ? ` · ${learningCount}` : ''}
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-[#0f766e] shrink-0" aria-hidden="true" />
        </Link>
      </div>

      <nav aria-label="Featured CBC teaching guides" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-[11.5px] font-bold text-[#1e40af]">
        <span className="text-slate-500 font-semibold">Popular guides:</span>
        <Link to="/library/schemes-of-work" className="hover:underline">
          CBC Schemes of Work
        </Link>
        <span className="text-slate-300" aria-hidden="true">·</span>
        <Link to="/library/lesson-plans" className="hover:underline">
          CBC Lesson Plans
        </Link>
        <span className="text-slate-300" aria-hidden="true">·</span>
        <Link to="/library/teaching-resources" className="hover:underline">
          Teaching Resources for Kenyan Teachers
        </Link>
      </nav>
    </section>
  );
}

export function AudienceLandingPanel({
  audience,
  categoryCounts,
  itemCount,
}: {
  audience: MarketplaceAudienceConfig;
  categoryCounts: Record<string, number>;
  itemCount: number;
}) {
  const childCategories = getCategoriesForAudience(audience.id);

  return (
    <section
      aria-label={audience.h1}
      className="rounded-2xl bg-white border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-xs"
    >
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500">
        <Link to="/" className="hover:text-[#1e40af] transition-colors">Home</Link>
        <span aria-hidden="true">/</span>
        <Link to="/library" className="hover:text-[#1e40af] transition-colors">{MARKETPLACE_NAME}</Link>
        <span aria-hidden="true">/</span>
        <span className="text-slate-900 font-bold">{audience.label}</span>
      </nav>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg sm:text-xl font-extrabold text-[#0f172a] tracking-tight">
            {audience.h1}
          </h1>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
              itemCount > 0
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            {itemCount > 0
              ? `${itemCount} published ${itemCount === 1 ? 'resource' : 'resources'}`
              : 'Inventory pending verification'}
          </span>
        </div>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-3xl">
          {audience.intro}
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {childCategories.map((cat) => {
          const count = categoryCounts[cat.id] ?? 0;
          return (
            <Link
              key={cat.slug}
              to={cat.path}
              className="rounded-xl border border-slate-200 hover:border-[#1e40af] bg-slate-50/70 hover:bg-white p-2.5 transition-colors flex flex-col justify-between gap-1"
            >
              <span className="text-xs font-extrabold text-[#0f172a] leading-snug">
                {cat.label}
              </span>
              <span
                className={`text-[10.5px] font-bold ${
                  count > 0 ? 'text-emerald-700' : 'text-slate-400'
                }`}
              >
                {count > 0 ? `${count} listed` : 'No listings yet'}
              </span>
            </Link>
          );
        })}
      </div>

      {itemCount === 0 && (
        <div className="rounded-xl bg-amber-50/80 border border-amber-200/80 px-3.5 py-2.5 text-xs text-amber-900 font-medium flex flex-wrap items-center justify-between gap-2">
          <span>
            No published {audience.label.toLowerCase()} are live yet. This hub stays excluded from search indexing until verified listings exist.
          </span>
          <Link
            to="/wafula"
            className="inline-flex items-center gap-1 font-extrabold text-[#1e40af] hover:underline whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Ask Wafula AI
          </Link>
        </div>
      )}

      {audience.faqs.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 border-t border-slate-100 pt-3">
          {audience.faqs.map((faq) => (
            <div key={faq.question} className="rounded-xl bg-slate-50/70 border border-slate-100 p-3 space-y-1">
              <h2 className="text-xs font-extrabold text-slate-900">{faq.question}</h2>
              <p className="text-[11.5px] text-slate-600 leading-relaxed">{faq.answer}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function CategoryLandingPanel({
  category,
  itemCount,
}: {
  category: MarketplaceCategoryConfig;
  itemCount: number;
}) {
  const audience = MARKETPLACE_AUDIENCES.find((a) => a.id === category.audience);
  const related = category.relatedCategorySlugs
    .map((slug) => MARKETPLACE_CATEGORY_BY_SLUG.get(slug))
    .filter((c): c is MarketplaceCategoryConfig => Boolean(c));

  return (
    <section
      aria-label={category.h1}
      className="rounded-2xl bg-white border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-xs"
    >
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500">
        <Link to="/" className="hover:text-[#1e40af] transition-colors">Home</Link>
        <span aria-hidden="true">/</span>
        <Link to="/library" className="hover:text-[#1e40af] transition-colors">{MARKETPLACE_NAME}</Link>
        {audience && (
          <>
            <span aria-hidden="true">/</span>
            <Link to={audience.path} className="hover:text-[#1e40af] transition-colors">
              {audience.label}
            </Link>
          </>
        )}
        <span aria-hidden="true">/</span>
        <span className="text-slate-900 font-bold">{category.label}</span>
      </nav>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg sm:text-xl font-extrabold text-[#0f172a] tracking-tight">
            {category.h1}
          </h1>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
              itemCount > 0
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            {itemCount > 0
              ? `${itemCount} published ${itemCount === 1 ? 'resource' : 'resources'}`
              : 'New inventory pending approval'}
          </span>
        </div>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-3xl">
          {category.intro}
        </p>
      </div>

      {itemCount === 0 && (
        <div className="rounded-xl bg-amber-50/80 border border-amber-200/80 px-3.5 py-2.5 text-xs text-amber-900 font-medium flex flex-wrap items-center justify-between gap-2">
          <span>
            {category.alwaysIndexable
              ? `No approved ${category.label.toLowerCase()} are listed in the Public Library yet. You can read the guide below, prepare plans inside the Mwalimu Hub Teacher’s Workspace, or explore Wafula AI while new educator uploads are reviewed.`
              : `No approved ${category.label.toLowerCase()} are published yet. This page stays excluded from search indexing until verified educators publish real items.`}
          </span>
          <Link
            to="/wafula"
            className="inline-flex items-center gap-1 font-extrabold text-[#1e40af] hover:underline whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Ask Wafula AI
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-1.5">
          <p className="font-extrabold text-[#0f172a]">Who benefits</p>
          <ul className="space-y-1 text-slate-600 font-medium">
            {category.whoBenefits.map((line) => (
              <li key={line} className="flex items-start gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-1.5">
          <p className="font-extrabold text-[#0f172a]">Grades &amp; learning areas</p>
          <p className="text-slate-600 font-medium leading-relaxed">{category.cbcGradesSummary}</p>
          <p className="text-slate-500 leading-relaxed">{category.learningAreasSummary}</p>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-1.5">
          <p className="font-extrabold text-[#0f172a]">How to browse &amp; buy</p>
          <p className="text-slate-600 font-medium leading-relaxed">{category.purchaseHowTo}</p>
        </div>
      </div>

      {category.sections && category.sections.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 border-t border-slate-100 pt-3.5">
          {category.sections.map((section) => (
            <article
              key={section.heading}
              className="rounded-xl bg-slate-50/70 border border-slate-100 p-3.5 space-y-2"
            >
              <h2 className="text-sm font-extrabold text-[#0f172a] leading-snug">
                {section.heading}
              </h2>
              {section.paragraphs.map((para) => (
                <p key={para} className="text-xs text-slate-600 leading-relaxed">
                  {para}
                </p>
              ))}
              {section.bullets && section.bullets.length > 0 && (
                <ul className="space-y-1.5 text-xs text-slate-600 pt-0.5">
                  {section.bullets.map((bullet) => (
                    <li key={bullet} className="flex items-start gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#0f766e] shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </div>
      )}

      {category.faqs.length > 0 && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0f172a]">
            <HelpCircle className="h-3.5 w-3.5 text-[#1e40af]" aria-hidden="true" />
            Frequently asked questions
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {category.faqs.map((faq) => (
              <div key={faq.question} className="rounded-xl bg-slate-50/70 border border-slate-100 p-3 space-y-1">
                <h2 className="text-xs font-extrabold text-slate-900">{faq.question}</h2>
                <p className="text-[11.5px] text-slate-600 leading-relaxed">{faq.answer}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {related.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <span className="text-[11px] font-bold text-slate-500 inline-flex items-center gap-1">
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            Related categories:
          </span>
          {related.map((rel) => (
            <Link
              key={rel.slug}
              to={rel.path}
              className="px-2.5 py-1 rounded-full bg-blue-50 text-[#1e40af] text-[11px] font-bold hover:bg-blue-100 transition-colors"
            >
              {rel.label}
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export function ProductDetailMetaPanel({
  item,
  relatedItems,
  onSelectRelated,
}: {
  item: PublicLibraryItem;
  relatedItems: PublicLibraryItem[];
  onSelectRelated: (item: PublicLibraryItem) => void;
}) {
  const catConfig = Array.from(MARKETPLACE_CATEGORY_BY_SLUG.values()).find(
    (c) => c.id === item.category
  );
  const audience = catConfig
    ? MARKETPLACE_AUDIENCES.find((a) => a.id === catConfig.audience)
    : undefined;
  const isFree = item.accessModel === 'free' || item.priceKes <= 0;
  const isCourse =
    item.category === 'online_courses' ||
    item.category === 'teacher_courses' ||
    item.category === 'learner_courses' ||
    item.productType === 'online_course';

  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500">
        <Link to="/" className="hover:text-[#1e40af]">Home</Link>
        <span aria-hidden="true">/</span>
        <Link to="/library" className="hover:text-[#1e40af]">{MARKETPLACE_NAME}</Link>
        {audience && (
          <>
            <span aria-hidden="true">/</span>
            <Link to={audience.path} className="hover:text-[#1e40af]">{audience.label}</Link>
          </>
        )}
        {catConfig && (
          <>
            <span aria-hidden="true">/</span>
            <Link to={catConfig.path} className="hover:text-[#1e40af]">{catConfig.label}</Link>
          </>
        )}
        <span aria-hidden="true">/</span>
        <span className="text-slate-800 font-bold truncate max-w-[200px]">{item.title}</span>
      </nav>

      <ResourceTrustBadges item={item} />

      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
          Available · {isCourse ? 'Online Course' : 'Protected View-Only'}
        </span>
        <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-[#1e40af]">
          {isFree ? 'Free Resource' : `KES ${item.priceKes.toLocaleString('en-KE')}`}
        </span>
        {item.gradeLevel && (
          <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
            {item.gradeLevel}
          </span>
        )}
        {item.learningArea && (
          <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
            {item.learningArea}
          </span>
        )}
        {item.term && (
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
            {item.term}
          </span>
        )}
        {item.academicYear && (
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
            {item.academicYear}
          </span>
        )}
      </div>

      {(item.isSponsored || (item.adType && item.adType !== 'none')) && (
        <p className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2 text-[11px] font-medium text-amber-900">
          Disclosure: This listing is a paid placement ({item.adType === 'advertisement' ? 'Advertisement' : 'Sponsored'}). Sponsored placement is separate from platform verification.
        </p>
      )}

      {(item.contentsSummary || item.learningOutcomes) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {item.contentsSummary && (
            <div className="rounded-xl bg-slate-50 border border-slate-100 p-3.5 space-y-1">
              <p className="text-xs font-extrabold text-[#0f172a]">What is included</p>
              <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                {item.contentsSummary}
              </p>
            </div>
          )}
          {item.learningOutcomes && (
            <div className="rounded-xl bg-slate-50 border border-slate-100 p-3.5 space-y-1">
              <p className="text-xs font-extrabold text-[#0f172a]">Learning outcomes</p>
              <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                {item.learningOutcomes}
              </p>
            </div>
          )}
        </div>
      )}

      {relatedItems.length > 0 && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="text-xs font-extrabold text-[#0f172a] inline-flex items-center gap-1.5">
            <BookOpen className="h-3.5 w-3.5 text-[#1e40af]" aria-hidden="true" />
            Related resources
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {relatedItems.map((rel) => (
              <Link
                key={rel.id}
                to={buildProductPath(rel)}
                onClick={() => onSelectRelated(rel)}
                className="text-left rounded-xl border border-slate-200 hover:border-[#1e40af] bg-white p-3 transition-colors flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900 truncate">{rel.title}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {rel.gradeLevel} · {rel.learningArea} ·{' '}
                    {rel.priceKes > 0 ? `KSh ${rel.priceKes.toLocaleString('en-KE')}` : 'Free'}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 text-[#1e40af] shrink-0" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function MarketplaceFooter() {
  const teaching = getCategoriesForAudience('teaching');
  const learning = getCategoriesForAudience('learning');

  return (
    <footer className="mt-4 rounded-2xl bg-white border border-slate-200/80 px-5 py-5 space-y-4 text-xs">
      <div className="space-y-1">
        <p className="text-[13.5px] font-extrabold text-[#0B1E5B]">
          {MARKETPLACE_NAME} — {MARKETPLACE_TAGLINE}
        </p>
        <p className="text-[11.5px] text-slate-500 font-medium leading-relaxed">
          Part of Mwalimu Hub, powered by Hart Technologies. Verified listings are reviewed by the platform; sponsored placements and advertisements are clearly labeled.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
        <div className="space-y-1.5">
          <Link
            to="/library/teaching-resources"
            className="text-[12px] font-extrabold text-[#102A72] hover:underline inline-block"
          >
            Teaching Resources for Kenyan Teachers
          </Link>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-600">
            {teaching.map((cat) => (
              <Link key={cat.slug} to={cat.path} className="hover:text-[#102A72] hover:underline">
                {cat.slug === 'schemes-of-work'
                  ? 'CBC Schemes of Work'
                  : cat.slug === 'lesson-plans'
                    ? 'CBC Lesson Plans'
                    : cat.label}
              </Link>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Link
            to="/library/learning-resources"
            className="text-[12px] font-extrabold text-[#0F766E] hover:underline inline-block"
          >
            Learning Resources
          </Link>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-600">
            {learning.map((cat) => (
              <Link key={cat.slug} to={cat.path} className="hover:text-[#0F766E] hover:underline">
                {cat.label}
              </Link>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-bold text-slate-600 pt-3 border-t border-slate-100">
        <Link to="/guides" className="hover:underline text-[#102A72]">Teacher Guides</Link>
        <Link to="/wafula" className="hover:underline text-[#102A72]">Wafula AI</Link>
        <Link to="/results" className="hover:underline hover:text-[#0B1E5B]">Results Portal</Link>
        <Link to="/login" className="hover:underline hover:text-[#0B1E5B]">School Login</Link>
        <Link to="/support" className="hover:underline hover:text-[#0B1E5B]">Support</Link>
        <Link to="/privacy" className="hover:underline hover:text-[#0B1E5B]">Privacy</Link>
        <Link to="/terms" className="hover:underline hover:text-[#0B1E5B]">Terms</Link>
      </div>
    </footer>
  );
}
