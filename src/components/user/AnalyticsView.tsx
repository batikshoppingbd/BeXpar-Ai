import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Loader2, Printer } from 'lucide-react';
import { apiFetch, formatMoney } from '../../lib/api';
import { downloadCsvFile, downloadExcelHtmlFile } from '../../lib/csv';
import type { Business } from '../../types';
import type { Lang } from '../../i18n/translations';

interface ComprehensiveReport {
  period: { start: string; end: string };
  salesReport: {
    totalSales: number;
    totalDiscount: number;
    totalDelivery: number;
    totalCogs: number;
    netSalesProfit: number;
    dailySeries: Array<{ date: string; orders: number; revenue: number; delivered: number; cancelled: number }>;
    bySource: Array<{ source: string; orders: number; revenue: number }>;
  };
  orderReport: {
    totalOrders: number;
    statusBreakdown: Array<{ status: string; count: number }>;
    orders: Array<{ order_number: string; customer_name: string; customer_phone: string; order_status: string; order_source: string; total_amount: number; created_at: string }>;
  };
  productReport: {
    totalProducts: number;
    topProducts: Array<{ product_name: string; sku: string; units: number; revenue: number; cost: number; profit: number }>;
  };
  customerReport: {
    totalCustomers: number;
    repeatCustomers: number;
    blacklistedCustomers: number;
    topCustomers: Array<{ name: string; phone: string; total_orders: number; total_spent: number; segment: string; is_blacklisted?: boolean }>;
  };
  courierReport: Array<{ provider: string; totalParcels: number; delivered: number; returned: number; pending: number; totalCod: number; successRate: number }>;
  inventoryReport: {
    lowStockCount: number;
    stockValuation: number;
    products: Array<{ name: string; sku: string; stock_quantity: number; low_stock_threshold: number; purchase_cost: number }>;
    movements: Array<{ created_at: string; movement_type: string; quantity_change: number; stock_after: number; note?: string; product?: { name?: string } }>;
  };
  accountingReport: {
    orderRevenue: number;
    manualIncome: number;
    totalExpenses: number;
    netProfit: number;
    entries: Array<{ entry_date: string; entry_type: string; category: string; title: string; amount: number; paid_amount: number; payment_status: string }>;
  };
  marketingReport: {
    totalCapiEvents: number;
    deliveredEvents: number;
    purchaseEvents: number;
    events: Array<{ event_name: string; event_id: string; status: string; created_at: string }>;
  };
}

type ReportTab = 'sales' | 'orders' | 'products' | 'customers' | 'courier' | 'inventory' | 'accounting' | 'marketing';

export const AnalyticsView: React.FC<{ business: Business; lang: Lang }> = ({ business, lang }) => {
  const [tab, setTab] = useState<ReportTab>('sales');
  const [start, setStart] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [end, setEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [report, setReport] = useState<ComprehensiveReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReports = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ start, end });
      const res = await apiFetch<ComprehensiveReport>(
        `/api/businesses/${business.id}/reports/comprehensive?${qs.toString()}`,
        { businessId: business.id }
      );
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load comprehensive reports.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReports();
  }, [business.id, start, end]);

  const getExportTable = (): { title: string; headers: string[]; rows: unknown[][] } => {
    if (!report) return { title: 'Report', headers: [], rows: [] };
    switch (tab) {
      case 'sales':
        return {
          title: 'Sales Report',
          headers: ['Date', 'Orders', 'Revenue', 'Delivered', 'Cancelled'],
          rows: report.salesReport.dailySeries.map((d) => [d.date, d.orders, d.revenue, d.delivered, d.cancelled]),
        };
      case 'orders':
        return {
          title: 'Order Report',
          headers: ['Order #', 'Customer', 'Phone', 'Source', 'Status', 'Amount', 'Date'],
          rows: report.orderReport.orders.map((o) => [o.order_number, o.customer_name, o.customer_phone, o.order_source, o.order_status, o.total_amount, o.created_at.slice(0, 10)]),
        };
      case 'products':
        return {
          title: 'Product Performance Report',
          headers: ['Product', 'SKU', 'Units Sold', 'Revenue', 'Cost', 'Profit'],
          rows: report.productReport.topProducts.map((p) => [p.product_name, p.sku, p.units, p.revenue, p.cost, p.profit]),
        };
      case 'customers':
        return {
          title: 'Customer Report',
          headers: ['Name', 'Phone', 'Segment', 'Orders', 'Total Spent', 'Blacklisted'],
          rows: report.customerReport.topCustomers.map((c) => [c.name, c.phone, c.segment, c.total_orders, c.total_spent, c.is_blacklisted ? 'Yes' : 'No']),
        };
      case 'courier':
        return {
          title: 'Courier Report',
          headers: ['Courier', 'Total Parcels', 'Delivered', 'Returned', 'Pending', 'Total COD', 'Success Rate (%)'],
          rows: report.courierReport.map((c) => [c.provider, c.totalParcels, c.delivered, c.returned, c.pending, c.totalCod, c.successRate]),
        };
      case 'inventory':
        return {
          title: 'Inventory Report',
          headers: ['Product', 'SKU', 'Stock Qty', 'Low Stock Limit', 'Cost Price', 'Stock Value'],
          rows: report.inventoryReport.products.map((p) => [p.name, p.sku, p.stock_quantity, p.low_stock_threshold, p.purchase_cost, Number(p.stock_quantity) * Number(p.purchase_cost)]),
        };
      case 'accounting':
        return {
          title: 'Accounting Report',
          headers: ['Date', 'Type', 'Category', 'Title', 'Amount', 'Paid', 'Status'],
          rows: report.accountingReport.entries.map((e) => [e.entry_date, e.entry_type, e.category, e.title, e.amount, e.paid_amount, e.payment_status]),
        };
      case 'marketing':
        return {
          title: 'Marketing & Meta CAPI Report',
          headers: ['Event', 'Event ID', 'Status', 'Timestamp'],
          rows: report.marketingReport.events.map((ev) => [ev.event_name, ev.event_id, ev.status, ev.created_at]),
        };
    }
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const tabs: Array<{ id: ReportTab; bn: string; en: string }> = [
    { id: 'sales', bn: 'সেলস রিপোর্ট', en: 'Sales' },
    { id: 'orders', bn: 'অর্ডার রিপোর্ট', en: 'Orders' },
    { id: 'products', bn: 'প্রোডাক্ট রিপোর্ট', en: 'Products' },
    { id: 'customers', bn: 'কাস্টমার রিপোর্ট', en: 'Customers' },
    { id: 'courier', bn: 'কুরিয়ার রিপোর্ট', en: 'Courier' },
    { id: 'inventory', bn: 'ইনভেন্টরি রিপোর্ট', en: 'Inventory' },
    { id: 'accounting', bn: 'অ্যাকাউন্টিং রিপোর্ট', en: 'Accounting' },
    { id: 'marketing', bn: 'মার্কেটিং / CAPI', en: 'Marketing' },
  ];

  const tbl = getExportTable();

  return (
    <div className="space-y-5">
      {/* Header & Exports */}
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {lang === 'bn' ? 'কম্প্রিহেনসিভ বিজনেস রিপোর্টস (৮ মডিউল)' : 'Comprehensive Business Reports'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {lang === 'bn'
              ? 'তারিখ নির্বাচন করে সেলস, অর্ডার, প্রোডাক্ট, কাস্টমার, কুরিয়ার, ইনভেন্টরি, হিসাব ও মার্কেটিং রিপোর্ট ডাউনলোড করুন।'
              : 'Filter by date and export Sales, Orders, Products, Customers, Courier, Inventory, Accounting & Marketing reports.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="px-2.5 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
          <span>–</span>
          <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="px-2.5 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
          <button
            type="button"
            disabled={!report}
            onClick={() => downloadCsvFile(`bexpar-${tab}-report-${start}-${end}.csv`, tbl.headers, tbl.rows)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#5B35F5] text-white font-semibold disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={() => downloadExcelHtmlFile(`bexpar-${tab}-report-${start}-${end}.xls`, tbl.title, tbl.headers, tbl.rows)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 font-semibold hover:bg-[#F3F0FF] dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 font-semibold hover:bg-[#F3F0FF] dark:hover:bg-slate-800"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>PDF / Print</span>
          </button>
        </div>
      </div>

      {/* 8 Report Sub-Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-2 bx-card">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
              tab === item.id
                ? 'bg-[#5B35F5] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-[#F3F0FF] dark:hover:bg-slate-800'
            }`}
          >
            {lang === 'bn' ? item.bn : item.en}
          </button>
        ))}
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}

      {loading || !report ? (
        <div className="py-12 flex items-center justify-center text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin mr-2 text-[#5B35F5]" />
          Loading report...
        </div>
      ) : (
        <div className="space-y-5">
          {/* Top KPI strip per tab */}
          {tab === 'sales' && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Total Sales</div>
                <div className="text-xl font-bold mt-1">{formatMoney(report.salesReport.totalSales)}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Product COGS</div>
                <div className="text-xl font-bold mt-1">{formatMoney(report.salesReport.totalCogs)}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Delivery + Discount</div>
                <div className="text-xl font-bold mt-1">{formatMoney(report.salesReport.totalDelivery + report.salesReport.totalDiscount)}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Net Sales Profit</div>
                <div className="text-xl font-bold text-emerald-600 mt-1">{formatMoney(report.salesReport.netSalesProfit)}</div>
              </div>
            </div>
          )}

          {tab === 'orders' && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {report.orderReport.statusBreakdown.map((sb) => (
                <div key={sb.status} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                  <div className="text-[11px] uppercase font-semibold text-slate-500">{sb.status}</div>
                  <div className="text-xl font-bold mt-1">{sb.count}</div>
                </div>
              ))}
            </div>
          )}

          {tab === 'customers' && (
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Total Customers</div>
                <div className="text-xl font-bold mt-1">{report.customerReport.totalCustomers}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Repeat Buyers</div>
                <div className="text-xl font-bold text-[#5B35F5] mt-1">{report.customerReport.repeatCustomers}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Blacklisted</div>
                <div className="text-xl font-bold text-rose-600 mt-1">{report.customerReport.blacklistedCustomers}</div>
              </div>
            </div>
          )}

          {tab === 'inventory' && (
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Stock Valuation (Cost Basis)</div>
                <div className="text-xl font-bold mt-1">{formatMoney(report.inventoryReport.stockValuation)}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Low Stock Items</div>
                <div className="text-xl font-bold text-amber-600 mt-1">{report.inventoryReport.lowStockCount}</div>
              </div>
            </div>
          )}

          {tab === 'accounting' && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Order Revenue</div>
                <div className="text-xl font-bold mt-1">{formatMoney(report.accountingReport.orderRevenue)}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Manual Income</div>
                <div className="text-xl font-bold text-emerald-600 mt-1">{formatMoney(report.accountingReport.manualIncome)}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Total Expenses</div>
                <div className="text-xl font-bold text-rose-600 mt-1">{formatMoney(report.accountingReport.totalExpenses)}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Net Profit</div>
                <div className="text-xl font-bold text-[#5B35F5] mt-1">{formatMoney(report.accountingReport.netProfit)}</div>
              </div>
            </div>
          )}

          {tab === 'marketing' && (
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Total CAPI Events</div>
                <div className="text-xl font-bold mt-1">{report.marketingReport.totalCapiEvents}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Delivered Events</div>
                <div className="text-xl font-bold text-emerald-600 mt-1">{report.marketingReport.deliveredEvents}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card">
                <div className="text-xs text-slate-500">Purchase Events</div>
                <div className="text-xl font-bold text-[#5B35F5] mt-1">{report.marketingReport.purchaseEvents}</div>
              </div>
            </div>
          )}

          {/* Unified Data Table for Active Report Tab */}
          <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card overflow-x-auto">
            <h2 className="text-sm font-display font-bold mb-3">{tbl.title} ({tbl.rows.length})</h2>
            {tbl.rows.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No records found for this date range.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E0FF] dark:border-slate-800 text-slate-500">
                  <tr>
                    {tbl.headers.map((h) => (
                      <th key={h} className="py-2 pr-3 whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E0FF]/50 dark:divide-slate-800">
                  {tbl.rows.map((r, i) => (
                    <tr key={i} className="hover:bg-[#F3F0FF]/30 dark:hover:bg-slate-800/30">
                      {r.map((cell, j) => (
                        <td key={j} className="py-2.5 pr-3 whitespace-nowrap tabular-nums">
                          {typeof cell === 'number' && /revenue|amount|cost|profit|value|cod|spent|paid/i.test(tbl.headers[j] || '')
                            ? formatMoney(cell)
                            : String(cell ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
