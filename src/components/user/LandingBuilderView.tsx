import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  LayoutTemplate,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, fileToBase64, formatMoney } from '../../lib/api';
import type { Lang } from '../../i18n/translations';
import type { Business, LandingPageItem, Product } from '../../types';

interface SectionBlock {
  id: string;
  type: 'hero' | 'features' | 'gallery' | 'pricing' | 'reviews' | 'faq' | 'checkout';
  title: string;
  content: string;
  enabled: boolean;
}

const DEFAULT_SECTIONS: SectionBlock[] = [
  { id: 's-hero', type: 'hero', title: 'প্রিমিয়াম কালেকশন ও হিরো ব্যানার', content: 'সেরা মানের পণ্য এখন সরাসরি ঘরে বসে অর্ডার করুন।', enabled: true },
  { id: 's-feat', type: 'features', title: 'কেন আমাদের পণ্যটি সেরা?', content: '১০০% অরিজিনাল কোয়ালিটি\nসারা বাংলাদেশে দ্রুত ক্যাশ অন ডেলিভারি\nপণ্য হাতে পেয়ে দেখে টাকা পরিশোধের সুবিধা', enabled: true },
  { id: 's-gal', type: 'gallery', title: 'প্রোডাক্ট গ্যালারি', content: 'বিস্তারিত ছবি দেখুন', enabled: true },
  { id: 's-price', type: 'pricing', title: 'স্পেশাল অফার প্রাইস', content: 'সীমিত সময়ের জন্য বিশেষ ছাড় চলছে!', enabled: true },
  { id: 's-rev', type: 'reviews', title: 'কাস্টমার রিভিউ', content: 'সাদিয়া আক্তার: প্রোডাক্টের মান সত্যিই অসাধারণ!\nরাফিউল ইসলাম: ২ দিনের মধ্যে ডেলিভারি পেয়েছি।', enabled: true },
  { id: 's-faq', type: 'faq', title: 'সাধারণ জিজ্ঞাসা (FAQ)', content: 'ডেলিভারি সময় কতদিন? ঢাকায় ১-২ দিন ও ঢাকার বাইরে ২-৪ দিন।\nকোনো অগ্রিম টাকা লাগবে? না, সম্পূর্ণ ক্যাশ অন ডেলিভারি।', enabled: true },
  { id: 's-chk', type: 'checkout', title: 'অর্ডার কনফার্মেশন ফর্ম', content: 'সঠিক নাম, ফোন নম্বর ও ঠিকানা দিয়ে অর্ডার সম্পন্ন করুন।', enabled: true },
];

export const LandingBuilderView: React.FC<{ business: Business; lang: Lang }> = ({ business, lang }) => {
  const [pages, setPages] = useState<LandingPageItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedSlug, setCopiedSlug] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPage, setEditingPage] = useState<LandingPageItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [templateKey, setTemplateKey] = useState<'single_product' | 'flash_sale' | 'combo_offer'>('single_product');
  const [customDomain, setCustomDomain] = useState('');
  const [productId, setProductId] = useState('');
  const [heroTitle, setHeroTitle] = useState('');
  const [heroSubtitle, setHeroSubtitle] = useState('');
  const [ctaText, setCtaText] = useState('অর্ডার কনফার্ম করুন');
  const [priceDisplay, setPriceDisplay] = useState('990');
  const [discountPriceDisplay, setDiscountPriceDisplay] = useState('');
  const [insideDhaka, setInsideDhaka] = useState('60');
  const [outsideDhaka, setOutsideDhaka] = useState('120');
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [sections, setSections] = useState<SectionBlock[]>(DEFAULT_SECTIONS);
  const [pixelId, setPixelId] = useState('');
  const [capiEnabled, setCapiEnabled] = useState(true);
  const [isPublished, setIsPublished] = useState(true);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [lpRes, prodRes] = await Promise.all([
        apiFetch<{ pages: LandingPageItem[] }>(`/api/businesses/${business.id}/landing-pages`, { businessId: business.id }),
        apiFetch<{ products: Product[] }>(`/api/businesses/${business.id}/products`, { businessId: business.id }),
      ]);
      setPages(lpRes.pages || []);
      setProducts(prodRes.products || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load landing pages.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [business.id]);

  const openCreateModal = () => {
    setEditingPage(null);
    const firstProd = products[0];
    setTitle('');
    setSlug('');
    setTemplateKey('single_product');
    setCustomDomain('');
    setProductId(firstProd?.id || '');
    setHeroTitle(firstProd?.name || '');
    setHeroSubtitle('');
    setCtaText('অর্ডার কনফার্ম করুন');
    setPriceDisplay(String(firstProd?.regular_price || 990));
    setDiscountPriceDisplay(firstProd?.discount_price ? String(firstProd.discount_price) : '');
    setInsideDhaka('60');
    setOutsideDhaka('120');
    setGalleryUrls(firstProd?.primary_image_url ? [firstProd.primary_image_url] : []);
    setSections(DEFAULT_SECTIONS);
    setPixelId('');
    setCapiEnabled(true);
    setIsPublished(true);
    setModalOpen(true);
  };

  const openEditModal = (page: LandingPageItem) => {
    setEditingPage(page);
    setTitle(page.title);
    setSlug(page.slug);
    setTemplateKey(page.template_key || 'single_product');
    setCustomDomain(page.custom_domain || '');
    setProductId(page.product_id || '');
    setHeroTitle(page.hero_title || page.title);
    setHeroSubtitle(page.hero_subtitle || '');
    setCtaText(page.cta_text || 'অর্ডার কনফার্ম করুন');
    setPriceDisplay(String(page.price_display || 0));
    setDiscountPriceDisplay(page.discount_price_display ? String(page.discount_price_display) : '');
    setInsideDhaka(String(page.delivery_inside_dhaka ?? 60));
    setOutsideDhaka(String(page.delivery_outside_dhaka ?? 120));
    setGalleryUrls(page.gallery_urls || []);
    setSections(
      Array.isArray(page.sections) && page.sections.length > 0
        ? (page.sections as SectionBlock[])
        : DEFAULT_SECTIONS
    );
    setPixelId(page.pixel_id || '');
    setCapiEnabled(page.capi_enabled !== false);
    setIsPublished(page.is_published !== false);
    setModalOpen(true);
  };

  const handleProductPick = (pid: string) => {
    setProductId(pid);
    const found = products.find((p) => p.id === pid);
    if (found) {
      if (!heroTitle) setHeroTitle(found.name);
      setPriceDisplay(String(found.regular_price));
      setDiscountPriceDisplay(found.discount_price ? String(found.discount_price) : '');
      if (found.primary_image_url && !galleryUrls.includes(found.primary_image_url)) {
        setGalleryUrls([found.primary_image_url, ...galleryUrls]);
      }
    }
  };

  const handleUploadImage = async (file: File) => {
    setUploadingImg(true);
    setError('');
    try {
      const base64Data = await fileToBase64(file);
      const res = await apiFetch<{ url: string }>(`/api/businesses/${business.id}/upload`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({
          bucket: 'product-images',
          fileName: file.name,
          base64Data,
          contentType: file.type || 'image/png',
        }),
      });
      if (res.url) {
        setGalleryUrls((prev) => [...prev, res.url]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImg(false);
    }
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sections.length) return;
    const copy = [...sections];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setSections(copy);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        title,
        ...(slug.trim() ? { slug: slug.trim() } : {}),
        template_key: templateKey,
        custom_domain: customDomain,
        product_id: productId || null,
        hero_title: heroTitle || title,
        hero_subtitle: heroSubtitle,
        cta_text: ctaText,
        price_display: Number(priceDisplay || 0),
        discount_price_display: discountPriceDisplay ? Number(discountPriceDisplay) : null,
        delivery_inside_dhaka: Number(insideDhaka || 60),
        delivery_outside_dhaka: Number(outsideDhaka || 120),
        gallery_urls: galleryUrls,
        sections,
        pixel_id: pixelId,
        capi_enabled: capiEnabled,
        is_published: isPublished,
      };
      if (editingPage) {
        await apiFetch(`/api/businesses/${business.id}/landing-pages/${editingPage.id}`, {
          method: 'PATCH',
          businessId: business.id,
          body: JSON.stringify(payload),
        });
        setNotice(lang === 'bn' ? 'ল্যান্ডিং পেজ আপডেট হয়েছে।' : 'Landing page updated.');
      } else {
        await apiFetch(`/api/businesses/${business.id}/landing-pages`, {
          method: 'POST',
          businessId: business.id,
          body: JSON.stringify(payload),
        });
        setNotice(lang === 'bn' ? 'নতুন ল্যান্ডিং পেজ তৈরি হয়েছে!' : 'Landing page published!');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save landing page.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/businesses/${business.id}/landing-pages/${id}`, {
        method: 'DELETE',
        businessId: business.id,
      });
      setNotice(lang === 'bn' ? 'ল্যান্ডিং পেজ ডিলিট হয়েছে।' : 'Landing page deleted.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const getPublicUrl = (pageSlug: string) => `${window.location.origin}/?landing=${encodeURIComponent(pageSlug)}`;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <LayoutTemplate className="w-5 h-5 text-[#5B35F5]" />
            <span>{lang === 'bn' ? 'হাই-কনভার্টিং ল্যান্ডিং পেজ বিল্ডার' : 'Landing Page Builder'}</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {lang === 'bn'
              ? 'সিঙ্গেল প্রোডাক্ট ও ফ্ল্যাশ-সেল ল্যান্ডিং পেজ তৈরি করুন, Meta Pixel ও সরাসরি চেকআউট যুক্ত করুন।'
              : 'Build conversion-optimized single-product checkout pages with Meta Pixel, CAPI & live order sync.'}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B35F5] hover:bg-[#4924DE] text-white text-xs font-semibold shadow-sm shadow-[#5B35F5]/20"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'bn' ? 'নতুন ল্যান্ডিং পেজ' : 'Create Landing Page'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="py-12 flex items-center justify-center text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin mr-2 text-[#5B35F5]" />
          Loading landing pages...
        </div>
      ) : pages.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <LayoutTemplate className="w-10 h-10 text-[#5B35F5]/60 mx-auto" />
          <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {lang === 'bn' ? 'এখনো কোনো ল্যান্ডিং পেজ তৈরি হয়নি' : 'No landing pages created yet'}
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {lang === 'bn'
              ? 'ফেসবুক অ্যাডের জন্য আলাদা সিঙ্গেল-প্রোডাক্ট চেকআউট পেজ বানিয়ে অর্ডার কনভার্শন বাড়ান।'
              : 'Launch dedicated single-product checkout pages for your Meta/TikTok ad campaigns.'}
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B35F5] text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'প্রথম পেজ তৈরি করুন' : 'Create First Page'}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {pages.map((p) => {
            const url = getPublicUrl(p.slug);
            return (
              <div key={p.id} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-display font-bold text-slate-900 dark:text-white">{p.title}</div>
                      <div className="text-[11px] font-mono text-[#5B35F5] dark:text-[#A78BFA]">/p/{p.slug}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        p.is_published
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {p.is_published ? 'Published' : 'Draft'}
                    </span>
                  </div>

                  {p.gallery_urls?.[0] && (
                    <img src={p.gallery_urls[0]} alt={p.title} referrerPolicy="no-referrer" className="w-full h-36 object-cover rounded-xl border border-[#E6E0FF] dark:border-slate-800" />
                  )}

                  <div className="grid grid-cols-3 gap-2 text-center bg-[#F9F7FF] dark:bg-slate-950 rounded-xl p-2.5 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500">Price</div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {formatMoney(p.discount_price_display ?? p.price_display)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Views</div>
                      <div className="font-bold text-slate-900 dark:text-white">{p.views_count || 0}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Orders</div>
                      <div className="font-bold text-[#5B35F5] dark:text-[#A78BFA]">{p.orders_count || 0}</div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-[#E6E0FF]/60 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-[11px] bg-[#F8F9FC] dark:bg-slate-950 border border-[#E6E0FF] dark:border-slate-800 rounded-xl px-2.5 py-1.5">
                    <span className="font-mono truncate flex-1 text-slate-600 dark:text-slate-300">{url}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(url);
                        setCopiedSlug(p.slug);
                        setTimeout(() => setCopiedSlug(''), 1800);
                      }}
                      className="text-[#5B35F5] shrink-0"
                      title="Copy Link"
                    >
                      {copiedSlug === p.slug ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#F3F0FF] dark:bg-slate-800 text-[#5B35F5] dark:text-[#A78BFA] text-xs font-semibold"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => openEditModal(p)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#E6E0FF] dark:border-slate-700 text-xs font-semibold"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(p.id)}
                      className="ml-auto p-1.5 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Builder Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E6E0FF] dark:border-slate-800 pb-3">
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                {editingPage ? `Edit: ${editingPage.title}` : lang === 'bn' ? 'নতুন ল্যান্ডিং পেজ তৈরি' : 'Create Landing Page'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">Page Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Premium Batik 3-Piece"
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">URL Slug</label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="auto-generated if blank"
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Template Style</label>
                <select
                  value={templateKey}
                  onChange={(e) => setTemplateKey(e.target.value as typeof templateKey)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="single_product">Single Product Offer</option>
                  <option value="flash_sale">Flash Sale Countdown</option>
                  <option value="combo_offer">Combo / Bundle Deal</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Linked Catalog Product</label>
                <select
                  value={productId}
                  onChange={(e) => handleProductPick(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">-- Select Product --</option>
                  {products.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name} ({formatMoney(pr.discount_price ?? pr.regular_price)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Custom Domain (Optional)</label>
                <input
                  type="text"
                  value={customDomain}
                  onChange={(e) => setCustomDomain(e.target.value)}
                  placeholder="offer.yourshop.com"
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Hero Headline *</label>
                <input
                  type="text"
                  required
                  value={heroTitle}
                  onChange={(e) => setHeroTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">CTA Button Text</label>
                <input
                  type="text"
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Hero Subheadline</label>
              <input
                type="text"
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                placeholder="১০০% গ্যারান্টিযুক্ত প্রিমিয়াম পণ্য — সরাসরি আপনার ঠিকানায়"
                className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold mb-1">Regular Price (৳)</label>
                <input type="number" value={priceDisplay} onChange={(e) => setPriceDisplay(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Offer Price (৳)</label>
                <input type="number" value={discountPriceDisplay} onChange={(e) => setDiscountPriceDisplay(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Inside Dhaka (৳)</label>
                <input type="number" value={insideDhaka} onChange={(e) => setInsideDhaka(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Outside Dhaka (৳)</label>
                <input type="number" value={outsideDhaka} onChange={(e) => setOutsideDhaka(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
            </div>

            {/* Product Gallery Images */}
            <div className="rounded-xl border border-[#E6E0FF] dark:border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Image Gallery ({galleryUrls.length})</span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F3F0FF] dark:bg-slate-800 text-[#5B35F5] cursor-pointer font-semibold">
                  {uploadingImg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>Upload Image</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadImage(f);
                    }}
                  />
                </label>
              </div>
              {galleryUrls.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {galleryUrls.map((u, i) => (
                    <div key={`${u}-${i}`} className="relative w-16 h-16 rounded-lg overflow-hidden border">
                      <img src={u} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setGalleryUrls(galleryUrls.filter((_, idx) => idx !== i))}
                        className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-rose-600 text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section Ordering & Content */}
            <div className="rounded-xl border border-[#E6E0FF] dark:border-slate-800 p-3 space-y-2.5">
              <div className="font-semibold">Page Sections (Reorder / Toggle / Edit Copy)</div>
              <div className="space-y-2">
                {sections.map((sec, idx) => (
                  <div key={sec.id} className="rounded-xl bg-[#F8F9FC] dark:bg-slate-950 border border-[#E6E0FF] dark:border-slate-800 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 font-semibold">
                        <input
                          type="checkbox"
                          checked={sec.enabled}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item))
                            )
                          }
                        />
                        <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-[#F3F0FF] dark:bg-slate-800 text-[#5B35F5]">
                          {sec.type}
                        </span>
                        <input
                          type="text"
                          value={sec.title}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                            )
                          }
                          className="bg-transparent border-b border-transparent focus:border-[#5B35F5] outline-none"
                        />
                      </label>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => moveSection(idx, -1)} className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800">
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => moveSection(idx, 1)} className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800">
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={sec.content}
                      onChange={(e) =>
                        setSections((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, content: e.target.value } : item))
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E0FF] dark:border-slate-800 bg-white dark:bg-slate-900 text-[11px]"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <input
                type="text"
                placeholder="Meta Pixel ID (Optional)"
                value={pixelId}
                onChange={(e) => setPixelId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={capiEnabled} onChange={(e) => setCapiEnabled(e.target.checked)} />
                <span>Send Server-Side CAPI Purchase</span>
              </label>
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} />
                <span>Published (Live)</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E6E0FF] dark:border-slate-800">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-[#5B35F5] text-white font-semibold disabled:opacity-60">
                {saving ? 'Saving...' : 'Save & Publish'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
