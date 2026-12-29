import { ArrowLeft, BookOpen, CheckCircle2, FileText, Mail, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { Link } from 'react-router';
import { ProductLogo } from '../components/brand/ProductLogo';
import { GlassCard } from '../components/ui';
import { BRAND_OWNER, BRAND_SITE_NAME, CANONICAL_ORIGIN } from '../lib/seoConfig';

export type PublicInfoPageType = 'about' | 'contact' | 'support' | 'privacy' | 'terms';

interface PublicInfoScreenProps {
  page: PublicInfoPageType;
}

const CONTACT_EMAILS = [
  { label: 'Technical Support Desk', email: 'supportdesk@mwalimuhubkenya.co.ke', note: 'Account help, school onboarding, and system issues' },
  { label: 'General Inquiries', email: 'info@mwalimuhubkenya.co.ke', note: 'Platform information and school partnerships' },
  { label: 'School Onboarding', email: 'schools@mwalimuhubkenya.co.ke', note: 'Registering a Kenyan CBC school' },
  { label: 'Customer Service', email: 'customerservice@mwalimuhubkenya.co.ke', note: 'Parent portal and resource assistance' },
];

export function PublicInfoScreen({ page }: PublicInfoScreenProps) {
  const titleMap: Record<PublicInfoPageType, string> = {
    about: 'About Mwalimu Hub Kenya',
    contact: 'Contact Mwalimu Hub Kenya',
    support: 'Mwalimu Hub Support Centre',
    privacy: 'Privacy Policy',
    terms: 'Terms & Conditions',
  };

  const subtitleMap: Record<PublicInfoPageType, string> = {
    about: 'A Kenyan school platform built to simplify CBC exam results, teacher workflows, and secure parent report verification.',
    contact: 'Reach our team for school onboarding, parent results portal assistance, privacy requests, or general questions.',
    support: 'Technical assistance, school onboarding, and parent portal help for Kenyan CBC schools.',
    privacy: 'How Mwalimu Hub Kenya collects, secures, and protects school and learner data under the Kenya Data Protection Act, 2019.',
    terms: 'Terms governing use of Mwalimu Hub Kenya by schools, educators, learners, parents, and public visitors.',
  };

  return (
    <div className="min-h-dvh bg-[var(--mh-bg)] text-[var(--mh-text)] flex flex-col">
      <header className="sticky top-0 z-20 border-b border-[var(--mh-line)] bg-[var(--mh-surface)]/90 backdrop-blur-md">
        <div className="mx-auto max-w-4xl px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
          <Link to="/" className="inline-flex items-center gap-2 min-w-0">
            <ProductLogo
              variant="wide"
              className="!border-0 !bg-transparent !shadow-none !p-0"
              imgClassName="h-6 w-auto object-contain"
            />
          </Link>
          <nav aria-label="Primary navigation" className="flex items-center gap-1.5 text-xs font-bold">
            <Link to="/about" className="hidden sm:inline-flex btn-tonal !min-h-[32px] !px-2.5 !text-xs">
              About
            </Link>
            <Link to="/contact" className="hidden sm:inline-flex btn-tonal !min-h-[32px] !px-2.5 !text-xs">
              Contact
            </Link>
            <Link to="/library" className="btn-tonal !min-h-[32px] !px-2.5 !text-xs">
              Library
            </Link>
            <Link to="/results" className="btn-tonal !min-h-[32px] !px-2.5 !text-xs">
              Results
            </Link>
            <Link to="/login" className="btn-primary !min-h-[32px] !px-3 !text-xs">
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-4xl px-3 sm:px-4 py-4 space-y-3.5">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs font-semibold text-[var(--mh-muted)]">
          <Link to="/" className="inline-flex items-center gap-1 hover:text-[var(--mh-primary)] transition-colors">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Home</span>
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{titleMap[page]}</span>
        </nav>

        <section className="space-y-2">
          <h1 className="font-[var(--font-head)] text-2xl sm:text-3xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] tracking-tight">
            {titleMap[page]}
          </h1>
          <p className="text-sm sm:text-base font-medium text-[var(--mh-muted)] max-w-2xl leading-relaxed">
            {subtitleMap[page]}
          </p>
        </section>

        {page === 'about' && (
          <div className="space-y-5">
            <GlassCard padding="lg" className="space-y-4 text-sm leading-relaxed">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-[var(--mh-primary)]" aria-hidden="true" />
                <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  What Mwalimu Hub Kenya Does
                </h2>
              </div>
              <p className="text-[var(--mh-muted)]">
                {BRAND_SITE_NAME} ({CANONICAL_ORIGIN}) is an educational platform created by {BRAND_OWNER} for Kenyan Competency-Based Curriculum (CBC) schools. It brings together exam result processing, learner records, class timetables, merit lists, digital report cards, and day-to-day teacher workflows in one straightforward workspace.
              </p>
              <p className="text-[var(--mh-muted)]">
                Schools publish verified assessment results so parents and guardians can check official learner progress reports online using the learner&rsquo;s admission number and first name. Teachers also have access to classroom planning tools, CBC curriculum references, and optional digital learning resources.
              </p>
            </GlassCard>

            <GlassCard padding="lg" className="space-y-4">
              <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Who We Serve
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                <div className="rounded-2xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-4 space-y-1">
                  <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">School Leaders</h3>
                  <p className="text-xs text-[var(--mh-muted)] leading-relaxed">
                    Oversee classes, staff allocations, term calendars, exam publication, and school-wide performance summaries.
                  </p>
                </div>
                <div className="rounded-2xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-4 space-y-1">
                  <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Teachers &amp; Learners</h3>
                  <p className="text-xs text-[var(--mh-muted)] leading-relaxed">
                    Prepare CBC lessons, record assessments, generate class reports, and study with guided educational tools.
                  </p>
                </div>
                <div className="rounded-2xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-4 space-y-1">
                  <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Parents &amp; Guardians</h3>
                  <p className="text-xs text-[var(--mh-muted)] leading-relaxed">
                    Verify published exam results privately online and download official PDF report cards when released by the school.
                  </p>
                </div>
              </div>
              <p className="text-xs text-[var(--mh-muted)] pt-1">
                Read our{' '}
                <Link to="/privacy" className="font-bold text-[var(--mh-primary)] hover:underline">
                  Privacy Policy
                </Link>{' '}
                and{' '}
                <Link to="/terms" className="font-bold text-[var(--mh-primary)] hover:underline">
                  Terms &amp; Conditions
                </Link>{' '}
                to learn how learner records are protected, or visit our{' '}
                <Link to="/contact" className="font-bold text-[var(--mh-primary)] hover:underline">
                  Contact page
                </Link>{' '}
                to get in touch.
              </p>
            </GlassCard>
          </div>
        )}

        {page === 'contact' && (
          <div className="space-y-5">
            <GlassCard padding="lg" className="space-y-4">
              <div className="flex items-center gap-2">
                <Mail className="h-5 w-5 text-[var(--mh-primary)]" aria-hidden="true" />
                <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Official Contact Channels
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {CONTACT_EMAILS.map((item) => (
                  <div
                    key={item.email}
                    className="rounded-2xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3.5 space-y-1"
                  >
                    <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {item.label}
                    </p>
                    <a
                      href={`mailto:${item.email}`}
                      className="text-xs font-bold text-[var(--mh-primary)] hover:underline break-all"
                    >
                      {item.email}
                    </a>
                    <p className="text-[11px] font-medium text-[var(--mh-muted)]">{item.note}</p>
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard padding="lg" className="space-y-3 text-sm leading-relaxed">
              <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                How to Get Help Quickly
              </h2>
              <ul className="list-disc pl-5 space-y-2 text-xs sm:text-sm text-[var(--mh-muted)]">
                <li>
                  <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Parents checking exam results:</strong>{' '}
                  Open the{' '}
                  <Link to="/results" className="font-bold text-[var(--mh-primary)] hover:underline">
                    Exam Results Portal
                  </Link>
                  , select your school, and enter the learner&rsquo;s admission number and first name. If results are not visible yet, confirm with the school administration that the exam has been published.
                </li>
                <li>
                  <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Schools onboarding to {BRAND_SITE_NAME}:</strong>{' '}
                  Email our onboarding desk with your school name, county, and preferred contact person to set up your school account.
                </li>
                <li>
                  <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">Privacy &amp; policy requests:</strong>{' '}
                  Contact our support desk for data correction or access requests. See our{' '}
                  <Link to="/privacy" className="font-bold text-[var(--mh-primary)] hover:underline">
                    Privacy Policy
                  </Link>{' '}
                  and{' '}
                  <Link to="/terms" className="font-bold text-[var(--mh-primary)] hover:underline">
                    Terms &amp; Conditions
                  </Link>
                  .
                </li>
              </ul>
            </GlassCard>
          </div>
        )}

        {page === 'support' && (
          <div className="space-y-5">
            <GlassCard padding="lg" className="space-y-4">
              <div className="flex items-center gap-2">
                <Mail className="h-5 w-5 text-[var(--mh-primary)]" aria-hidden="true" />
                <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Contact {BRAND_OWNER} Support
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {CONTACT_EMAILS.map((item) => (
                  <div
                    key={item.email}
                    className="rounded-2xl border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3.5 space-y-1"
                  >
                    <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {item.label}
                    </p>
                    <a
                      href={`mailto:${item.email}`}
                      className="text-xs font-bold text-[var(--mh-primary)] hover:underline break-all"
                    >
                      {item.email}
                    </a>
                    <p className="text-[11px] font-medium text-[var(--mh-muted)]">{item.note}</p>
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard padding="lg" className="space-y-3">
              <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Common Help Topics
              </h2>
              <div className="space-y-3 text-sm leading-relaxed text-[var(--mh-text)]">
                <div className="space-y-1">
                  <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    School Onboarding &amp; Setup
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--mh-muted)]">
                    Head Teachers and Directors of Studies can email our onboarding desk to configure school profiles, CBC learning areas, teacher allocations, and term dates on {BRAND_SITE_NAME}.
                  </p>
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Checking Exam Results as a Parent or Guardian
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--mh-muted)]">
                    Visit the{' '}
                    <Link to="/results-portal" className="font-bold text-[var(--mh-primary)] hover:underline">
                      Parent Results Portal
                    </Link>
                    , provide the learner admission number and first name, and accept the data protection notice to view published CBC results and downloadable report cards.
                  </p>
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Password Resets
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--mh-muted)]">
                    School leadership accounts reset passwords through email OTP verification. Teachers and learners submit password reset requests directly to their Head Teacher inside the school workspace.
                  </p>
                </div>
              </div>
            </GlassCard>
          </div>
        )}

        {page === 'privacy' && (
          <GlassCard padding="lg" className="space-y-5 text-sm leading-relaxed">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[var(--mh-primary)]" aria-hidden="true" />
              <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Kenya Data Protection Act, 2019 Commitment
              </h2>
            </div>

            <section className="space-y-1.5">
              <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                1. Who Operates This Platform
              </h3>
              <p className="text-[var(--mh-muted)]">
                {BRAND_SITE_NAME} ({CANONICAL_ORIGIN}) is developed and operated by {BRAND_OWNER}. Partner schools remain the controllers of their institutional learner, staff, and examination records.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                2. Learner &amp; School Records Protection
              </h3>
              <p className="text-[var(--mh-muted)]">
                Authenticated workspaces, individual learner marks, report cards, staff accounts, wallet transactions, and private messages are never indexed by search engines. Private routes enforce strict authentication and <code>noindex, nofollow</code> directives.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                3. Data Used in the Platform
              </h3>
              <p className="text-[var(--mh-muted)]">
                We process only information necessary to deliver school administration, CBC assessments, parent result verification, digital library access, SMS communications, M-Pesa payment confirmations, and Wafula AI study assistance.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                4. Retention, Access &amp; Privacy Inquiries
              </h3>
              <p className="text-[var(--mh-muted)]">
                Parents, teachers, and school administrators may request clarification, correction, or lawful deletion of personal data through their school or by contacting{' '}
                <a href="mailto:supportdesk@mwalimuhubkenya.co.ke" className="font-bold text-[var(--mh-primary)] hover:underline">
                  supportdesk@mwalimuhubkenya.co.ke
                </a>
                .
              </p>
            </section>
          </GlassCard>
        )}

        {page === 'terms' && (
          <GlassCard padding="lg" className="space-y-5 text-sm leading-relaxed">
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-[var(--mh-primary)]" aria-hidden="true" />
              <h2 className="font-[var(--font-head)] text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Terms of Use for {BRAND_SITE_NAME}
              </h2>
            </div>

            <section className="space-y-1.5">
              <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                1. Authorised School &amp; Personal Use
              </h3>
              <p className="text-[var(--mh-muted)]">
                {BRAND_SITE_NAME} is provided by {BRAND_OWNER} for lawful educational management, teaching preparation, learner study support, and authorised parent access to examination results in Kenya.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                2. Account Responsibility
              </h3>
              <p className="text-[var(--mh-muted)]">
                Users must safeguard login credentials and access only school records they are explicitly authorised to view or edit. Schools are responsible for keeping staff assignments and admission records accurate.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                3. Public Learning Library &amp; Paid Resources
              </h3>
              <p className="text-[var(--mh-muted)]">
                Digital schemes of work, lesson plans, past papers, and revision resources accessed or purchased via the Public Learning Library are licensed for personal or classroom educational use and may not be redistributed commercially without permission.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                4. Wafula AI Guidance
              </h3>
              <p className="text-[var(--mh-muted)]">
                Wafula AI provides educational guidance and drafting support. Teachers and school leaders remain responsible for reviewing lesson plans, assessments, and official communications against KICD and KNEC standards before use.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                5. Questions &amp; Complaints
              </h3>
              <p className="text-[var(--mh-muted)]">
                For terms inquiries or formal complaints, email{' '}
                <a href="mailto:complaints@mwalimuhubkenya.co.ke" className="font-bold text-[var(--mh-primary)] hover:underline">
                  complaints@mwalimuhubkenya.co.ke
                </a>{' '}
                or{' '}
                <a href="mailto:info@mwalimuhubkenya.co.ke" className="font-bold text-[var(--mh-primary)] hover:underline">
                  info@mwalimuhubkenya.co.ke
                </a>
                .
              </p>
            </section>
          </GlassCard>
        )}

        <GlassCard padding="md" className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            <CheckCircle2 className="h-4 w-4 text-[var(--mh-ee)] shrink-0" aria-hidden="true" />
            <span>Explore public Mwalimu Hub resources</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <Link to="/library" className="inline-flex items-center gap-1 rounded-full bg-[var(--mh-bg)] border border-[var(--mh-line)] px-3 py-1.5 hover:border-[var(--mh-primary)] transition-colors">
              <BookOpen className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
              <span>Public Library</span>
            </Link>
            <Link to="/library/schemes-of-work" className="inline-flex items-center gap-1 rounded-full bg-[var(--mh-bg)] border border-[var(--mh-line)] px-3 py-1.5 hover:border-[var(--mh-primary)] transition-colors">
              <FileText className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
              <span>CBC Schemes of Work</span>
            </Link>
            <Link to="/library/lesson-plans" className="inline-flex items-center gap-1 rounded-full bg-[var(--mh-bg)] border border-[var(--mh-line)] px-3 py-1.5 hover:border-[var(--mh-primary)] transition-colors">
              <FileText className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
              <span>CBC Lesson Plans</span>
            </Link>
            <Link to="/wafula" className="inline-flex items-center gap-1 rounded-full bg-[var(--mh-bg)] border border-[var(--mh-line)] px-3 py-1.5 hover:border-[var(--mh-primary)] transition-colors">
              <Sparkles className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
              <span>Wafula AI</span>
            </Link>
            <Link to="/results" className="inline-flex items-center gap-1 rounded-full bg-[var(--mh-bg)] border border-[var(--mh-line)] px-3 py-1.5 hover:border-[var(--mh-primary)] transition-colors">
              <FileText className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
              <span>Results Portal</span>
            </Link>
          </div>
        </GlassCard>
      </main>

      <footer className="border-t border-[var(--mh-line)] bg-[var(--mh-surface)]/70 py-5">
        <div className="mx-auto max-w-4xl px-4 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-[var(--mh-muted)]">
          <span>&copy; {new Date().getFullYear()} {BRAND_OWNER} &middot; {BRAND_SITE_NAME}</span>
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/about" className="hover:text-[var(--mh-primary)] transition-colors">About</Link>
            <Link to="/contact" className="hover:text-[var(--mh-primary)] transition-colors">Contact</Link>
            <Link to="/support" className="hover:text-[var(--mh-primary)] transition-colors">Support</Link>
            <Link to="/privacy" className="hover:text-[var(--mh-primary)] transition-colors">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-[var(--mh-primary)] transition-colors">Terms &amp; Conditions</Link>
            <Link to="/login" className="hover:text-[var(--mh-primary)] transition-colors">Sign In</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
