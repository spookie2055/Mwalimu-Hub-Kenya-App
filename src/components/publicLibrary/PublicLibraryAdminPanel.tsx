import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, BookOpen, Megaphone, Plus, ShieldAlert, Star, Trash2, Upload } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import {
  wafulaApi,
  type PublicLibraryAccessModel,
  type PublicLibraryAdType,
  type PublicLibraryAudience,
  type PublicLibraryCategory,
  type PublicLibraryItem,
  type PublicLibraryPurchaseSummary,
  type PublicLibraryVerificationStatus,
} from '../../lib/wafulaApi';
import { buildProductPath } from '../../lib/marketplaceSeo';
import { GlassCard } from '../ui/GlassCard';

export function PublicLibraryAdminPanel() {
  const { showToast: toast } = useToast();
  const [resources, setResources] = useState<PublicLibraryItem[]>([]);
  const [purchases, setPurchases] = useState<PublicLibraryPurchaseSummary[]>([]);
  const [stats, setStats] = useState({
    totalResources: 0,
    publishedResources: 0,
    verifiedResources: 0,
    pendingVerification: 0,
    sponsoredResources: 0,
    featuredResources: 0,
    totalViews: 0,
    totalDownloads: 0,
    verifiedSalesKes: 0,
    verifiedSalesCount: 0,
    totalTaxWithheldKes: 0,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [fullDescription, setFullDescription] = useState('');
  const [category, setCategory] = useState<PublicLibraryCategory>('schemes_of_work');
  const [audience, setAudience] = useState<PublicLibraryAudience>('teaching');
  const [verificationStatus, setVerificationStatus] =
    useState<PublicLibraryVerificationStatus>('verified');
  const [kicdApproved, setKicdApproved] = useState(false);
  const [kicdApprovalRef, setKicdApprovalRef] = useState('');
  const [adType, setAdType] = useState<PublicLibraryAdType>('none');
  const [sponsorLabel, setSponsorLabel] = useState('');
  const [gradeLevel, setGradeLevel] = useState('Grade 7');
  const [learningArea, setLearningArea] = useState('Mathematics');
  const [term, setTerm] = useState('');
  const [academicYear, setAcademicYear] = useState('');
  const [contentsSummary, setContentsSummary] = useState('');
  const [learningOutcomes, setLearningOutcomes] = useState('');
  const [productType, setProductType] = useState<'digital_read' | 'digital_download' | 'online_course'>('digital_read');
  const [format, setFormat] = useState('PDF');
  const [authorOrPublisher, setAuthorOrPublisher] = useState('Hart Technologies');
  const [copyrightHolder, setCopyrightHolder] = useState('Hart Technologies');
  const [licenseType, setLicenseType] = useState('All rights reserved');
  const [accessModel, setAccessModel] = useState<PublicLibraryAccessModel>('free');
  const [priceKes, setPriceKes] = useState(0);
  const [previewText, setPreviewText] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [isFeatured, setIsFeatured] = useState(false);
  const [isPublished, setIsPublished] = useState(false);
  const [fileName, setFileName] = useState('');
  const [fileBase64, setFileBase64] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await wafulaApi.listAdminPublicLibrary();
      if (res.ok) {
        setResources(res.resources ?? []);
        setPurchases(res.purchases ?? []);
        setStats({
          ...res.stats,
          verifiedResources: res.stats.verifiedResources ?? 0,
          pendingVerification: res.stats.pendingVerification ?? 0,
          sponsoredResources: res.stats.sponsoredResources ?? 0,
          totalTaxWithheldKes:
            (res.stats as { totalTaxWithheldKes?: number }).totalTaxWithheldKes ?? 0,
        });
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load marketplace manager.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleFilePick = (file: File | null) => {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      toast('Max upload size is 12 MB.', 'error');
      return;
    }
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setFileBase64(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleCreate = async () => {
    if (!title.trim()) {
      toast('Resource title is required.', 'error');
      return;
    }
    if (kicdApproved && !kicdApprovalRef.trim()) {
      toast('Enter the documented KICD approval reference before marking KICD Approved.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await wafulaApi.createAdminPublicLibraryResource({
        title,
        slug: slug.trim() || undefined,
        shortDescription,
        fullDescription,
        category,
        audience,
        verificationStatus,
        kicdApproved: Boolean(kicdApproved && kicdApprovalRef.trim()),
        kicdApprovalRef: kicdApprovalRef.trim(),
        adType,
        isSponsored: adType !== 'none',
        sponsorLabel: adType !== 'none' ? sponsorLabel.trim() : '',
        gradeLevel,
        learningArea,
        term,
        academicYear,
        contentsSummary,
        learningOutcomes,
        productType,
        format,
        authorOrPublisher,
        copyrightHolder,
        licenseType,
        accessModel,
        priceKes: accessModel === 'free' || accessModel === 'open_external' ? 0 : priceKes,
        previewText,
        externalUrl,
        thumbnailUrl,
        isFeatured,
        isPublished,
        fileName,
        fileBase64: fileBase64 || undefined,
      });
      if (res.ok) {
        toast('Marketplace resource added.', 'success');
        setTitle('');
        setSlug('');
        setShortDescription('');
        setFullDescription('');
        setTerm('');
        setAcademicYear('');
        setContentsSummary('');
        setLearningOutcomes('');
        setPreviewText('');
        setExternalUrl('');
        setThumbnailUrl('');
        setFileName('');
        setFileBase64('');
        setKicdApproved(false);
        setKicdApprovalRef('');
        setAdType('none');
        setSponsorLabel('');
        void load();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create resource.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleFlag = async (
    item: PublicLibraryItem,
    patch: {
      isPublished?: boolean;
      isFeatured?: boolean;
      verificationStatus?: PublicLibraryVerificationStatus;
      adType?: PublicLibraryAdType;
    }
  ) => {
    try {
      await wafulaApi.updateAdminPublicLibraryResource(item.id, patch);
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await wafulaApi.deleteAdminPublicLibraryResource(id);
      toast('Resource deleted.', 'success');
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Live Public', value: `${stats.publishedResources} / ${stats.totalResources}` },
          { label: 'Verified / Pending', value: `${stats.verifiedResources} / ${stats.pendingVerification}` },
          { label: 'Sponsored / Ads', value: stats.sponsoredResources },
          { label: 'Verified Sales', value: `KSh ${stats.verifiedSalesKes.toLocaleString('en-KE')} (${stats.verifiedSalesCount})` },
        ].map((s) => (
          <GlassCard key={s.label} padding="sm">
            <p className="text-[11px] font-bold text-[var(--mh-muted)]">{s.label}</p>
            <p className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] mt-0.5">{s.value}</p>
          </GlassCard>
        ))}
      </div>

      <GlassCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
            <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">
              Add Mwalimu Hub Library Listing
            </h3>
          </div>
          <span className="text-[10.5px] font-bold text-[var(--mh-muted)]">
            Pending/rejected items stay hidden from public search &amp; sitemap
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title *" className="!min-h-[40px] !text-xs" />
          <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="URL slug (optional, auto-unique)" className="!min-h-[40px] !text-xs" />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as PublicLibraryCategory)}
            aria-label="Category"
            className="!min-h-[40px] !text-xs"
          >
            <optgroup label="Teaching Resources">
              <option value="schemes_of_work">Schemes of Work</option>
              <option value="lesson_plans">Lesson Plans</option>
              <option value="teaching_notes">Teaching Notes</option>
              <option value="records_of_work">Records of Work</option>
              <option value="teaching_aids">Teaching &amp; Learning Aids</option>
              <option value="cbc_curriculum">CBC Curriculum Resources</option>
              <option value="teacher_development">Teacher Professional Development</option>
              <option value="teacher_courses">E-Courses for Teachers</option>
              <option value="online_courses">Online Courses (General)</option>
              <option value="teacher_resources">Other Instructional Materials</option>
            </optgroup>
            <optgroup label="Learning Resources">
              <option value="digital_textbooks">Textbooks</option>
              <option value="set_books">Set Books</option>
              <option value="past_papers">Past Examination Papers</option>
              <option value="examinations">Termly Examinations</option>
              <option value="learner_revision">Revision Papers</option>
              <option value="marking_schemes">Marking Schemes</option>
              <option value="study_notes">Study Notes</option>
              <option value="ebooks">E-Books</option>
              <option value="learner_courses">Learner E-Courses</option>
              <option value="general_education">Other Learning Materials</option>
            </optgroup>
          </select>
          <select
            value={audience}
            onChange={(e) => setAudience(e.target.value as PublicLibraryAudience)}
            aria-label="Marketplace audience"
            className="!min-h-[40px] !text-xs"
          >
            <option value="teaching">Audience: Teaching</option>
            <option value="learning">Audience: Learning</option>
            <option value="both">Audience: Teaching &amp; Learning</option>
          </select>
          <select
            value={verificationStatus}
            onChange={(e) => setVerificationStatus(e.target.value as PublicLibraryVerificationStatus)}
            aria-label="Verification status"
            className="!min-h-[40px] !text-xs"
          >
            <option value="verified">Verification: Verified</option>
            <option value="unverified">Verification: Unverified (Community)</option>
            <option value="pending">Verification: Pending Review (Hidden)</option>
            <option value="rejected">Verification: Rejected (Hidden)</option>
          </select>
          <select
            value={adType}
            onChange={(e) => setAdType(e.target.value as PublicLibraryAdType)}
            aria-label="Promotion type"
            className="!min-h-[40px] !text-xs"
          >
            <option value="none">Placement: Organic</option>
            <option value="sponsored">Placement: Sponsored Listing</option>
            <option value="advertisement">Placement: Advertisement</option>
          </select>
          {adType !== 'none' && (
            <input
              value={sponsorLabel}
              onChange={(e) => setSponsorLabel(e.target.value)}
              placeholder="Sponsor display name (optional)"
              className="!min-h-[40px] !text-xs"
            />
          )}
          <select value={accessModel} onChange={(e) => setAccessModel(e.target.value as PublicLibraryAccessModel)} className="!min-h-[40px] !text-xs">
            <option value="free">Free (View-Only)</option>
            <option value="free_preview_paid">Free preview + Paid full (View-Only)</option>
            <option value="paid_read">Paid in-app access (View-Only)</option>
            <option value="paid_download">Legacy paid access (View-Only)</option>
            <option value="open_external">Embed reference (In-App)</option>
          </select>
          <input value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)} placeholder="Grade level" className="!min-h-[40px] !text-xs" />
          <input value={learningArea} onChange={(e) => setLearningArea(e.target.value)} placeholder="Learning area" className="!min-h-[40px] !text-xs" />
          <select value={term} onChange={(e) => setTerm(e.target.value)} className="!min-h-[40px] !text-xs">
            <option value="">Term (optional)</option>
            <option value="Term 1">Term 1</option>
            <option value="Term 2">Term 2</option>
            <option value="Term 3">Term 3</option>
          </select>
          <input value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="Academic year (e.g. 2026)" className="!min-h-[40px] !text-xs" />
          <select value={productType} onChange={(e) => setProductType(e.target.value as 'digital_read' | 'digital_download' | 'online_course')} className="!min-h-[40px] !text-xs">
            <option value="digital_read">Digital View-Only Resource</option>
            <option value="online_course">Online Course (E-Course)</option>
            <option value="digital_download">Digital Download (Future)</option>
          </select>
          <input value={format} onChange={(e) => setFormat(e.target.value)} placeholder="Format (PDF, ePub…)" className="!min-h-[40px] !text-xs" />
          <input value={authorOrPublisher} onChange={(e) => setAuthorOrPublisher(e.target.value)} placeholder="Author / Publisher" className="!min-h-[40px] !text-xs" />
          <input value={copyrightHolder} onChange={(e) => setCopyrightHolder(e.target.value)} placeholder="Copyright holder" className="!min-h-[40px] !text-xs" />
          <input value={licenseType} onChange={(e) => setLicenseType(e.target.value)} placeholder="License (e.g. CC BY 4.0)" className="!min-h-[40px] !text-xs" />
          <input
            type="number"
            min={0}
            value={priceKes}
            onChange={(e) => setPriceKes(Number(e.target.value) || 0)}
            placeholder="Price (KSh)"
            className="!min-h-[40px] !text-xs"
            disabled={accessModel === 'free' || accessModel === 'open_external'}
          />
          <input value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} placeholder="External URL (https://…)" className="!min-h-[40px] !text-xs" />
          <input value={thumbnailUrl} onChange={(e) => setThumbnailUrl(e.target.value)} placeholder="Cover thumbnail URL" className="!min-h-[40px] !text-xs" />
        </div>

        <div className="rounded-xl bg-slate-50 border border-[var(--mh-line)] p-2.5 flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1.5 font-bold text-[var(--mh-navy)]">
            <input
              type="checkbox"
              checked={kicdApproved}
              onChange={(e) => setKicdApproved(e.target.checked)}
            />
            Documented KICD Approval
          </label>
          {kicdApproved && (
            <input
              value={kicdApprovalRef}
              onChange={(e) => setKicdApprovalRef(e.target.value)}
              placeholder="Required KICD approval reference *"
              className="flex-1 min-w-[200px] !min-h-[36px] !text-xs"
            />
          )}
          <span className="text-[10.5px] font-medium text-[var(--mh-muted)]">
            Never claim KICD approval without a documented reference.
          </span>
        </div>

        <input value={shortDescription} onChange={(e) => setShortDescription(e.target.value)} placeholder="Short summary" className="w-full !min-h-[40px] !text-xs" />
        <textarea rows={2} value={fullDescription} onChange={(e) => setFullDescription(e.target.value)} placeholder="Full description" className="w-full !text-xs" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <textarea rows={2} value={contentsSummary} onChange={(e) => setContentsSummary(e.target.value)} placeholder="Actual contents included (optional)" className="w-full !text-xs" />
          <textarea rows={2} value={learningOutcomes} onChange={(e) => setLearningOutcomes(e.target.value)} placeholder="Learning outcomes (optional)" className="w-full !text-xs" />
        </div>
        <textarea rows={2} value={previewText} onChange={(e) => setPreviewText(e.target.value)} placeholder="Optional free preview excerpt" className="w-full !text-xs" />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
              <span>{fileName || 'Upload file (PDF/DOC/IMG, ≤12 MB)'}</span>
              <input type="file" className="sr-only" onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)} />
            </label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} /> Publish immediately</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} /> Featured</label>
          </div>
          <button type="button" disabled={saving} onClick={() => void handleCreate()} className="btn-primary !min-h-[40px] !px-4 !text-xs inline-flex items-center gap-1">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {saving ? 'Saving…' : 'Add Resource'}
          </button>
        </div>
      </GlassCard>

      <GlassCard padding="md" className="space-y-2.5">
        <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">Catalogue ({resources.length})</h3>
        {loading ? (
          <p className="text-xs font-semibold text-[var(--mh-muted)] py-4">Loading…</p>
        ) : resources.length === 0 ? (
          <p className="text-xs font-semibold text-[var(--mh-muted)] py-4">No marketplace resources added yet.</p>
        ) : (
          <div className="space-y-2">
            {resources.map((r) => {
              const isVerified = r.verificationStatus === 'verified';
              const isSponsored = Boolean(r.isSponsored || (r.adType && r.adType !== 'none'));
              return (
                <div key={r.id} className="p-3 rounded-xl border border-[var(--mh-line)] bg-white flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-extrabold text-[var(--mh-navy)] truncate">{r.title}</p>
                    <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                      {r.gradeLevel} · {r.learningArea} · {r.priceKes > 0 ? `KSh ${r.priceKes}` : 'Free'} · {r.viewCount} views · {r.verificationStatus || 'unverified'}
                      {isSponsored ? ` · ${r.adType === 'advertisement' ? 'Ad' : 'Sponsored'}` : ''}
                    </p>
                    <p className="text-[10.5px] font-mono text-[#1e40af] truncate">
                      {buildProductPath(r)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void toggleFlag(r, {
                          verificationStatus: isVerified ? 'unverified' : 'verified',
                        })
                      }
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold inline-flex items-center gap-1 ${
                        isVerified ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {isVerified ? <BadgeCheck className="h-3 w-3" aria-hidden="true" /> : <ShieldAlert className="h-3 w-3" aria-hidden="true" />}
                      {isVerified ? 'Verified' : 'Verify'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void toggleFlag(r, {
                          adType: isSponsored ? 'none' : 'sponsored',
                        })
                      }
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold inline-flex items-center gap-1 ${
                        isSponsored ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <Megaphone className="h-3 w-3" aria-hidden="true" />
                      {isSponsored ? 'Sponsored' : 'Sponsor'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleFlag(r, { isFeatured: !r.isFeatured })}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold inline-flex items-center gap-1 ${r.isFeatured ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-600'}`}
                    >
                      <Star className="h-3 w-3" aria-hidden="true" /> {r.isFeatured ? 'Featured' : 'Feature'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleFlag(r, { isPublished: !r.isPublished })}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${r.isPublished ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}
                    >
                      {r.isPublished ? 'Published' : 'Draft'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(r.id)}
                      className="h-8 w-8 min-h-0 rounded-lg bg-rose-50 text-rose-600 inline-flex items-center justify-center"
                      aria-label="Delete resource"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      {purchases.length > 0 && (
        <GlassCard padding="md" className="space-y-2">
          <h3 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)]">Recent Purchases</h3>
          <div className="space-y-1.5">
            {purchases.slice(0, 20).map((p) => (
              <div key={p.id} className="text-xs flex flex-wrap justify-between gap-2 border-b border-[var(--mh-line)] pb-1.5">
                <span className="font-bold text-[var(--mh-navy)]">{p.resourceTitle}</span>
                <span className="font-semibold text-[var(--mh-muted)]">{p.buyerPhoneMasked} · KSh {p.amountKes} · {p.status}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
}
