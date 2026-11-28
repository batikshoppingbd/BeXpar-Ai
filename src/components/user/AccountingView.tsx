import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Edit3,
  Loader2,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, formatMoney } from '../../lib/api';
import { downloadCsvFile } from '../../lib/csv';
import type { Lang } from '../../i18n/translations';
import type { AccountingEntry, Business } from '../../types';

interface AccountingOverview {
  summary: {
    orderRevenue: number;
    manualIncome: number;
    totalIncome: number;
    totalExpenses: number;
    cogs: number;
    netProfit: number;
    cashBalance: number;
    dueReceivables: number;
    duePayables: number;
  };
  categoryBreakdown: Array<{ category: string; income: number; expense: number }>;
  entries: AccountingEntry[];
}

const EXPENSE_CATEGORIES = [
  { key: 'ads', bn: 'ফেসবুক / বিজ্ঞাপন খরচ', en: 'Ads & Marketing' },
  { key: 'courier_fee', bn: 'কুরিয়ার ও ডেলিভারি চার্জ', en: 'Courier & Delivery Fee' },
  { key: 'packaging', bn: 'প্যাকেজিং খরচ', en: 'Packaging' },
  { key: 'salary', bn: 'স্টাফ বেতন', en: 'Staff Salary' },
  { key: 'rent', bn: 'অফিস / গুদাম ভাড়া', en: 'Office & Warehouse Rent' },
  { key: 'inventory_purchase', bn: 'পণ্য ক্রয় (Stock)', en: 'Inventory Purchase' },
  { key: 'utilities', bn: 'বিদ্যুৎ, ইন্টারনেট ও বিল', en: 'Utilities & Bills' },
  { key: 'other_expense', bn: 'অন্যান্য খরচ', en: 'Other Expense' },
];

const INCOME_CATEGORIES = [
  { key: 'offline_sales', bn: 'অফলাইন / শোরুম বিক্রি', en: 'Offline / Showroom Sales' },
  { key: 'wholesale', bn: 'হোলসেল / পাইকারি আয়', en: 'Wholesale Income' },
  { key: 'cod_settlement', bn: 'কুরিয়ার COD পেমেন্ট', en: 'Courier COD Settlement' },
  { key: 'other_income', bn: 'অন্যান্য আয়', en: 'Other Income' },
];

export const AccountingView: React.FC<{ business: Business; lang: Lang }> = ({ business, lang }) => {
  const [data, setData] = useState<AccountingOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'partial' | 'due'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<AccountingEntry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<{
    entry_type: 'income' | 'expense';
    category: string;
    title: string;
    amount: string;
    paid_amount: string;
    payment_status: 'paid' | 'partial' | 'due';
    payment_method: string;
    entry_date: string;
    notes: string;
  }>({
    entry_type: 'expense',
    category: 'ads',
    title: '',
    amount: '',
    paid_amount: '',
    payment_status: 'paid',
    payment_method: 'cash',
    entry_date: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (startDate) qs.set('start', startDate);
      if (endDate) qs.set('end', endDate);
      const res = await apiFetch<AccountingOverview>(
        `/api/businesses/${business.id}/accounting/overview${qs.toString() ? `?${qs.toString()}` : ''}`,
        { businessId: business.id }
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load accounting ledger.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [business.id, startDate, endDate]);

  const openCreateModal = (entryType: 'income' | 'expense') => {
    setEditingEntry(null);
    setForm({
      entry_type: entryType,
      category: entryType === 'income' ? 'offline_sales' : 'ads',
      title: '',
      amount: '',
      paid_amount: '',
      payment_status: 'paid',
      payment_method: 'cash',
      entry_date: new Date().toISOString().slice(0, 10),
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (entry: AccountingEntry) => {
    setEditingEntry(entry);
    setForm({
      entry_type: entry.entry_type,
      category: entry.category,
      title: entry.title,
      amount: String(entry.amount),
      paid_amount: String(entry.paid_amount),
      payment_status: entry.payment_status,
      payment_method: entry.payment_method || 'cash',
      entry_date: entry.entry_date || new Date().toISOString().slice(0, 10),
      notes: entry.notes || '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const totalAmt = Math.max(0, Number(form.amount || 0));
      const paidAmt =
        form.payment_status === 'paid'
          ? totalAmt
          : form.payment_status === 'due'
          ? 0
          : Math.min(totalAmt, Math.max(0, Number(form.paid_amount || 0)));

      if (editingEntry) {
        await apiFetch(`/api/businesses/${business.id}/accounting/entries/${editingEntry.id}`, {
          method: 'PATCH',
          businessId: business.id,
          body: JSON.stringify({
            title: form.title,
            category: form.category,
            amount: totalAmt,
            paid_amount: paidAmt,
            payment_status: form.payment_status,
            notes: form.notes,
          }),
        });
        setNotice(lang === 'bn' ? 'এন্ট্রি আপডেট হয়েছে।' : 'Ledger entry updated.');
      } else {
        await apiFetch(`/api/businesses/${business.id}/accounting/entries`, {
          method: 'POST',
          businessId: business.id,
          body: JSON.stringify({
            entry_type: form.entry_type,
            category: form.category,
            title: form.title,
            amount: totalAmt,
            paid_amount: paidAmt,
            payment_status: form.payment_status,
            payment_method: form.payment_method,
            entry_date: form.entry_date,
            notes: form.notes,
          }),
        });
        setNotice(lang === 'bn' ? 'নতুন হিসাব যোগ হয়েছে।' : 'New ledger entry recorded.');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/api/businesses/${business.id}/accounting/entries/${id}`, {
        method: 'DELETE',
        businessId: business.id,
      });
      setConfirmDeleteId(null);
      setNotice(lang === 'bn' ? 'এন্ট্রি মুছে ফেলা হয়েছে।' : 'Ledger entry deleted.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete entry.');
    }
  };

  const entries = (data?.entries || []).filter((e) => {
    if (typeFilter !== 'all' && e.entry_type !== typeFilter) return false;
    if (statusFilter !== 'all' && e.payment_status !== statusFilter) return false;
    return true;
  });

  const exportLedgerCsv = () => {
    downloadCsvFile(
      `accounting-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Date', 'Type', 'Category', 'Title', 'Amount', 'Paid', 'Due', 'Status', 'Method', 'Notes'],
      entries.map((e) => [
        e.entry_date,
        e.entry_type,
        e.category,
        e.title,
        e.amount,
        e.paid_amount,
        Math.max(0, Number(e.amount) - Number(e.paid_amount)),
        e.payment_status,
        e.payment_method,
        e.notes,
      ])
    );
  };

  const s = data?.summary;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Wallet className="w-5 h-5 text-[#5B35F5]" />
            <span>{lang === 'bn' ? 'অ্যাকাউন্টিং, আয়-ব্যয় ও বকেয়া হিসাব' : 'Accounting, Expenses & Cash Ledger'}</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {lang === 'bn'
              ? 'দৈনিক বিক্রি, বিজ্ঞাপন, বেতন, প্যাকেজিং, ক্যাশ ব্যালেন্স ও বাকি (Due) হিসাব একসাথে রাখুন।'
              : 'Track order income, ad spend, packaging, salaries, cash balance, receivables & payables.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openCreateModal('income')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'আয় যোগ করুন' : 'Add Income'}</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('expense')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#5B35F5] hover:bg-[#4924DE] text-white text-xs font-semibold shadow-sm shadow-[#5B35F5]/20"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'খরচ যোগ করুন' : 'Add Expense'}</span>
          </button>
          <button
            type="button"
            onClick={exportLedgerCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 text-xs font-semibold hover:bg-[#F3F0FF] dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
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

      {/* 6 Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
          <div className="text-[11px] font-semibold text-slate-500">{lang === 'bn' ? 'মোট আয় (অর্ডার+অন্যান্য)' : 'Total Income'}</div>
          <div className="mt-1.5 text-xl font-display font-bold text-emerald-600 tabular-nums">
            {formatMoney(s?.totalIncome || 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Orders: {formatMoney(s?.orderRevenue || 0)}</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
          <div className="text-[11px] font-semibold text-slate-500">{lang === 'bn' ? 'মোট পরিচালনা খরচ' : 'Operating Expenses'}</div>
          <div className="mt-1.5 text-xl font-display font-bold text-rose-600 tabular-nums">
            {formatMoney(s?.totalExpenses || 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">COGS: {formatMoney(s?.cogs || 0)}</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
          <div className="text-[11px] font-semibold text-slate-500">{lang === 'bn' ? 'নিট লাভ (Net Profit)' : 'Net Profit'}</div>
          <div className={`mt-1.5 text-xl font-display font-bold tabular-nums ${(s?.netProfit || 0) >= 0 ? 'text-[#5B35F5] dark:text-[#A78BFA]' : 'text-rose-600'}`}>
            {formatMoney(s?.netProfit || 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{lang === 'bn' ? 'আয় - খরচ - ক্রয়মূল্য' : 'Income - Exp - COGS'}</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
          <div className="text-[11px] font-semibold text-slate-500">{lang === 'bn' ? 'ক্যাশ ব্যালেন্স' : 'Cash Balance'}</div>
          <div className="mt-1.5 text-xl font-display font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMoney(s?.cashBalance || 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{lang === 'bn' ? 'সংগৃহীত নগদ' : 'Collected Cash Flow'}</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
          <div className="text-[11px] font-semibold text-slate-500">{lang === 'bn' ? 'পাবো / পাওনা (Receivable)' : 'Due Receivables'}</div>
          <div className="mt-1.5 text-xl font-display font-bold text-amber-600 tabular-nums">
            {formatMoney(s?.dueReceivables || 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{lang === 'bn' ? 'বাকি অর্ডার ও আয়' : 'Unpaid Orders + Income'}</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
          <div className="text-[11px] font-semibold text-slate-500">{lang === 'bn' ? 'দেনা (Payable)' : 'Due Payables'}</div>
          <div className="mt-1.5 text-xl font-display font-bold text-rose-500 tabular-nums">
            {formatMoney(s?.duePayables || 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{lang === 'bn' ? 'বাকি বিল ও সাপ্লায়ার' : 'Unpaid Bills & Stock'}</div>
        </div>
      </div>

      {/* Filters + Category Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3">
          <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
            {lang === 'bn' ? 'খাতভিত্তিক সারাংশ' : 'Category Breakdown'}
          </h2>
          {!data?.categoryBreakdown?.length ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              {lang === 'bn' ? 'এখনো কোনো আয়-ব্যয়ের এন্ট্রি নেই।' : 'No entries recorded in selected period.'}
            </p>
          ) : (
            <div className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800 text-xs">
              {data.categoryBreakdown.map((c) => (
                <div key={c.category} className="py-2.5 flex items-center justify-between">
                  <span className="font-medium capitalize text-slate-700 dark:text-slate-200">
                    {c.category.replace(/_/g, ' ')}
                  </span>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    {c.income > 0 && <span className="text-emerald-600">+{formatMoney(c.income)}</span>}
                    {c.expense > 0 && <span className="text-rose-600">-{formatMoney(c.expense)}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Ledger Table */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'income', 'expense'] as const).map((tKey) => (
                <button
                  key={tKey}
                  type="button"
                  onClick={() => setTypeFilter(tKey)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize ${
                    typeFilter === tKey
                      ? 'bg-[#5B35F5] text-white'
                      : 'bg-[#F3F0FF] dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tKey === 'all' ? (lang === 'bn' ? 'সব' : 'All') : tKey === 'income' ? (lang === 'bn' ? 'আয়' : 'Income') : (lang === 'bn' ? 'খরচ' : 'Expense')}
                </button>
              ))}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="px-2.5 py-1.5 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
              >
                <option value="all">{lang === 'bn' ? 'সব স্ট্যাটাস' : 'All Status'}</option>
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="due">Due</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <span>–</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center text-xs text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin mr-2 text-[#5B35F5]" />
              Loading ledger...
            </div>
          ) : entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-[#E6E0FF] dark:border-slate-800 rounded-xl">
              {lang === 'bn' ? 'কোনো হিসাব পাওয়া যায়নি।' : 'No accounting entries found.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E0FF] dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-3">Date</th>
                    <th className="py-2.5 pr-3">Title &amp; Category</th>
                    <th className="py-2.5 pr-3">Amount</th>
                    <th className="py-2.5 pr-3">Paid / Due</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E0FF]/50 dark:divide-slate-800">
                  {entries.map((entry) => {
                    const dueAmt = Math.max(0, Number(entry.amount) - Number(entry.paid_amount));
                    return (
                      <tr key={entry.id} className="hover:bg-[#F3F0FF]/30 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 pr-3 font-mono text-slate-500 whitespace-nowrap">{entry.entry_date}</td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                            {entry.entry_type === 'income' ? (
                              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <ArrowUpRight className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            )}
                            <span>{entry.title}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 capitalize">
                            {entry.category.replace(/_/g, ' ')} · {entry.payment_method}
                          </div>
                        </td>
                        <td className={`py-2.5 pr-3 font-mono font-bold tabular-nums ${entry.entry_type === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {entry.entry_type === 'income' ? '+' : '-'}
                          {formatMoney(entry.amount)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[11px]">
                          <div>Paid: {formatMoney(entry.paid_amount)}</div>
                          {dueAmt > 0 && <div className="text-amber-600 font-semibold">Due: {formatMoney(dueAmt)}</div>}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                              entry.payment_status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : entry.payment_status === 'partial'
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                            }`}
                          >
                            {entry.payment_status}
                          </span>
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          {confirmDeleteId === entry.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(entry.id)}
                                className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded border text-[10px]"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(entry)}
                                className="p-1.5 rounded-lg hover:bg-[#F3F0FF] dark:hover:bg-slate-800 text-[#5B35F5]"
                                title="Edit"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(entry.id)}
                                className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Entry Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 space-y-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                {editingEntry
                  ? lang === 'bn'
                    ? 'এন্ট্রি এডিট করুন'
                    : 'Edit Ledger Entry'
                  : form.entry_type === 'income'
                  ? lang === 'bn'
                    ? 'নতুন আয় যোগ করুন'
                    : 'Record Income'
                  : lang === 'bn'
                  ? 'নতুন খরচ যোগ করুন'
                  : 'Record Expense'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            {!editingEntry && (
              <div className="grid grid-cols-2 gap-2">
                {(['expense', 'income'] as const).map((et) => (
                  <button
                    key={et}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        entry_type: et,
                        category: et === 'income' ? 'offline_sales' : 'ads',
                      }))
                    }
                    className={`py-2 rounded-xl font-semibold border ${
                      form.entry_type === et
                        ? 'bg-[#5B35F5] text-white border-[#5B35F5]'
                        : 'border-[#E6E0FF] dark:border-slate-700'
                    }`}
                  >
                    {et === 'expense' ? (lang === 'bn' ? 'খরচ (Expense)' : 'Expense') : lang === 'bn' ? 'আয় (Income)' : 'Income'}
                  </button>
                ))}
              </div>
            )}

            <div>
              <label className="block font-semibold mb-1">{lang === 'bn' ? 'শিরোনাম / বিবরণ *' : 'Title *'}</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Facebook Boost Oct / Office Rent"
                className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">{lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {(form.entry_type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => (
                    <option key={c.key} value={c.key}>
                      {lang === 'bn' ? c.bn : c.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{lang === 'bn' ? 'তারিখ' : 'Date'}</label>
                <input
                  type="date"
                  value={form.entry_date}
                  onChange={(e) => setForm({ ...form, entry_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">{lang === 'bn' ? 'মোট টাকা (৳) *' : 'Total Amount (৳) *'}</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{lang === 'bn' ? 'পেমেন্ট স্ট্যাটাস' : 'Payment Status'}</label>
                <select
                  value={form.payment_status}
                  onChange={(e) => setForm({ ...form, payment_status: e.target.value as 'paid' | 'partial' | 'due' })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="paid">Paid</option>
                  <option value="partial">Partial Paid</option>
                  <option value="due">Due (Unpaid)</option>
                </select>
              </div>
            </div>

            {form.payment_status === 'partial' && (
              <div>
                <label className="block font-semibold mb-1">{lang === 'bn' ? 'পরিশোধিত টাকা (৳)' : 'Paid Amount (৳)'}</label>
                <input
                  type="number"
                  min={0}
                  value={form.paid_amount}
                  onChange={(e) => setForm({ ...form, paid_amount: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">{lang === 'bn' ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}</label>
                <select
                  value={form.payment_method}
                  onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="cash">Cash</option>
                  <option value="bkash">bKash</option>
                  <option value="nagad">Nagad</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">{lang === 'bn' ? 'নোট' : 'Notes'}</label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Optional remark"
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 font-semibold"
              >
                {lang === 'bn' ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[#5B35F5] hover:bg-[#4924DE] text-white font-semibold disabled:opacity-60"
              >
                {saving ? '...' : lang === 'bn' ? 'সেভ করুন' : 'Save Entry'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
