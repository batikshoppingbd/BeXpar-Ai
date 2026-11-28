import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Loader2,
  MessageSquareText,
  PhoneCall,
  Plus,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { Business, SmsConfig, SmsTemplate, VoiceCallConfig } from '../../types';
import type { Lang } from '../../i18n/translations';

interface KnowledgeItem {
  id: string;
  category: string;
  title: string;
  content: string;
  is_enabled: boolean;
  created_at: string;
}

interface AiStudioViewProps {
  business: Business;
  lang: Lang;
}

export const AiStudioView: React.FC<AiStudioViewProps> = ({ business, lang }) => {
  const [tab, setTab] = useState<'settings' | 'kb' | 'sms' | 'voice'>('settings');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // AI Settings state
  const [agentName, setAgentName] = useState('BeXpar Assistant');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [aiLanguage, setAiLanguage] = useState('bn-en');
  const [replyTone, setReplyTone] = useState('friendly_professional');
  const [systemInstructions, setSystemInstructions] = useState('');
  const [businessRules, setBusinessRules] = useState('');
  const [autoReply, setAutoReply] = useState(true);
  const [humanHandover, setHumanHandover] = useState(true);
  const [orderCollection, setOrderCollection] = useState(true);
  const [defaultDelivery, setDefaultDelivery] = useState(60);

  // Knowledge Base state
  const [kbItems, setKbItems] = useState<KnowledgeItem[]>([]);
  const [kbSearch, setKbSearch] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('faq');
  const [newContent, setNewContent] = useState('');

  // SMS Automation state
  const [smsConfig, setSmsConfig] = useState<SmsConfig>({
    provider: 'bulksmsbd',
    sender_id: '',
    api_url: '',
    is_active: false,
    auto_send_on_order: true,
  });
  const [smsApiKey, setSmsApiKey] = useState('');
  const [smsApiSecret, setSmsApiSecret] = useState('');
  const [smsTemplates, setSmsTemplates] = useState<SmsTemplate[]>([]);
  const [smsLogs, setSmsLogs] = useState<Array<Record<string, unknown>>>([]);
  const [testSmsPhone, setTestSmsPhone] = useState('');
  const [testSmsBody, setTestSmsBody] = useState('BeXpar AI Test SMS: Gateway connected successfully.');
  const [checkingBalance, setCheckingBalance] = useState(false);
  const [sendingTestSms, setSendingTestSms] = useState(false);

  // Voice Verification state
  const [voiceConfig, setVoiceConfig] = useState<VoiceCallConfig>({
    provider: 'twilio',
    caller_id: '',
    api_url: '',
    account_sid: '',
    is_active: false,
    auto_call_new_orders: false,
    max_retries: 2,
    call_language: 'bn',
    script_template:
      'আসসালামু আলাইকুম {customer_name}, {business_name} থেকে আপনার {order_number} অর্ডারটি ({total_amount} টাকা) কনফার্ম করতে ১ চাপুন, বাতিল করতে ২ চাপুন।',
  });
  const [voiceAuthToken, setVoiceAuthToken] = useState('');
  const [voiceLogs, setVoiceLogs] = useState<Array<Record<string, unknown>>>([]);

  const loadAll = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [sRes, kbRes, smsRes, voiceRes] = await Promise.all([
        apiFetch<{ settings: Record<string, unknown> }>(`/api/businesses/${business.id}/ai-settings`, {
          businessId: business.id,
        }),
        apiFetch<{ items: KnowledgeItem[] }>(`/api/businesses/${business.id}/knowledge-base`, {
          businessId: business.id,
        }),
        apiFetch<{ config: SmsConfig | null; templates: SmsTemplate[]; logs: Array<Record<string, unknown>> }>(
          `/api/businesses/${business.id}/sms/overview`,
          { businessId: business.id }
        ).catch(() => null),
        apiFetch<{ config: VoiceCallConfig | null; logs: Array<Record<string, unknown>> }>(
          `/api/businesses/${business.id}/voice/overview`,
          { businessId: business.id }
        ).catch(() => null),
      ]);

      const s = sRes.settings || {};
      setAgentName(String(s.agent_name || 'BeXpar Assistant'));
      setWelcomeMessage(String(s.welcome_message || ''));
      setAiLanguage(String(s.language || 'bn-en'));
      setReplyTone(String(s.reply_tone || 'friendly_professional'));
      setSystemInstructions(String(s.system_instructions || ''));
      setBusinessRules(String(s.business_rules || ''));
      setAutoReply(s.auto_reply_enabled !== false);
      setHumanHandover(s.human_handover_enabled !== false);
      setOrderCollection(s.order_collection_enabled !== false);
      const rules = (s.order_collection_rules || {}) as { default_delivery_charge?: number };
      setDefaultDelivery(Number(rules.default_delivery_charge ?? 60));
      setKbItems(kbRes.items || []);

      if (smsRes) {
        if (smsRes.config) setSmsConfig(smsRes.config);
        setSmsTemplates(smsRes.templates || []);
        setSmsLogs(smsRes.logs || []);
      }
      if (voiceRes) {
        if (voiceRes.config) setVoiceConfig(voiceRes.config);
        setVoiceLogs(voiceRes.logs || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [business.id]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice('');
    setErrorMsg('');
    try {
      await apiFetch(`/api/businesses/${business.id}/ai-settings`, {
        method: 'PUT',
        businessId: business.id,
        body: JSON.stringify({
          agent_name: agentName,
          welcome_message: welcomeMessage,
          language: aiLanguage,
          reply_tone: replyTone,
          system_instructions: systemInstructions,
          business_rules: businessRules,
          auto_reply_enabled: autoReply,
          human_handover_enabled: humanHandover,
          order_collection_enabled: orderCollection,
          order_collection_rules: {
            require_name: true,
            require_phone: true,
            require_address: true,
            default_delivery_charge: Number(defaultDelivery),
          },
          is_available: true,
        }),
      });
      setSavedNotice('AI Agent settings saved.');
      setTimeout(() => setSavedNotice(''), 2500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save AI settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddKb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    await apiFetch(`/api/businesses/${business.id}/knowledge-base`, {
      method: 'POST',
      businessId: business.id,
      body: JSON.stringify({
        category: newCategory,
        title: newTitle,
        content: newContent,
        is_enabled: true,
      }),
    });
    setNewTitle('');
    setNewContent('');
    void loadAll();
  };

  const toggleKb = async (item: KnowledgeItem) => {
    await apiFetch(`/api/businesses/${business.id}/knowledge-base/${item.id}`, {
      method: 'PATCH',
      businessId: business.id,
      body: JSON.stringify({ is_enabled: !item.is_enabled }),
    });
    void loadAll();
  };

  const deleteKb = async (id: string) => {
    await apiFetch(`/api/businesses/${business.id}/knowledge-base/${id}`, {
      method: 'DELETE',
      businessId: business.id,
    });
    void loadAll();
  };

  const handleSaveSmsConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSavedNotice('');
    try {
      const res = await apiFetch<{ config: SmsConfig }>(`/api/businesses/${business.id}/sms/config`, {
        method: 'PUT',
        businessId: business.id,
        body: JSON.stringify({
          ...smsConfig,
          ...(smsApiKey.trim() ? { api_key: smsApiKey.trim() } : {}),
          ...(smsApiSecret.trim() ? { api_secret: smsApiSecret.trim() } : {}),
        }),
      });
      setSmsConfig(res.config);
      setSmsApiKey('');
      setSmsApiSecret('');
      setSavedNotice('SMS Gateway configuration saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save SMS configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSmsTemplate = async (tpl: SmsTemplate) => {
    setErrorMsg('');
    setSavedNotice('');
    try {
      await apiFetch(`/api/businesses/${business.id}/sms/templates`, {
        method: 'PUT',
        businessId: business.id,
        body: JSON.stringify(tpl),
      });
      setSavedNotice(`Template "${tpl.title}" updated.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Template update failed.');
    }
  };

  const handleSendTestSms = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingTestSms(true);
    setErrorMsg('');
    setSavedNotice('');
    try {
      await apiFetch(`/api/businesses/${business.id}/sms/test`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({ phone: testSmsPhone, message: testSmsBody }),
      });
      setSavedNotice(`Test SMS sent to ${testSmsPhone}!`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'SMS test failed.');
    } finally {
      setSendingTestSms(false);
    }
  };

  const handleCheckSmsBalance = async () => {
    setCheckingBalance(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ balance: string }>(`/api/businesses/${business.id}/sms/balance`, {
        method: 'POST',
        businessId: business.id,
      });
      setSmsConfig((prev) => ({ ...prev, balance_cache: res.balance }));
      setSavedNotice(`SMS Gateway Balance: ${res.balance}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Balance check failed.');
    } finally {
      setCheckingBalance(false);
    }
  };

  const handleSaveVoiceConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSavedNotice('');
    try {
      const res = await apiFetch<{ config: VoiceCallConfig }>(`/api/businesses/${business.id}/voice/config`, {
        method: 'PUT',
        businessId: business.id,
        body: JSON.stringify({
          ...voiceConfig,
          ...(voiceAuthToken.trim() ? { auth_token: voiceAuthToken.trim() } : {}),
        }),
      });
      setVoiceConfig(res.config);
      setVoiceAuthToken('');
      setSavedNotice('AI Voice Verification settings saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save voice settings.');
    } finally {
      setSaving(false);
    }
  };

  const filteredKb = kbItems.filter(
    (k) => !kbSearch || k.title.toLowerCase().includes(kbSearch.toLowerCase()) || k.content.toLowerCase().includes(kbSearch.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {lang === 'bn' ? 'AI এজেন্ট, SMS ও ভয়েস অটোমেশন' : 'AI Agent, Knowledge Base, SMS & Voice'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure Bangla/English AI behavior, Knowledge Base policies, automated order SMS, and AI voice verification calls.
          </p>
        </div>
        <div className="inline-flex p-1 bg-[#F3F0FF] dark:bg-slate-950 rounded-xl border border-[#E6E0FF] dark:border-slate-800 overflow-x-auto max-w-full">
          {(
            [
              ['settings', 'AI Agent', Bot],
              ['kb', `Knowledge (${kbItems.length})`, BookOpen],
              ['sms', 'SMS Automation', MessageSquareText],
              ['voice', 'AI Voice Call', PhoneCall],
            ] as const
          ).map(([k, label, Icon]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === k ? 'bg-[#5B35F5] text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-[#5B35F5]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {savedNotice && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 p-3 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 p-3 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-400">Loading automation studio...</div>
      ) : tab === 'settings' ? (
        <form onSubmit={handleSaveSettings} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 bx-card space-y-5 max-w-3xl">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">AI Agent Name</label>
              <input type="text" value={agentName} onChange={(e) => setAgentName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Default Delivery Charge (BDT)</label>
              <input type="number" min="0" value={defaultDelivery} onChange={(e) => setDefaultDelivery(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Supported Language Mode</label>
              <select value={aiLanguage} onChange={(e) => setAiLanguage(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                <option value="bn-en">Auto (Bangla, Banglish & English)</option>
                <option value="bn">Bangla Primary</option>
                <option value="en">English Primary</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Reply Tone</label>
              <select value={replyTone} onChange={(e) => setReplyTone(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                <option value="friendly_professional">Friendly & Professional</option>
                <option value="concise_direct">Concise & Direct</option>
                <option value="warm_consultative">Warm & Consultative</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Welcome Message</label>
            <input type="text" value={welcomeMessage} onChange={(e) => setWelcomeMessage(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">System Instructions</label>
            <textarea rows={3} value={systemInstructions} onChange={(e) => setSystemInstructions(e.target.value)} placeholder="Guide how the AI greets customers and answers questions..." className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Business & Order Rules</label>
            <textarea rows={3} value={businessRules} onChange={(e) => setBusinessRules(e.target.value)} placeholder="e.g., Inside Dhaka delivery 60 BDT (24-48h), Outside Dhaka 120 BDT..." className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input type="checkbox" checked={autoReply} onChange={(e) => setAutoReply(e.target.checked)} className="rounded text-[#5B35F5]" />
              <span>Enable Auto-Reply</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input type="checkbox" checked={orderCollection} onChange={(e) => setOrderCollection(e.target.checked)} className="rounded text-[#5B35F5]" />
              <span>Auto Order Collection</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input type="checkbox" checked={humanHandover} onChange={(e) => setHumanHandover(e.target.checked)} className="rounded text-[#5B35F5]" />
              <span>Auto Human Handover</span>
            </label>
          </div>

          <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-[#5B35F5] hover:bg-[#4924DE] text-white text-sm font-semibold shadow-sm shadow-[#5B35F5]/20 inline-flex items-center gap-2">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Save AI Configuration</span>
          </button>
        </form>
      ) : tab === 'kb' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleAddKb} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3 h-fit">
            <h2 className="text-sm font-display font-bold">Add Knowledge Entry</h2>
            <div>
              <label className="block text-xs font-medium mb-1">Category</label>
              <select value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs">
                <option value="business_info">Business Info</option>
                <option value="faq">FAQ</option>
                <option value="delivery_policy">Delivery Policy</option>
                <option value="return_policy">Return Policy</option>
                <option value="refund_policy">Refund Policy</option>
                <option value="product_info">Product Info</option>
                <option value="custom">Custom Instruction</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Title *</label>
              <input type="text" required value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g., Dhaka & Outside Delivery Charge" className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Content *</label>
              <textarea rows={5} required value={newContent} onChange={(e) => setNewContent(e.target.value)} placeholder="Exact policy details the AI must follow..." className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#5B35F5] hover:bg-[#4924DE] text-white text-xs font-semibold shadow-sm shadow-[#5B35F5]/20 inline-flex items-center justify-center gap-1.5">
              <Plus className="w-4 h-4" />
              <span>Add to Knowledge Base</span>
            </button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input type="text" value={kbSearch} onChange={(e) => setKbSearch(e.target.value)} placeholder="Search knowledge entries..." className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:border-[#5B35F5]" />
            </div>
            {filteredKb.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400 bx-card">
                No knowledge entries yet. Add your delivery policy, return policy, and FAQs.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredKb.map((item) => (
                  <div key={item.id} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs text-[#5B35F5] dark:text-[#A78BFA] font-semibold capitalize">{item.category.replace('_', ' ')}</div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">{item.title}</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 whitespace-pre-wrap">{item.content}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void toggleKb(item)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                            item.is_enabled
                              ? 'border-emerald-300 text-emerald-700 dark:text-emerald-400'
                              : 'border-[#E6E0FF] dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {item.is_enabled ? 'Enabled' : 'Disabled'}
                        </button>
                        <button type="button" onClick={() => void deleteKb(item.id)} className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : tab === 'sms' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleSaveSmsConfig} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-display font-bold">SMS Gateway Configuration</h2>
                {smsConfig.has_api_key && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-[10px] font-semibold">
                    <CheckCircle2 className="w-3 h-3" /> Key Saved
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Provider</label>
                  <select
                    value={smsConfig.provider}
                    onChange={(e) => setSmsConfig({ ...smsConfig, provider: e.target.value as SmsConfig['provider'] })}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="bulksmsbd">BulkSMSBD</option>
                    <option value="greenweb">GreenWeb BD</option>
                    <option value="sslwireless">SSL Wireless</option>
                    <option value="twilio">Twilio SMS</option>
                    <option value="custom_http">Custom HTTP Webhook</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Sender ID / Masking</label>
                  <input
                    type="text"
                    value={smsConfig.sender_id}
                    onChange={(e) => setSmsConfig({ ...smsConfig, sender_id: e.target.value })}
                    placeholder="880961761..."
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">API Key / Token</label>
                  <input
                    type="password"
                    value={smsApiKey}
                    onChange={(e) => setSmsApiKey(e.target.value)}
                    placeholder={smsConfig.has_api_key ? 'Leave blank to keep existing' : 'Paste API Key'}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">API Secret / SID (Optional)</label>
                  <input
                    type="password"
                    value={smsApiSecret}
                    onChange={(e) => setSmsApiSecret(e.target.value)}
                    placeholder={smsConfig.has_api_secret ? 'Saved' : 'Optional'}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>
              {(smsConfig.provider === 'custom_http' || smsConfig.provider === 'sslwireless') && (
                <div>
                  <label className="block font-semibold mb-1">Custom API Endpoint URL</label>
                  <input
                    type="url"
                    value={smsConfig.api_url}
                    onChange={(e) => setSmsConfig({ ...smsConfig, api_url: e.target.value })}
                    placeholder="https://api.example.com/sms/send"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
              )}
              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 font-semibold">
                  <input type="checkbox" checked={smsConfig.is_active} onChange={(e) => setSmsConfig({ ...smsConfig, is_active: e.target.checked })} />
                  <span>Enable SMS Gateway</span>
                </label>
                <label className="flex items-center gap-2 font-semibold">
                  <input type="checkbox" checked={smsConfig.auto_send_on_order} onChange={(e) => setSmsConfig({ ...smsConfig, auto_send_on_order: e.target.checked })} />
                  <span>Auto-Send on Order Events</span>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#5B35F5] text-white font-semibold hover:bg-[#4924DE]">
                  {saving ? 'Saving...' : 'Save SMS Config'}
                </button>
                <button type="button" disabled={checkingBalance} onClick={() => void handleCheckSmsBalance()} className="px-3.5 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 font-semibold">
                  {checkingBalance ? 'Checking...' : `Check Balance${smsConfig.balance_cache ? ` (${smsConfig.balance_cache})` : ''}`}
                </button>
              </div>
            </form>

            <form onSubmit={handleSendTestSms} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3 text-xs h-fit">
              <h2 className="text-sm font-display font-bold">Send Test SMS</h2>
              <input
                type="tel"
                required
                placeholder="Recipient Phone (e.g. 01712345678)"
                value={testSmsPhone}
                onChange={(e) => setTestSmsPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
              <textarea
                rows={3}
                value={testSmsBody}
                onChange={(e) => setTestSmsBody(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button type="submit" disabled={sendingTestSms} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-700">
                <Send className="w-3.5 h-3.5" />
                <span>{sendingTestSms ? 'Sending...' : 'Send Test SMS'}</span>
              </button>
            </form>
          </div>

          {/* SMS Templates */}
          <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3 text-xs">
            <div>
              <h2 className="text-sm font-display font-bold">Automated Event SMS Templates</h2>
              <p className="text-slate-500 mt-0.5">
                Variables: <span className="font-mono">{'{customer_name}, {order_number}, {total_amount}, {tracking_id}, {business_name}'}</span>
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {smsTemplates.map((tpl, idx) => (
                <div key={tpl.event_key} className="rounded-xl border border-[#E6E0FF] dark:border-slate-800 bg-[#F9F7FF] dark:bg-slate-950 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">{tpl.title}</span>
                    <label className="flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={tpl.is_active}
                        onChange={(e) =>
                          setSmsTemplates((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, is_active: e.target.checked } : item))
                          )
                        }
                      />
                      <span>Active</span>
                    </label>
                  </div>
                  <textarea
                    rows={2}
                    value={tpl.body}
                    onChange={(e) =>
                      setSmsTemplates((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, body: e.target.value } : item))
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveSmsTemplate(tpl)}
                    className="px-3 py-1 rounded-lg bg-[#5B35F5] text-white font-semibold"
                  >
                    Save Template
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* SMS Delivery Logs */}
          <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3 text-xs">
            <h2 className="text-sm font-display font-bold">SMS Delivery Logs ({smsLogs.length})</h2>
            {smsLogs.length === 0 ? (
              <p className="text-slate-400">No SMS dispatched yet.</p>
            ) : (
              <div className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {smsLogs.map((l) => (
                  <div key={String(l.id)} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-mono font-semibold">{String(l.phone)}</span> ·{' '}
                      <span className="text-slate-500">{String(l.event_key || 'custom')}</span>
                      <div className="text-slate-600 dark:text-slate-300 mt-0.5">{String(l.message || '')}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${l.status === 'sent' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                      {String(l.status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* AI Voice Verification Tab */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveVoiceConfig} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-display font-bold">AI Voice Order Confirmation Setup</h2>
              {voiceConfig.has_auth_token && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-[10px] font-semibold">
                  <CheckCircle2 className="w-3 h-3" /> Token Saved
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Voice Provider</label>
                <select
                  value={voiceConfig.provider}
                  onChange={(e) => setVoiceConfig({ ...voiceConfig, provider: e.target.value as 'twilio' | 'custom_webhook' })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="twilio">Twilio Programmable Voice (DTMF 1/2)</option>
                  <option value="custom_webhook">Custom AI Voice Webhook</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Caller ID / From Number</label>
                <input
                  type="text"
                  value={voiceConfig.caller_id}
                  onChange={(e) => setVoiceConfig({ ...voiceConfig, caller_id: e.target.value })}
                  placeholder="+1..."
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">
                  {voiceConfig.provider === 'twilio' ? 'Twilio Account SID' : 'Custom Voice Webhook URL'}
                </label>
                {voiceConfig.provider === 'twilio' ? (
                  <input
                    type="text"
                    value={voiceConfig.account_sid}
                    onChange={(e) => setVoiceConfig({ ...voiceConfig, account_sid: e.target.value })}
                    placeholder="AC..."
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                ) : (
                  <input
                    type="url"
                    value={voiceConfig.api_url}
                    onChange={(e) => setVoiceConfig({ ...voiceConfig, api_url: e.target.value })}
                    placeholder="https://voice.provider.com/call"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                )}
              </div>
              <div>
                <label className="block font-semibold mb-1">Auth Token / Bearer Secret</label>
                <input
                  type="password"
                  value={voiceAuthToken}
                  onChange={(e) => setVoiceAuthToken(e.target.value)}
                  placeholder={voiceConfig.has_auth_token ? 'Leave blank to keep existing' : 'Auth Token'}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Call Language</label>
                <select
                  value={voiceConfig.call_language}
                  onChange={(e) => setVoiceConfig({ ...voiceConfig, call_language: e.target.value as 'bn' | 'en' })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="bn">Bangla (bn-BD)</option>
                  <option value="en">English (en-US)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Max Retries</label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={voiceConfig.max_retries}
                  onChange={(e) => setVoiceConfig({ ...voiceConfig, max_retries: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Voice Call Script Template</label>
              <textarea
                rows={3}
                value={voiceConfig.script_template}
                onChange={(e) => setVoiceConfig({ ...voiceConfig, script_template: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={voiceConfig.is_active} onChange={(e) => setVoiceConfig({ ...voiceConfig, is_active: e.target.checked })} />
                <span>Enable Voice Verification</span>
              </label>
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={voiceConfig.auto_call_new_orders} onChange={(e) => setVoiceConfig({ ...voiceConfig, auto_call_new_orders: e.target.checked })} />
                <span>Auto-Call New Unconfirmed Orders</span>
              </label>
            </div>
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#5B35F5] text-white font-semibold hover:bg-[#4924DE]">
              {saving ? 'Saving...' : 'Save Voice Config'}
            </button>
          </form>

          <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3 text-xs">
            <h2 className="text-sm font-display font-bold">Voice Call History &amp; DTMF Results ({voiceLogs.length})</h2>
            <p className="text-slate-500">
              Trigger manual verification calls anytime from Orders → Details → AI Voice Verify.
            </p>
            {voiceLogs.length === 0 ? (
              <p className="text-slate-400 py-4">No automated verification calls placed yet.</p>
            ) : (
              <div className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800 max-h-96 overflow-y-auto">
                {voiceLogs.map((vl) => {
                  const ord = vl.order as { order_number?: string; customer_name?: string } | undefined;
                  return (
                    <div key={String(vl.id)} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {ord?.order_number || 'Order'} · {String(vl.phone || '')}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Status: {String(vl.call_status || 'initiated')}
                          {vl.dtmf_digit ? ` · Pressed: ${String(vl.dtmf_digit)}` : ''}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${
                          vl.customer_response === 'confirmed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : vl.customer_response === 'cancelled'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {String(vl.customer_response || 'pending').replace('_', ' ')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
