import React, { useEffect, useState } from 'react';
import { Activity, Check, HelpCircle, Loader2, LogOut, Send, Shield, UserPlus } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { getBrowserSupabase } from '../../lib/supabaseClient';
import type { Business, SupportTicket, UserProfile } from '../../types';
import type { Lang } from '../../i18n/translations';
import { PWAInstallButton } from '../pwa/PWAControls';

interface UserSettingsViewProps {
  profile: UserProfile;
  business: Business;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  onRefresh: () => void;
  onLogout?: () => void;
}

const PERMISSION_KEYS = [
  { key: 'inbox', label: 'Inbox' },
  { key: 'orders', label: 'Orders' },
  { key: 'products', label: 'Products' },
  { key: 'customers', label: 'CRM' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'accounting', label: 'Accounting' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'landing_pages', label: 'Landing Pages' },
  { key: 'integrations', label: 'Integrations' },
  { key: 'settings', label: 'Settings' },
] as const;

const ROLE_PRESETS: Record<string, Record<string, boolean>> = {
  business_admin: { inbox: true, orders: true, products: true, customers: true, analytics: true, accounting: true, inventory: true, landing_pages: true, integrations: true, settings: true },
  manager: { inbox: true, orders: true, products: true, customers: true, analytics: true, accounting: true, inventory: true, landing_pages: true, integrations: false, settings: false },
  moderator: { inbox: true, orders: true, products: false, customers: true, analytics: false, accounting: false, inventory: false, landing_pages: false, integrations: false, settings: false },
  business_staff: { inbox: true, orders: true, products: true, customers: true, analytics: false, accounting: false, inventory: false, landing_pages: false, integrations: false, settings: false },
  support_staff: { inbox: true, orders: false, products: false, customers: true, analytics: false, accounting: false, inventory: false, landing_pages: false, integrations: false, settings: false },
};

export const UserSettingsView: React.FC<UserSettingsViewProps> = ({
  profile,
  business,
  lang,
  onChangeLang,
  onRefresh,
  onLogout,
}) => {
  const [bizName, setBizName] = useState(business.name);
  const [bizPhone, setBizPhone] = useState(business.phone);
  const [bizAddress, setBizAddress] = useState(business.address);
  const [bizCategory, setBizCategory] = useState(business.category);
  const [fullName, setFullName] = useState(profile.full_name);
  const [newPassword, setNewPassword] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState('business_staff');
  const [staffPermissions, setStaffPermissions] = useState<Record<string, boolean>>(ROLE_PRESETS.business_staff);
  const [members, setMembers] = useState<Array<{ id: string; role: string; status: string; profile?: { full_name: string; email: string } }>>([]);
  const [activityLogs, setActivityLogs] = useState<Array<{ id: string; actor_email: string; action: string; target_type: string; created_at: string }>>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [tSubject, setTSubject] = useState('');
  const [tCategory, setTCategory] = useState('general');
  const [tPriority, setTPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [tMessage, setTMessage] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadAll = async () => {
    const [staffRes, logsRes, ticketsRes] = await Promise.all([
      apiFetch<{ members: typeof members }>(`/api/businesses/${business.id}/staff`, { businessId: business.id }).catch(() => ({ members: [] })),
      apiFetch<{ logs: typeof activityLogs }>(`/api/businesses/${business.id}/activity-logs`, { businessId: business.id }).catch(() => ({ logs: [] })),
      apiFetch<{ tickets: SupportTicket[] }>(`/api/businesses/${business.id}/support-tickets`, { businessId: business.id }).catch(() => ({ tickets: [] })),
    ]);
    setMembers(staffRes.members || []);
    setActivityLogs(logsRes.logs || []);
    setTickets(ticketsRes.tickets || []);
  };

  useEffect(() => {
    void loadAll();
  }, [business.id]);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/businesses/${business.id}`, {
        method: 'PATCH',
        businessId: business.id,
        body: JSON.stringify({ name: bizName, phone: bizPhone, address: bizAddress, category: bizCategory }),
      });
      await apiFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ full_name: fullName, language: lang }),
      });
      setNotice('Business & account settings saved.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) return;
    const { error: pwErr } = await getBrowserSupabase().auth.updateUser({ password: newPassword });
    if (!pwErr) {
      setNewPassword('');
      setNotice('Password updated successfully.');
    } else {
      setError(pwErr.message);
    }
  };

  const handleInviteStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/businesses/${business.id}/staff/invite`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({ email: staffEmail, role: staffRole, permissions: staffPermissions }),
      });
      setStaffEmail('');
      setNotice('Staff member invited / added with selected permissions.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to invite staff member.');
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingTicket(true);
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/businesses/${business.id}/support-tickets`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({
          subject: tSubject,
          category: tCategory,
          priority: tPriority,
          message: tMessage,
        }),
      });
      setTSubject('');
      setTMessage('');
      setNotice('Support ticket submitted! Admin will respond shortly.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit support ticket.');
    } finally {
      setSubmittingTicket(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {lang === 'bn' ? 'বিজনেস, টিম ও সাপোর্ট সেটিংস' : 'Business, Team & Support Settings'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'ব্যবসার তথ্য, রোল ও পারমিশন, অ্যাক্টিভিটি লগ এবং হেল্প ডেস্ক টিকেট পরিচালনা করুন।'
              : 'Manage business profile, role permissions, team activity logs, and support tickets.'}
          </p>
        </div>
        <PWAInstallButton label={lang === 'bn' ? 'অ্যাপ ইনস্টল করুন' : 'Install BeXpar Ai App'} />
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <form onSubmit={handleSaveBusiness} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 bx-card space-y-4">
        <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">Business Profile &amp; Preferences</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Business Name</label>
            <input type="text" value={bizName} onChange={(e) => setBizName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Your Name</label>
            <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Phone</label>
            <input type="text" value={bizPhone} onChange={(e) => setBizPhone(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Category</label>
            <input type="text" value={bizCategory} onChange={(e) => setBizCategory(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Address</label>
          <input type="text" value={bizAddress} onChange={(e) => setBizAddress(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Interface Language</label>
          <select value={lang} onChange={(e) => onChangeLang(e.target.value as Lang)} className="px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
            <option value="bn">বাংলা (Bengali - Default)</option>
            <option value="en">English</option>
          </select>
        </div>
        <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-[#5B35F5] hover:bg-[#4924DE] text-white text-xs font-semibold shadow-sm shadow-[#5B35F5]/20 inline-flex items-center gap-2 transition-colors">
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Save Settings</span>
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Staff Team Management with Manager / Moderator & Permissions */}
        <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 bx-card space-y-4">
          <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#5B35F5]" />
            <span>Staff Team &amp; Role Permissions</span>
          </h2>
          <form onSubmit={handleInviteStaff} className="space-y-3">
            <div className="flex gap-2">
              <input
                type="email"
                required
                placeholder="staff@email.com"
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <select
                value={staffRole}
                onChange={(e) => {
                  const nextRole = e.target.value;
                  setStaffRole(nextRole);
                  setStaffPermissions(ROLE_PRESETS[nextRole] || ROLE_PRESETS.business_staff);
                }}
                className="px-2.5 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="business_staff">Staff</option>
                <option value="moderator">Moderator</option>
                <option value="manager">Manager</option>
                <option value="business_admin">Admin</option>
                <option value="support_staff">Support</option>
              </select>
              <button type="submit" className="px-3 py-2 rounded-xl bg-[#5B35F5] hover:bg-[#4924DE] text-white text-xs shrink-0 transition-colors" title="Invite / Add Member">
                <UserPlus className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] bg-[#F8F9FC] dark:bg-slate-950 border border-[#E6E0FF] dark:border-slate-800 rounded-xl p-2.5">
              {PERMISSION_KEYS.map((pk) => (
                <label key={pk.key} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(staffPermissions[pk.key])}
                    onChange={(e) => setStaffPermissions({ ...staffPermissions, [pk.key]: e.target.checked })}
                  />
                  <span className="truncate">{pk.label}</span>
                </label>
              ))}
            </div>
          </form>

          <div className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800 text-xs">
            {members.length === 0 ? (
              <p className="text-slate-400 py-2">No additional team members yet.</p>
            ) : (
              members.map((m) => (
                <div key={m.id} className="py-2 flex items-center justify-between">
                  <span className="truncate pr-2 font-medium">{m.profile?.email || m.id}</span>
                  <span className="capitalize px-2 py-0.5 rounded-full bg-[#F3F0FF] dark:bg-slate-800 text-[#5B35F5] text-[10px] font-semibold shrink-0">
                    {m.role.replace('_', ' ')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Team Activity Logs & Password */}
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 bx-card space-y-3">
            <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#5B35F5]" />
              <span>Team Activity Logs ({activityLogs.length})</span>
            </h2>
            {activityLogs.length === 0 ? (
              <p className="text-xs text-slate-400">No recent team activity logged.</p>
            ) : (
              <div className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800 text-xs max-h-52 overflow-y-auto">
                {activityLogs.slice(0, 20).map((al) => (
                  <div key={al.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-white">{al.action.replace(/_/g, ' ')}</span>
                      <div className="text-[11px] text-slate-400 truncate">{al.actor_email || 'System'}</div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {new Date(al.created_at).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleUpdatePassword} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 bx-card space-y-3">
            <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">Security — Change Password</h2>
            <div className="flex gap-2">
              <input type="password" minLength={6} required placeholder="New Password (min 6 chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
              <button type="submit" className="px-4 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F3F0FF]/50 dark:bg-slate-950 text-[#5B35F5] dark:text-[#A78BFA] hover:bg-[#F3F0FF] dark:hover:bg-slate-800 text-xs font-semibold transition-colors shrink-0">
                Update Password
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Merchant Help & Support Tickets */}
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 bx-card space-y-4">
        <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-[#5B35F5]" />
          <span>{lang === 'bn' ? 'হেল্প ডেস্ক ও সাপোর্ট টিকেট' : 'Merchant Help & Support Tickets'}</span>
        </h2>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSubmitTicket} className="space-y-3 text-xs">
            <input
              type="text"
              required
              placeholder="Issue Subject *"
              value={tSubject}
              onChange={(e) => setTSubject(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="grid grid-cols-2 gap-2">
              <select value={tCategory} onChange={(e) => setTCategory(e.target.value)} className="px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="general">General</option>
                <option value="billing">Billing &amp; Coins</option>
                <option value="courier">Courier / Delivery</option>
                <option value="meta">Meta / Social API</option>
                <option value="bug">Technical Issue</option>
              </select>
              <select value={tPriority} onChange={(e) => setTPriority(e.target.value as SupportTicket['priority'])} className="px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="low">Low Priority</option>
                <option value="normal">Normal Priority</option>
                <option value="high">High Priority</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <textarea
              rows={3}
              required
              placeholder="Describe your question or issue..."
              value={tMessage}
              onChange={(e) => setTMessage(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button type="submit" disabled={submittingTicket} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B35F5] text-white font-semibold hover:bg-[#4924DE]">
              <Send className="w-3.5 h-3.5" />
              <span>{submittingTicket ? 'Submitting...' : 'Submit Ticket'}</span>
            </button>
          </form>

          <div className="space-y-2.5 max-h-64 overflow-y-auto text-xs">
            {tickets.length === 0 ? (
              <p className="text-slate-400 py-4">No support tickets created yet.</p>
            ) : (
              tickets.map((tk) => (
                <div key={tk.id} className="rounded-xl border border-[#E6E0FF] dark:border-slate-800 bg-[#F9F7FF] dark:bg-slate-950 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">{tk.subject}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${tk.status === 'resolved' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                      {tk.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{tk.message}</p>
                  {tk.admin_reply && (
                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/50 p-2 text-emerald-800 dark:text-emerald-300">
                      <strong>Admin Reply:</strong> {tk.admin_reply}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {onLogout && (
        <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 bx-card flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
              {lang === 'bn' ? 'অ্যাকাউন্ট সেশন' : 'Account Session'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'bn' ? `বর্তমানে লগইন করা আছে: ${profile.email}` : `Signed in as ${profile.email}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>{lang === 'bn' ? 'লগআউট করুন' : 'Logout'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
