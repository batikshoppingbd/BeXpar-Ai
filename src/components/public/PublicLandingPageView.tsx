import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck, ShoppingBag, Star, Truck } from 'lucide-react';
import { apiFetch, formatMoney } from '../../lib/api';
import type { LandingPageItem, Product } from '../../types';

interface PublicLandingData extends LandingPageItem {
  business?: { id: string; name: string; phone?: string; address?: string; logo_url?: string; category?: string };
  product?: Product;
}

export const PublicLandingPageView: React.FC<{ slug: string; onExit?: () => void }> = ({ slug, onExit }) => {
  const [page, setPage] = useState<PublicLandingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedImage, setSelectedImage] = useState('');
  const [qty, setQty] = useState(1);
  const [zone, setZone] = useState<'inside_dhaka' | 'outside_dhaka'>('inside_dhaka');
  const [color, setColor] = useState('');
  const [size, setSize] = useState('');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [district, setDistrict] = useState('');
  const [thana, setThana] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState<{ order_number: string; total_amount: number } | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ page: PublicLandingData }>(`/api/system/public-landing/${encodeURIComponent(slug)}`)
      .then((res) => {
        setPage(res.page);
        const imgs = res.page.gallery_urls || [];
        if (imgs[0]) setSelectedImage(imgs[0]);
        else if (res.page.product?.primary_image_url) setSelectedImage(res.page.product.primary_image_url);
        if (res.page.product?.colors?.[0]) setColor(res.page.product.colors[0]);
        if (res.page.product?.sizes?.[0]) setSize(res.page.product.sizes[0]);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Landing page not found.'))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F0FF] text-slate-600 text-sm">
        <Loader2 className="w-5 h-5 animate-spin mr-2 text-[#5B35F5]" />
        লোড হচ্ছে...
      </div>
    );
  }

  if (!page || error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F3F0FF] p-6 text-center space-y-4">
        <div className="text-lg font-bold text-slate-900">{error || 'পেইজটি পাওয়া যায়নি'}</div>
        {onExit && (
          <button type="button" onClick={onExit} className="px-4 py-2 rounded-xl bg-[#5B35F5] text-white text-xs font-semibold">
            হোম পেজে ফিরুন
          </button>
        )}
      </div>
    );
  }

  const unitPrice = Number(page.discount_price_display ?? page.price_display ?? 0);
  const regularPrice = Number(page.price_display || unitPrice);
  const deliveryCost = zone === 'outside_dhaka' ? Number(page.delivery_outside_dhaka ?? 120) : Number(page.delivery_inside_dhaka ?? 60);
  const subtotal = unitPrice * qty;
  const totalAmount = subtotal + deliveryCost;

  const images = Array.from(
    new Set([...(page.gallery_urls || []), ...(page.product?.images?.map((i) => i.image_url) || [])].filter(Boolean))
  );

  const enabledSections = (page.sections || []).filter((s) => s.enabled !== false);
  const featuresSec = enabledSections.find((s) => s.type === 'features');
  const reviewsSec = enabledSections.find((s) => s.type === 'reviews');
  const faqSec = enabledSections.find((s) => s.type === 'faq');

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch<{ order: { order_number: string; total_amount: number } }>(
        `/api/system/public-landing/${encodeURIComponent(slug)}/orders`,
        {
          method: 'POST',
          body: JSON.stringify({
            customer_name: name,
            customer_phone: phone,
            customer_address: address,
            district,
            thana,
            quantity: qty,
            variant_color: color,
            variant_size: size,
            delivery_zone: zone,
            notes,
          }),
        }
      );
      setOrderSuccess(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'অর্ডার জমা দেওয়া সম্ভব হয়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F7FF] text-slate-900 pb-16">
      {/* Top Merchant Header */}
      <header className="bg-white border-b border-[#E6E0FF] sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {page.business?.logo_url ? (
              <img src={page.business.logo_url} alt={page.business.name} className="w-9 h-9 rounded-xl object-cover" />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-[#5B35F5] text-white flex items-center justify-center font-bold">
                {(page.business?.name || 'B')[0]}
              </div>
            )}
            <div>
              <div className="font-display font-bold text-sm">{page.business?.name || 'BeXpar Store'}</div>
              {page.business?.phone && <div className="text-[11px] text-slate-500 font-mono">হটলাইন: {page.business.phone}</div>}
            </div>
          </div>
          <a
            href="#checkout-form"
            className="px-4 py-2 rounded-xl bg-[#5B35F5] text-white text-xs font-bold shadow-sm hover:bg-[#4924DE]"
          >
            {page.cta_text || 'অর্ডার করুন'}
          </a>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-6 space-y-6">
        {/* Hero Banner */}
        <div className="bg-white border border-[#E6E0FF] rounded-3xl p-5 md:p-8 shadow-sm grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          <div className="space-y-3">
            {page.template_key === 'flash_sale' && (
              <span className="inline-block px-3 py-1 rounded-full bg-rose-50 text-rose-600 text-xs font-bold">
                সীমিত সময়ের ফ্ল্যাশ অফার!
              </span>
            )}
            <h1 className="text-2xl md:text-3xl font-display font-bold leading-snug text-slate-900">
              {page.hero_title || page.title}
            </h1>
            {page.hero_subtitle && <p className="text-sm text-slate-600 leading-relaxed">{page.hero_subtitle}</p>}
            <div className="flex items-baseline gap-3 pt-1">
              <span className="text-3xl font-display font-extrabold text-[#5B35F5]">{formatMoney(unitPrice)}</span>
              {regularPrice > unitPrice && (
                <span className="text-base line-through text-slate-400">{formatMoney(regularPrice)}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-slate-600 pt-1">
              <span className="inline-flex items-center gap-1"><Truck className="w-4 h-4 text-[#5B35F5]" /> ক্যাশ অন ডেলিভারি</span>
              <span className="inline-flex items-center gap-1"><ShieldCheck className="w-4 h-4 text-emerald-600" /> ১০০% অরিজিনাল পণ্য</span>
            </div>
          </div>

          <div className="space-y-2.5">
            {selectedImage && (
              <img src={selectedImage} alt={page.hero_title} className="w-full h-72 object-cover rounded-2xl border border-[#E6E0FF]" />
            )}
            {images.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {images.map((u) => (
                  <button key={u} type="button" onClick={() => setSelectedImage(u)} className={`w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 ${selectedImage === u ? 'border-[#5B35F5]' : 'border-transparent'}`}>
                    <img src={u} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Features Section */}
        {featuresSec && (
          <div className="bg-white border border-[#E6E0FF] rounded-2xl p-6 space-y-3">
            <h2 className="text-lg font-display font-bold text-slate-900">{featuresSec.title}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
              {featuresSec.content.split('\n').filter(Boolean).map((line, i) => (
                <div key={i} className="flex items-start gap-2 p-3 rounded-xl bg-[#F8F7FF]">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Reviews & FAQ */}
        {(reviewsSec || faqSec) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {reviewsSec && (
              <div className="bg-white border border-[#E6E0FF] rounded-2xl p-5 space-y-2.5">
                <h2 className="text-base font-display font-bold flex items-center gap-1.5">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  <span>{reviewsSec.title}</span>
                </h2>
                <div className="space-y-2 text-xs">
                  {reviewsSec.content.split('\n').filter(Boolean).map((r, i) => (
                    <div key={i} className="p-3 rounded-xl bg-[#F8F7FF] text-slate-700">{r}</div>
                  ))}
                </div>
              </div>
            )}
            {faqSec && (
              <div className="bg-white border border-[#E6E0FF] rounded-2xl p-5 space-y-2.5">
                <h2 className="text-base font-display font-bold">{faqSec.title}</h2>
                <div className="space-y-2 text-xs">
                  {faqSec.content.split('\n').filter(Boolean).map((f, i) => (
                    <div key={i} className="p-3 rounded-xl bg-[#F8F7FF] text-slate-700">{f}</div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Direct Checkout Form */}
        <section id="checkout-form" className="bg-white border-2 border-[#5B35F5] rounded-3xl p-6 md:p-8 shadow-lg">
          {orderSuccess ? (
            <div className="text-center py-8 space-y-3">
              <CheckCircle2 className="w-14 h-14 text-emerald-600 mx-auto" />
              <h2 className="text-2xl font-display font-bold text-slate-900">আপনার অর্ডারটি সফলভাবে গৃহীত হয়েছে!</h2>
              <p className="text-sm text-slate-600">
                অর্ডার নম্বর: <strong className="font-mono text-[#5B35F5]">{orderSuccess.order_number}</strong> · মোট বিল:{' '}
                <strong>{formatMoney(orderSuccess.total_amount)}</strong>
              </p>
              <p className="text-xs text-slate-500">শীঘ্রই আমাদের প্রতিনিধি আপনার নম্বরে যোগাযোগ করবেন।</p>
            </div>
          ) : (
            <form onSubmit={handleOrderSubmit} className="space-y-4">
              <div className="flex items-center gap-2 text-lg font-display font-bold text-slate-900">
                <ShoppingBag className="w-5 h-5 text-[#5B35F5]" />
                <span>অর্ডার করতে নিচের ফর্মটি পূরণ করুন</span>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-3">
                  <div>
                    <label className="block font-semibold mb-1">আপনার নাম *</label>
                    <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="পূর্ণ নাম লিখুন" className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0FF]" />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">মোবাইল নম্বর *</label>
                    <input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0FF] font-mono" />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold mb-1">জেলা</label>
                      <input type="text" value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="যেমন: ঢাকা" className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF]" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">থানা / উপজেলা</label>
                      <input type="text" value={thana} onChange={(e) => setThana(e.target.value)} placeholder="যেমন: মিরপুর" className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF]" />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">সম্পূর্ণ ডেলিভারি ঠিকানা *</label>
                    <textarea rows={2} required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="বাসা, রোড ও এলাকার নাম লিখুন" className="w-full px-3.5 py-2 rounded-xl border border-[#E6E0FF]" />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">বিশেষ নোট (ঐচ্ছিক)</label>
                    <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="যদি কোনো নির্দেশনা থাকে" className="w-full px-3.5 py-2 rounded-xl border border-[#E6E0FF]" />
                  </div>
                </div>

                <div className="bg-[#F8F7FF] rounded-2xl p-4 space-y-3 border border-[#E6E0FF]">
                  <div className="font-bold text-sm">অর্ডার সামারি</div>
                  <div className="flex items-center justify-between">
                    <span>পরিমাণ (Quantity)</span>
                    <div className="inline-flex items-center gap-2 bg-white border border-[#E6E0FF] rounded-xl px-2 py-1">
                      <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} className="px-2 font-bold">-</button>
                      <span className="font-mono font-bold">{qty}</span>
                      <button type="button" onClick={() => setQty((q) => q + 1)} className="px-2 font-bold">+</button>
                    </div>
                  </div>

                  {page.product?.colors?.length ? (
                    <div className="flex items-center justify-between gap-2">
                      <span>রঙ (Color)</span>
                      <select value={color} onChange={(e) => setColor(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-white">
                        {page.product.colors.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  ) : null}

                  {page.product?.sizes?.length ? (
                    <div className="flex items-center justify-between gap-2">
                      <span>সাইজ (Size)</span>
                      <select value={size} onChange={(e) => setSize(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-white">
                        {page.product.sizes.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>
                  ) : null}

                  <div className="space-y-1.5 pt-1">
                    <div className="font-semibold">ডেলিভারি এরিয়া নির্বাচন করুন</div>
                    <label className="flex items-center justify-between p-2.5 rounded-xl bg-white border cursor-pointer">
                      <span className="flex items-center gap-2">
                        <input type="radio" checked={zone === 'inside_dhaka'} onChange={() => setZone('inside_dhaka')} />
                        <span>ঢাকার ভেতরে</span>
                      </span>
                      <span className="font-mono font-semibold">{formatMoney(page.delivery_inside_dhaka)}</span>
                    </label>
                    <label className="flex items-center justify-between p-2.5 rounded-xl bg-white border cursor-pointer">
                      <span className="flex items-center gap-2">
                        <input type="radio" checked={zone === 'outside_dhaka'} onChange={() => setZone('outside_dhaka')} />
                        <span>ঢাকার বাইরে (সারা বাংলাদেশ)</span>
                      </span>
                      <span className="font-mono font-semibold">{formatMoney(page.delivery_outside_dhaka)}</span>
                    </label>
                  </div>

                  <div className="border-t border-[#E6E0FF] pt-3 space-y-1.5">
                    <div className="flex justify-between"><span>পণ্যের মূল্য:</span><span className="font-mono">{formatMoney(subtotal)}</span></div>
                    <div className="flex justify-between"><span>ডেলিভারি চার্জ:</span><span className="font-mono">{formatMoney(deliveryCost)}</span></div>
                    <div className="flex justify-between text-base font-bold text-[#5B35F5] pt-1">
                      <span>সর্বমোট বিল (COD):</span>
                      <span className="font-mono">{formatMoney(totalAmount)}</span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl bg-[#5B35F5] hover:bg-[#4924DE] text-white font-bold text-sm shadow-md shadow-[#5B35F5]/25 disabled:opacity-60"
                  >
                    {submitting ? 'অর্ডার প্রসেস হচ্ছে...' : `${page.cta_text || 'অর্ডার কনফার্ম করুন'} (${formatMoney(totalAmount)})`}
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
};
