import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, HelpCircle, Loader2, Mail, MessageSquare, Phone, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import type { Lang } from '../../../i18n/translations';
import type { AdminSectionId } from '../adminTypes';
import { EmptyState, StatusBadge } from '../ui/AdminPrimitives';

type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

interface AdminSupportTicket {
  id: string;
  business_id: string;
  subject: string;
  message: string;
  category: string;
  priority: string;
  status: TicketStatus;
  admin_reply?: string | null;
  created_at: string;
  updated_at?: string;
  business?: {
    id: string;
    name: string;
    email?: string;
    owner_id?: string;
  } | null;
}

export const HelpSupportView: React.FC<{
  lang: Lang;
  onNavigate: (tab: AdminSectionId) => void;
}> = ({ lang, onNavigate }) => {
  const [support, setSupport] = useState<{
    support_email?: string;
    support_phone?: string;
    terms_url?: string;
    privacy_url?: string;
  }>({});
  const [tickets, setTickets] = useState<AdminSupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [ticketFilter, setTicketFilter] = useState<'all' | TicketStatus>('all');
  const [draftStatuses, setDraftStatuses] = useState<Record<string, TicketStatus>>({});
  const [draftReplies, setDraftReplies] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadTickets = async () => {
    setLoadingTickets(true);
    try {
      const res = await apiFetch<{ tickets: AdminSupportTicket[] }>('/api/admin/support-tickets');
      const rows = res.tickets || [];
      setTickets(rows);
      const nextStatuses: Record<string, TicketStatus> = {};
      const nextReplies: Record<string, string> = {};
      for (const t of rows) {
        nextStatuses[t.id] = t.status || 'open';
        nextReplies[t.id] = t.admin_reply || '';
      }
      setDraftStatuses(nextStatuses);
      setDraftReplies(nextReplies);
    } catch {
      // keep silent if migration not applied yet
    } finally {
      setLoadingTickets(false);
    }
  };

  useEffect(() => {
    void apiFetch<{ settings: typeof support }>('/api/admin/settings')
      .then((res) => setSupport(res.settings || {}))
      .catch(() => undefined);
    void loadTickets();
  }, []);

  const handleSaveTicket = async (ticket: AdminSupportTicket) => {
    setSavingId(ticket.id);
    setFeedback(null);
    try {
      const status = draftStatuses[ticket.id] || ticket.status;
      const admin_reply = (draftReplies[ticket.id] ?? '').trim();
      const res = await apiFetch<{ ticket: AdminSupportTicket }>(`/api/admin/support-tickets/${ticket.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, admin_reply }),
      });
      setTickets((prev) =>
        prev.map((item) => (item.id === ticket.id ? { ...item, ...res.ticket, business: item.business } : item))
      );
      setFeedback({
        ok: true,
        msg: lang === 'bn' ? 'সাপোর্ট টিকেট উত্তর ও স্ট্যাটাস সেভ হয়েছে।' : 'Support ticket reply and status saved.',
      });
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to update support ticket.',
      });
    } finally {
      setSavingId(null);
    }
  };

  const filteredTickets = tickets.filter((t) => ticketFilter === 'all' || t.status === ticketFilter);

  const guides = [
    {
      title: lang === 'bn' ? 'পেমেন্ট ভেরিফিকেশন ও কয়েন ক্রেডিট' : 'Payment Verification & Atomic Coins',
      desc:
        lang === 'bn'
          ? 'Platform Settings → Payments & Gateways থেকে পেন্ডিং bKash/Nagad/Manual পেমেন্ট যাচাই করে Approve করলে অটোমেটিক কয়েন ও সাবস্ক্রিপশন যুক্ত হয়।'
          : 'Review pending merchant payments under Platform Settings → Payments & Gateways. Approving atomically credits AI coin packages or activates subscription plans.',
      target: 'settings' as AdminSectionId,
    },
    {
      title: lang === 'bn' ? 'AI প্রোভাইডার ও কয়েন প্রাইসিং' : 'AI Providers & Model Routing',
      desc:
        lang === 'bn'
          ? 'AI Provider Management থেকে Gemini, OpenAI, DeepSeek, বা Groq কী এনক্রিপ্ট করে সেভ করুন এবং Test Connection দিয়ে যাচাই করুন।'
          : 'Configure encrypted API keys for Gemini, OpenAI, DeepSeek, Groq, or custom OpenAI-compatible endpoints, set primary/fallback models, and verify live latency.',
      target: 'ai' as AdminSectionId,
    },
    {
      title: lang === 'bn' ? 'ইউজার ও বিজনেস নিয়ন্ত্রণ' : 'User & Business Governance',
      desc:
        lang === 'bn'
          ? 'যেকোনো মার্চেন্ট বিজনেসে কয়েন যোগ/বিয়োগ, প্ল্যান পরিবর্তন বা অ্যাকাউন্ট সাসপেন্ড করার আগে কনফার্মেশন ও অডিট লগ সংরক্ষিত হয়।'
          : 'Every coin adjustment, subscription override, and suspension action writes an immutable record to audit_logs for compliance.',
      target: 'users' as AdminSectionId,
    },
    {
      title: lang === 'bn' ? 'সিস্টেম লগ ও নিরাপত্তা' : 'Security & Audit Trail',
      desc:
        lang === 'bn'
          ? 'Security & Access থেকে আপনার অ্যাডমিন পাসওয়ার্ড পরিবর্তন করুন এবং System Logs থেকে AI ও Meta ইন্টিগ্রেশনের ত্রুটি দেখুন।'
          : 'Update your Super Admin password via Supabase Auth in Security & Access and inspect AI/Meta webhook events in System Logs.',
      target: 'security' as AdminSectionId,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 bx-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F3F0FF] dark:bg-[#5B35F5]/20 text-[#5B35F5] flex items-center justify-center shrink-0">
            <HelpCircle className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-[#101536] dark:text-white">
              {lang === 'bn' ? 'BeXpar Ai সুপার অ্যাডমিন সহায়তা কেন্দ্র' : 'BeXpar Ai Super Admin Operations Guide'}
            </h2>
            <p className="text-xs text-[#7C8499] mt-0.5">
              {lang === 'bn'
                ? 'মার্চেন্ট সাপোর্ট টিকেট, পরিচালনার নির্দেশিকা এবং বর্তমান পাবলিক সাপোর্ট তথ্য।'
                : 'Manage merchant support tickets, operational workflows, and active platform support channels.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-xs">
          <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F8F9FC] dark:bg-slate-950 border border-[#E6E0FF] dark:border-slate-800">
            <Mail className="w-3.5 h-3.5 text-[#5B35F5]" />
            <span>{support.support_email || 'support@bexpar.ai'}</span>
          </div>
          {support.support_phone && (
            <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F8F9FC] dark:bg-slate-950 border border-[#E6E0FF] dark:border-slate-800">
              <Phone className="w-3.5 h-3.5 text-[#5B35F5]" />
              <span>{support.support_phone}</span>
            </div>
          )}
        </div>
      </div>

      {/* Merchant Support Tickets Queue */}
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#5B35F5]" />
            <h3 className="text-sm font-display font-bold text-[#101536] dark:text-white">
              {lang === 'bn' ? 'মার্চেন্ট সাপোর্ট টিকেট ইনবক্স' : 'Merchant Support Tickets'}
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[#F3F0FF] dark:bg-slate-800 text-[#5B35F5] dark:text-[#A78BFA] text-[11px] font-bold tabular-nums">
              {tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length} Open
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'open', 'in_progress', 'resolved', 'closed'] as const).map((statusKey) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setTicketFilter(statusKey)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                  ticketFilter === statusKey
                    ? 'bg-[#5B35F5] text-white'
                    : 'bg-[#F8F9FC] dark:bg-slate-950 text-[#7C8499] border border-[#E6E0FF] dark:border-slate-800'
                }`}
              >
                {statusKey.replace('_', ' ')}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void loadTickets()}
              className="p-1.5 rounded-lg border border-[#E6E0FF] dark:border-slate-700 text-[#5B35F5]"
              title="Refresh tickets"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingTickets ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-xl px-3 py-2 text-xs font-medium flex items-center gap-2 ${
              feedback.ok
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{feedback.msg}</span>
          </div>
        )}

        {loadingTickets && tickets.length === 0 ? (
          <div className="text-xs text-[#7C8499] py-6 text-center">Loading support tickets...</div>
        ) : filteredTickets.length === 0 ? (
          <EmptyState
            title={lang === 'bn' ? 'কোনো সাপোর্ট টিকেট পাওয়া যায়নি' : 'No support tickets found'}
            subtitle={
              lang === 'bn'
                ? 'মার্চেন্টরা ড্যাশবোর্ডের Settings থেকে সাপোর্ট টিকেট পাঠালে এখানে দেখাবে।'
                : 'Tickets submitted by merchants from User Settings will appear here.'
            }
          />
        ) : (
          <div className="space-y-3">
            {filteredTickets.map((t) => {
              const isSaving = savingId === t.id;
              return (
                <div
                  key={t.id}
                  className="rounded-xl border border-[#E6E0FF] dark:border-slate-800 bg-[#F8F9FC]/60 dark:bg-slate-950/60 p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display font-bold text-sm text-[#101536] dark:text-white">
                          {t.subject}
                        </span>
                        <StatusBadge status={t.status === 'resolved' || t.status === 'closed' ? 'active' : t.status} label={t.status} />
                        <span className="px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px] font-semibold uppercase">
                          {t.category} · {t.priority}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#7C8499]">
                        {t.business?.name || t.business_id}
                        {t.business?.email ? ` (${t.business.email})` : ''} · {new Date(t.created_at).toLocaleString()}
                      </div>
                    </div>

                    <select
                      value={draftStatuses[t.id] || t.status}
                      onChange={(e) =>
                        setDraftStatuses((prev) => ({ ...prev, [t.id]: e.target.value as TicketStatus }))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed">Closed</option>
                    </select>
                  </div>

                  <p className="text-xs text-[#101536] dark:text-slate-200 bg-white dark:bg-slate-900 border border-[#E6E0FF]/70 dark:border-slate-800 rounded-lg p-3 whitespace-pre-wrap">
                    {t.message}
                  </p>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <textarea
                      rows={2}
                      placeholder={lang === 'bn' ? 'মার্চেন্টের জন্য অ্যাডমিন উত্তর লিখুন...' : 'Write admin reply to merchant...'}
                      value={draftReplies[t.id] ?? ''}
                      onChange={(e) => setDraftReplies((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      className="flex-1 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSaveTicket(t)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B35F5] hover:bg-[#4520D9] text-white font-semibold shrink-0 disabled:opacity-60 self-end sm:self-stretch"
                    >
                      {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{isSaving ? 'Saving...' : lang === 'bn' ? 'রিপ্লাই সেভ' : 'Save Reply'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {guides.map((g) => (
          <div
            key={g.title}
            className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card flex flex-col justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-display font-bold text-[#101536] dark:text-white">
                <BookOpen className="w-4 h-4 text-[#5B35F5]" />
                <span>{g.title}</span>
              </div>
              <p className="text-xs text-[#7C8499] dark:text-slate-400 leading-relaxed">{g.desc}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(g.target)}
              className="w-fit px-3.5 py-1.5 rounded-xl bg-[#F3F0FF] dark:bg-slate-800 text-[#5B35F5] dark:text-[#A78BFA] text-xs font-semibold"
            >
              {lang === 'bn' ? 'সেকশনে যান →' : 'Open Module →'}
            </button>
          </div>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card flex items-center gap-3 text-xs text-[#7C8499]">
        <ShieldCheck className="w-4 h-4 text-[#16B66A] shrink-0" />
        <span>
          All Super Admin endpoints require an active authenticated Supabase session with `role = super_admin` and
          automatically record sensitive mutations into `audit_logs`.
        </span>
      </div>
    </div>
  );
};
