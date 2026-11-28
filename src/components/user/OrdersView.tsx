import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit2,
  ExternalLink,
  Eye,
  Loader2,
  PhoneCall,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { apiFetch, formatMoney } from '../../lib/api';
import { downloadCsvFile } from '../../lib/csv';
import type { Business, Order, Product } from '../../types';
import type { Lang } from '../../i18n/translations';

interface OrdersViewProps {
  business: Business;
  lang: Lang;
}

type CourierProviderType = 'steadfast' | 'pathao' | 'redx' | 'carrybee';

interface CourierAccountSummary {
  provider: CourierProviderType;
  is_active: boolean;
  is_default?: boolean;
  is_sandbox?: boolean;
  store_id?: string;
}

const ORDER_STATUSES = [
  'new',
  'pending',
  'confirmed',
  'processing',
  'ready_to_ship',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
  'refunded',
] as const;

const COURIER_PROVIDERS: Array<{ id: CourierProviderType; label: string }> = [
  { id: 'steadfast', label: 'Steadfast Courier' },
  { id: 'pathao', label: 'Pathao Courier' },
  { id: 'redx', label: 'RedX Courier' },
  { id: 'carrybee', label: 'Carrybee Courier' },
];

const TERMINAL_PARCEL_STATUSES = new Set(['delivered', 'cancelled', 'returned', 'partial_delivered']);

function getRiskBadgeClass(level: Order['risk_level']) {
  if (level === 'high') {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/50';
  }
  if (level === 'medium') {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/50';
  }
  return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/50';
}

function getParcelStatusClass(status?: string) {
  const s = String(status || '').toLowerCase();
  if (s === 'delivered' || s === 'partial_delivered') {
    return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300';
  }
  if (s === 'cancelled' || s === 'returned') {
    return 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300';
  }
  if (s === 'hold') {
    return 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300';
  }
  return 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300';
}

export const OrdersView: React.FC<OrdersViewProps> = ({ business, lang }) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [voiceCallingId, setVoiceCallingId] = useState<string | null>(null);
  const [syncingCouriers, setSyncingCouriers] = useState(false);
  const [syncingShipmentId, setSyncingShipmentId] = useState<string | null>(null);
  const [detectingOrderId, setDetectingOrderId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [courierAccounts, setCourierAccounts] = useState<CourierAccountSummary[]>([]);
  const [defaultCourier, setDefaultCourier] = useState<CourierProviderType | null>(null);
  const [selectedCourier, setSelectedCourier] = useState<CourierProviderType>('steadfast');
  const autoSyncedBusinessRef = useRef<string | null>(null);

  // Bulk selection & actions
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<string>('confirmed');
  const [bulkCourier, setBulkCourier] = useState<CourierProviderType>('steadfast');
  const [bulkRunning, setBulkRunning] = useState(false);

  // Manual order form
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAltPhone, setCAltPhone] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cDistrict, setCDistrict] = useState('');
  const [cThana, setCThana] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [qty, setQty] = useState(1);
  const [deliveryCharge, setDeliveryCharge] = useState(60);
  const [advancePayment, setAdvancePayment] = useState(0);
  const [initialStatus, setInitialStatus] = useState<'new' | 'pending' | 'confirmed'>('new');
  const [duplicateCheck, setDuplicateCheck] = useState<{
    isDuplicate: boolean;
    recentCount: number;
    recentOrders: Array<{ order_number: string; total_amount: number; order_status: string }>;
  } | null>(null);

  // Edit order form
  const [eName, setEName] = useState('');
  const [ePhone, setEPhone] = useState('');
  const [eAltPhone, setEAltPhone] = useState('');
  const [eAddress, setEAddress] = useState('');
  const [eDistrict, setEDistrict] = useState('');
  const [eThana, setEThana] = useState('');
  const [eDiscount, setEDiscount] = useState(0);
  const [eDelivery, setEDelivery] = useState(60);
  const [eAdvance, setEAdvance] = useState(0);
  const [ePaymentStatus, setEPaymentStatus] = useState<'unpaid' | 'paid' | 'partial' | 'refunded'>('unpaid');
  const [eNotes, setENotes] = useState('');

  const loadOrders = async (): Promise<Order[]> => {
    setLoading(true);
    try {
      const [ordRes, prodRes, courierRes] = await Promise.all([
        apiFetch<{ orders: Order[] }>(`/api/businesses/${business.id}/orders`, { businessId: business.id }),
        apiFetch<{ products: Product[] }>(`/api/businesses/${business.id}/products`, { businessId: business.id }),
        apiFetch<{ accounts: CourierAccountSummary[]; defaultProvider: CourierProviderType | null }>(
          `/api/businesses/${business.id}/couriers`,
          { businessId: business.id }
        ).catch(() => ({ accounts: [], defaultProvider: null })),
      ]);
      setOrders(ordRes.orders);
      setProducts(prodRes.products);
      setCourierAccounts(courierRes.accounts || []);
      setDefaultCourier(courierRes.defaultProvider || null);
      if (courierRes.defaultProvider) {
        setSelectedCourier(courierRes.defaultProvider);
        setBulkCourier(courierRes.defaultProvider);
      }
      setSelectedOrder((prev) => {
        if (!prev) return null;
        return ordRes.orders.find((o) => o.id === prev.id) || prev;
      });
      return ordRes.orders;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load orders.');
      return [];
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void loadOrders().then(async (loaded) => {
      if (!active) return;
      const hasActiveShipments = loaded.some((o) =>
        (o.shipments || []).some((s) => !TERMINAL_PARCEL_STATUSES.has(String(s.parcel_status || '').toLowerCase()))
      );
      if (hasActiveShipments && autoSyncedBusinessRef.current !== business.id) {
        autoSyncedBusinessRef.current = business.id;
        try {
          const syncRes = await apiFetch<{ synced: number }>(`/api/businesses/${business.id}/orders/sync-couriers`, {
            method: 'POST',
            businessId: business.id,
          });
          if (active && syncRes.synced > 0) {
            await loadOrders();
          }
        } catch {
          // Silent background sync
        }
      }
    });
    return () => {
      active = false;
    };
  }, [business.id]);

  // Live duplicate phone check in manual order form
  useEffect(() => {
    if (!createOpen || cPhone.trim().length < 6) {
      setDuplicateCheck(null);
      return;
    }
    const timer = setTimeout(() => {
      void apiFetch<{ isDuplicate: boolean; recentCount: number; recentOrders: Array<{ order_number: string; total_amount: number; order_status: string }> }>(
        `/api/businesses/${business.id}/orders/duplicate-check?phone=${encodeURIComponent(cPhone.trim())}`,
        { businessId: business.id }
      )
        .then((res) => setDuplicateCheck(res))
        .catch(() => setDuplicateCheck(null));
    }, 350);
    return () => clearTimeout(timer);
  }, [cPhone, createOpen, business.id]);

  const copyValue = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const prod = products.find((p) => p.id === selectedProdId);
      await apiFetch(`/api/businesses/${business.id}/orders`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({
          customer_name: cName,
          customer_phone: cPhone,
          alt_phone: cAltPhone,
          customer_address: cAddress,
          district: cDistrict,
          thana: cThana,
          delivery_charge: Number(deliveryCharge),
          advance_payment: Number(advancePayment || 0),
          initial_status: initialStatus,
          confirm_now: initialStatus === 'confirmed',
          order_source: 'manual',
          items: [
            {
              product_id: prod?.id,
              product_name: prod?.name || 'Custom Item',
              quantity: Number(qty),
              unit_price: prod ? Number(prod.discount_price ?? prod.regular_price) : 0,
            },
          ],
        }),
      });
      setCreateOpen(false);
      setCName('');
      setCPhone('');
      setCAltPhone('');
      setCAddress('');
      setCDistrict('');
      setCThana('');
      setAdvancePayment(0);
      setDuplicateCheck(null);
      setNotice(lang === 'bn' ? 'নতুন অর্ডার ও অটো রিস্ক ডিটেকশন সম্পন্ন হয়েছে।' : 'Order created with auto risk detection.');
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order creation failed.');
    }
  };

  const openEditModal = (o: Order) => {
    setEditingOrder(o);
    setEName(o.customer_name);
    setEPhone(o.customer_phone);
    setEAltPhone(o.alt_phone || '');
    setEAddress(o.customer_address);
    setEDistrict(o.district || '');
    setEThana(o.thana || '');
    setEDiscount(Number(o.discount || 0));
    setEDelivery(Number(o.delivery_charge || 0));
    setEAdvance(Number(o.advance_payment || 0));
    setEPaymentStatus(o.payment_status || 'unpaid');
    setENotes(o.notes || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    setSavingEdit(true);
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/businesses/${business.id}/orders/${editingOrder.id}`, {
        method: 'PATCH',
        businessId: business.id,
        body: JSON.stringify({
          customer_name: eName,
          customer_phone: ePhone,
          alt_phone: eAltPhone,
          customer_address: eAddress,
          district: eDistrict,
          thana: eThana,
          discount: Number(eDiscount || 0),
          delivery_charge: Number(eDelivery || 0),
          advance_payment: Number(eAdvance || 0),
          payment_status: ePaymentStatus,
          notes: eNotes,
        }),
      });
      setNotice(lang === 'bn' ? 'অর্ডার তথ্য আপডেট হয়েছে।' : 'Order updated successfully.');
      setEditingOrder(null);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update order.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    setConfirmDeleteId(null);
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/businesses/${business.id}/orders/${orderId}`, {
        method: 'DELETE',
        businessId: business.id,
      });
      setSelectedOrderIds((prev) => prev.filter((id) => id !== orderId));
      if (selectedOrder?.id === orderId) setSelectedOrder(null);
      setNotice(lang === 'bn' ? 'অর্ডার ডিলিট ও স্টক রিস্টোর হয়েছে।' : 'Order deleted and stock restored.');
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete order.');
    }
  };

  const handleUpdateStatus = async (orderId: string, newStatus: string) => {
    setError('');
    try {
      await apiFetch(`/api/businesses/${business.id}/orders/${orderId}/status`, {
        method: 'PATCH',
        businessId: business.id,
        body: JSON.stringify({ order_status: newStatus }),
      });
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleBulkStatusUpdate = async () => {
    if (selectedOrderIds.length === 0) return;
    setBulkRunning(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ updatedCount: number }>(`/api/businesses/${business.id}/orders/bulk-status`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({ orderIds: selectedOrderIds, order_status: bulkStatus }),
      });
      setNotice(
        lang === 'bn'
          ? `${res.updatedCount}টি অর্ডারের স্ট্যাটাস "${bulkStatus}" করা হয়েছে।`
          : `Updated ${res.updatedCount} order(s) to ${bulkStatus}.`
      );
      setSelectedOrderIds([]);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk status update failed.');
    } finally {
      setBulkRunning(false);
    }
  };

  const handleBulkBookCourier = async () => {
    if (selectedOrderIds.length === 0) return;
    setBulkRunning(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        succeeded: Array<{ orderNumber: string; trackingId: string }>;
        failed: Array<{ orderNumber: string; error: string }>;
      }>(`/api/businesses/${business.id}/orders/bulk-book-courier`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({ orderIds: selectedOrderIds, provider: bulkCourier }),
      });
      setNotice(
        lang === 'bn'
          ? `${bulkCourier.toUpperCase()}-এ ${res.succeeded.length}টি অর্ডার বুক হয়েছে${res.failed.length ? ` (${res.failed.length}টি ব্যর্থ)` : ''}।`
          : `Booked ${res.succeeded.length} parcel(s) via ${bulkCourier.toUpperCase()}${res.failed.length ? ` (${res.failed.length} failed)` : ''}.`
      );
      if (res.failed.length > 0 && res.succeeded.length === 0) {
        setError(res.failed.map((f) => `${f.orderNumber}: ${f.error}`).join(' | '));
      }
      setSelectedOrderIds([]);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk courier booking failed.');
    } finally {
      setBulkRunning(false);
    }
  };

  const handleBookCourier = async (orderId: string, provider: CourierProviderType) => {
    setBookingLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ trackingId: string; consignmentId: string; status: string }>(
        `/api/businesses/${business.id}/orders/${orderId}/book-courier`,
        {
          method: 'POST',
          businessId: business.id,
          body: JSON.stringify({ provider }),
        }
      );
      const pid = res.consignmentId ? `Parcel ID: #${res.consignmentId}` : '';
      const tid = res.trackingId ? `Tracking: ${res.trackingId}` : '';
      setNotice(`${provider.toUpperCase()} booking successful! ${[pid, tid].filter(Boolean).join(' · ')}`);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Courier booking failed.');
    } finally {
      setBookingLoading(false);
    }
  };

  const handleVoiceVerify = async (orderId: string) => {
    setVoiceCallingId(orderId);
    setError('');
    setNotice('');
    try {
      await apiFetch<{ callLog: Record<string, unknown> }>(
        `/api/businesses/${business.id}/orders/${orderId}/voice-verify`,
        { method: 'POST', businessId: business.id }
      );
      setNotice(
        lang === 'bn'
          ? 'অর্ডার কনফার্মেশনের জন্য অটোমেটেড AI ভয়েস কল শুরু করা হয়েছে!'
          : 'AI voice verification call initiated to customer!'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice verification failed. Configure Voice AI first.');
    } finally {
      setVoiceCallingId(null);
    }
  };

  const handleSyncAllCouriers = async () => {
    setSyncingCouriers(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ synced: number }>(`/api/businesses/${business.id}/orders/sync-couriers`, {
        method: 'POST',
        businessId: business.id,
      });
      setNotice(
        lang === 'bn'
          ? `${res.synced}টি পার্সেলের লাইভ স্ট্যাটাস কুরিয়ার থেকে সিঙ্ক করা হয়েছে।`
          : `Synced live parcel status for ${res.synced} active shipment(s).`
      );
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Courier status sync failed.');
    } finally {
      setSyncingCouriers(false);
    }
  };

  const handleSyncSingleShipment = async (shipmentId: string) => {
    setSyncingShipmentId(shipmentId);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ status: string; consignmentId?: string }>(
        `/api/businesses/${business.id}/shipments/${shipmentId}/sync`,
        { method: 'POST', businessId: business.id }
      );
      setNotice(`Parcel status synced: ${res.status}${res.consignmentId ? ` (Parcel ID #${res.consignmentId})` : ''}`);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tracking sync failed.');
    } finally {
      setSyncingShipmentId(null);
    }
  };

  const handleDetectRisk = async (orderId: string, silent = false) => {
    setDetectingOrderId(orderId);
    if (!silent) {
      setError('');
      setNotice('');
    }
    try {
      const res = await apiFetch<{ risk_level: Order['risk_level']; risk_reasons: string[] }>(
        `/api/businesses/${business.id}/orders/${orderId}/detect-risk`,
        { method: 'POST', businessId: business.id }
      );
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, risk_level: res.risk_level, risk_reasons: res.risk_reasons } : o
        )
      );
      setSelectedOrder((prev) =>
        prev && prev.id === orderId ? { ...prev, risk_level: res.risk_level, risk_reasons: res.risk_reasons } : prev
      );
      if (!silent) {
        setNotice(
          lang === 'bn'
            ? `অটো ডিটেকশন আপডেট হয়েছে: ${res.risk_level.toUpperCase()} রিস্ক`
            : `Auto-detection completed: ${res.risk_level.toUpperCase()} risk`
        );
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Auto risk detection failed.');
      }
    } finally {
      setDetectingOrderId(null);
    }
  };

  const handleOpenOrder = (order: Order) => {
    setSelectedOrder(order);
    const existingProvider = (order.shipments?.[0]?.provider || order.courier_name) as CourierProviderType | undefined;
    if (existingProvider && ['steadfast', 'pathao', 'redx', 'carrybee'].includes(existingProvider)) {
      setSelectedCourier(existingProvider);
    } else if (defaultCourier) {
      setSelectedCourier(defaultCourier);
    } else {
      const firstActive = courierAccounts.find((c) => c.is_active)?.provider;
      setSelectedCourier(firstActive || 'steadfast');
    }
    if (!order.risk_reasons || order.risk_reasons.length === 0) {
      void handleDetectRisk(order.id, true);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Order Number',
      'Customer',
      'Phone',
      'Alt Phone',
      'Address',
      'District',
      'Thana',
      'Total',
      'Advance',
      'Status',
      'Risk',
      'Duplicate',
      'Courier',
      'Parcel ID',
      'Tracking ID',
      'Parcel Status',
      'Created At',
    ];
    const rows = filtered.map((o) => {
      const latestShipment = o.shipments?.[0];
      return [
        o.order_number,
        o.customer_name,
        o.customer_phone,
        o.alt_phone || '',
        o.customer_address,
        o.district || '',
        o.thana || '',
        o.total_amount,
        o.advance_payment || 0,
        o.order_status,
        o.risk_level,
        o.is_duplicate ? 'YES' : 'NO',
        o.courier_name || '',
        latestShipment?.consignment_id || '',
        o.tracking_id || '',
        latestShipment?.parcel_status || '',
        o.created_at,
      ];
    });
    downloadCsvFile(`bexpar-orders-${new Date().toISOString().slice(0, 10)}.csv`, header, rows);
  };

  const handlePrintInvoice = (order: Order) => {
    const latestShipment = order.shipments?.[0];
    const html = `
      <!doctype html>
      <html><head><title>Invoice ${order.order_number}</title>
      <style>body{font-family:sans-serif;padding:32px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{border-bottom:1px solid #e2e8f0;padding:10px;text-align:left}th{font-size:12px;color:#64748b}</style>
      </head><body>
      <h2>${business.name} — Invoice</h2>
      <p><strong>Order:</strong> ${order.order_number}<br/><strong>Date:</strong> ${new Date(order.created_at).toLocaleString()}</p>
      <p><strong>Customer:</strong> ${order.customer_name} (${order.customer_phone}${order.alt_phone ? ` / ${order.alt_phone}` : ''})<br/><strong>Address:</strong> ${[order.customer_address, order.thana, order.district].filter(Boolean).join(', ')}</p>
      ${
        order.tracking_id || latestShipment?.consignment_id
          ? `<p><strong>Courier:</strong> ${(order.courier_name || latestShipment?.provider || '').toUpperCase()} ${
              latestShipment?.consignment_id ? `· <strong>Parcel ID:</strong> #${latestShipment.consignment_id}` : ''
            } ${order.tracking_id ? `· <strong>Tracking:</strong> ${order.tracking_id}` : ''}</p>`
          : ''
      }
      <table><thead><tr><th>Item</th><th>Variant</th><th>Qty</th><th>Unit Price</th><th>Total</th></tr></thead><tbody>
      ${(order.items || [])
        .map(
          (i) =>
            `<tr><td>${i.product_name}</td><td>${[i.variant_color, i.variant_size].filter(Boolean).join('/')}</td><td>${i.quantity}</td><td>${i.unit_price}</td><td>${i.total_price}</td></tr>`
        )
        .join('')}
      </tbody></table>
      <p style="text-align:right;margin-top:20px;">Subtotal: ${order.subtotal} · Delivery: ${order.delivery_charge} ${
        order.advance_payment ? `· Advance: -${order.advance_payment}` : ''
      } · <strong>Total: ${order.total_amount} BDT</strong></p>
      </body></html>
    `;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    }
    setTimeout(() => {
      iframe.remove();
    }, 1500);
  };

  const filtered = orders.filter((o) => {
    if (statusFilter !== 'all' && o.order_status !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      const parcelId = o.shipments?.[0]?.consignment_id || '';
      if (
        !o.order_number.toLowerCase().includes(q) &&
        !o.customer_name.toLowerCase().includes(q) &&
        !o.customer_phone.includes(search) &&
        !(o.tracking_id || '').toLowerCase().includes(q) &&
        !parcelId.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  const allFilteredSelected = filtered.length > 0 && filtered.every((o) => selectedOrderIds.includes(o.id));
  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(filtered.map((o) => o.id));
    }
  };

  const renderCourierSummary = (o: Order) => {
    const latest = o.shipments?.[0];
    const provider = (o.courier_name || latest?.provider || '').toUpperCase();
    const parcelId = latest?.consignment_id;
    const tracking = o.tracking_id || latest?.tracking_id;
    const parcelStatus = latest?.parcel_status;

    if (!tracking && !parcelId) {
      return <span className="text-slate-400 text-xs">—</span>;
    }

    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {provider && (
            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-200">
              {provider}
            </span>
          )}
          {parcelStatus && (
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold capitalize ${getParcelStatusClass(parcelStatus)}`}>
              {parcelStatus.replace(/_/g, ' ')}
            </span>
          )}
        </div>
        {parcelId ? (
          <div className="flex items-center gap-1 text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
            <span>Parcel ID: #{parcelId}</span>
            <button
              type="button"
              onClick={() => void copyValue(`pid-${o.id}`, parcelId)}
              title="Copy Parcel ID"
              className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            >
              {copiedKey === `pid-${o.id}` ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
        ) : null}
        {tracking && (
          <div className="flex items-center gap-1 text-[11px] font-mono text-slate-600 dark:text-slate-300">
            <span>Track: {tracking}</span>
            <button
              type="button"
              onClick={() => void copyValue(`tid-${o.id}`, tracking)}
              title="Copy Tracking Code"
              className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            >
              {copiedKey === `tid-${o.id}` ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {lang === 'bn' ? 'অর্ডার ম্যানেজমেন্ট ও রিস্ক অ্যানালাইসিস' : 'Orders & Risk Management'}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
            {lang === 'bn'
              ? 'বাল্ক অ্যাকশন, ডুপ্লিকেট চেক, কুরিয়ার পার্সেল আইডি, ফ্রড ডিটেকশন এবং ভয়েস ভেরিফিকেশন।'
              : 'Bulk actions, duplicate order detection, multi-courier booking, and AI voice confirmation.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingCouriers}
            onClick={() => void handleSyncAllCouriers()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#F3F0FF] dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
          >
            {syncingCouriers ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>{lang === 'bn' ? 'সিঙ্ক কুরিয়ার' : 'Sync Couriers'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F3F0FF]/50 dark:bg-slate-950 text-xs font-semibold text-[#5B35F5] dark:text-[#A78BFA] hover:bg-[#F3F0FF] dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B35F5] text-white text-xs font-semibold hover:bg-[#4924DE] shadow-sm shadow-[#5B35F5]/20 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Manual Order</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900/50 p-3.5 text-xs text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900/50 p-3.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, parcel ID, name, phone..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
        >
          <option value="all">All Statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      {/* Bulk Action Toolbar */}
      {selectedOrderIds.length > 0 && (
        <div className="bg-[#F3F0FF] dark:bg-slate-900 border border-[#5B35F5]/30 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="font-semibold text-[#5B35F5] dark:text-[#A78BFA]">
            {selectedOrderIds.length} {lang === 'bn' ? 'টি অর্ডার নির্বাচিত' : 'order(s) selected'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950 capitalize"
            >
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={bulkRunning}
              onClick={() => void handleBulkStatusUpdate()}
              className="px-3 py-1.5 rounded-xl bg-[#5B35F5] text-white font-semibold hover:bg-[#4924DE] disabled:opacity-60 whitespace-nowrap"
            >
              Apply Status
            </button>

            <span className="text-slate-300 dark:text-slate-700">|</span>

            <select
              value={bulkCourier}
              onChange={(e) => setBulkCourier(e.target.value as CourierProviderType)}
              className="px-2.5 py-1.5 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {COURIER_PROVIDERS.map((cp) => (
                <option key={cp.id} value={cp.id}>
                  {cp.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={bulkRunning}
              onClick={() => void handleBulkBookCourier()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Book Selected</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedOrderIds([])}
              className="px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Mobile Card List */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-500">
            Loading orders...
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 text-center text-sm text-slate-500">
            No orders found.
          </div>
        ) : (
          filtered.map((o) => (
            <div
              key={o.id}
              className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-4 bx-card space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={selectedOrderIds.includes(o.id)}
                    onChange={() => toggleSelectOrder(o.id)}
                    className="mt-1 rounded text-[#5B35F5]"
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">{o.order_number}</span>
                      {o.is_duplicate && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                          Duplicate
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">{o.customer_name}</div>
                    <div className="text-xs font-mono text-slate-600 dark:text-slate-300">{o.customer_phone}</div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-bold text-sm tabular-nums text-slate-900 dark:text-white">
                    {formatMoney(o.total_amount)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                    {new Date(o.created_at).toLocaleDateString()}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 p-2.5 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold uppercase ${getRiskBadgeClass(o.risk_level)}`}>
                    {o.risk_level} risk
                  </span>
                  {o.risk_reasons?.[0] ? (
                    <span className="text-[11px] text-slate-600 dark:text-slate-300">{o.risk_reasons[0]}</span>
                  ) : (
                    <span className="text-[11px] text-slate-500">Tap detect for courier ratio</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={detectingOrderId === o.id}
                  onClick={() => void handleDetectRisk(o.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F3F0FF] dark:bg-slate-800 text-[#5B35F5] dark:text-[#A78BFA] text-[11px] font-semibold"
                >
                  {detectingOrderId === o.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  <span>{lang === 'bn' ? 'অটো চেক' : 'Detect'}</span>
                </button>
              </div>

              <div className="rounded-xl bg-[#F9F7FF] dark:bg-slate-950/70 p-2.5 border border-[#E6E0FF] dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-500 uppercase mb-1">
                  {lang === 'bn' ? 'কুরিয়ার ও পার্সেল আইডি' : 'Courier & Parcel ID'}
                </div>
                {renderCourierSummary(o)}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <select
                  value={o.order_status}
                  onChange={(e) => void handleUpdateStatus(o.id, e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs capitalize"
                >
                  {ORDER_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditModal(o)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    title="Edit"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenOrder(o)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F3F0FF] dark:bg-slate-800 text-[#5B35F5] dark:text-[#A78BFA] text-xs font-semibold"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'বিস্তারিত' : 'Details'}</span>
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl bx-card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#F9F7FF] dark:bg-slate-950/60 border-b border-[#E6E0FF] dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
            <tr>
              <th className="py-3.5 pl-4 pr-2 w-8">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAll}
                  className="rounded text-[#5B35F5]"
                  aria-label="Select all orders"
                />
              </th>
              <th className="py-3.5 px-3 font-semibold">Order</th>
              <th className="py-3.5 px-3 font-semibold">Customer</th>
              <th className="py-3.5 px-3 font-semibold">Source</th>
              <th className="py-3.5 px-3 font-semibold">Risk &amp; Auto-Detection</th>
              <th className="py-3.5 px-3 font-semibold text-right">Total</th>
              <th className="py-3.5 px-3 font-semibold">Status</th>
              <th className="py-3.5 px-3 font-semibold">Courier &amp; Parcel ID</th>
              <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-xs text-slate-500">
                  Loading orders...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-sm text-slate-500">
                  No orders found.
                </td>
              </tr>
            ) : (
              filtered.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-top">
                  <td className="py-3 pl-4 pr-2">
                    <input
                      type="checkbox"
                      checked={selectedOrderIds.includes(o.id)}
                      onChange={() => toggleSelectOrder(o.id)}
                      className="rounded text-[#5B35F5]"
                      aria-label={`Select order ${o.order_number}`}
                    />
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">{o.order_number}</span>
                      {o.is_duplicate && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                          Dup
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">{new Date(o.created_at).toLocaleDateString()}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-medium text-slate-900 dark:text-white">{o.customer_name}</div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 font-mono">{o.customer_phone}</div>
                    {(o.district || o.thana) && (
                      <div className="text-[11px] text-slate-400">{[o.thana, o.district].filter(Boolean).join(', ')}</div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-xs capitalize text-slate-600 dark:text-slate-300">
                    {o.order_source.replace(/_/g, ' ')}
                  </td>
                  <td className="py-3 px-3 text-xs max-w-[230px]">
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold uppercase ${getRiskBadgeClass(o.risk_level)}`}>
                        {o.risk_level} risk
                      </span>
                      <button
                        type="button"
                        disabled={detectingOrderId === o.id}
                        onClick={() => void handleDetectRisk(o.id)}
                        title="Re-run Courier & Fraud Auto-Detection"
                        className="p-1 rounded hover:bg-[#F3F0FF] dark:hover:bg-slate-800 text-[#5B35F5] dark:text-[#A78BFA]"
                      >
                        {detectingOrderId === o.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                      </button>
                    </div>
                    {o.risk_reasons?.[0] && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                        {o.risk_reasons[0]}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-semibold tabular-nums">
                    <div>{formatMoney(o.total_amount)}</div>
                    {Number(o.advance_payment || 0) > 0 && (
                      <div className="text-[10px] text-emerald-600">Adv: {formatMoney(o.advance_payment || 0)}</div>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    <select
                      value={o.order_status}
                      onChange={(e) => void handleUpdateStatus(o.id, e.target.value)}
                      className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs capitalize"
                    >
                      {ORDER_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-3">{renderCourierSummary(o)}</td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenOrder(o)}
                        aria-label={`View order ${o.order_number}`}
                        className="p-1.5 rounded-lg hover:bg-[#F3F0FF] dark:hover:bg-slate-800 text-[#5B35F5] dark:text-[#A78BFA]"
                        title="View Details"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(o)}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                        title="Edit Order"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === o.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteOrder(o.id)}
                            className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[10px]"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(o.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600"
                          title="Delete Order"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Order Detail Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl my-8 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white font-mono">{selectedOrder.order_number}</h2>
                  {selectedOrder.is_duplicate && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                      Duplicate Phone Alert
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {selectedOrder.customer_name} · {selectedOrder.customer_phone}
                  {selectedOrder.alt_phone ? ` / ${selectedOrder.alt_phone}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={voiceCallingId === selectedOrder.id}
                  onClick={() => void handleVoiceVerify(selectedOrder.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F3F0FF] dark:bg-slate-800 text-[#5B35F5] dark:text-[#A78BFA] text-xs font-semibold disabled:opacity-60"
                >
                  {voiceCallingId === selectedOrder.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <PhoneCall className="w-3.5 h-3.5" />
                  )}
                  <span>{lang === 'bn' ? 'AI ভয়েস কল' : 'AI Voice Verify'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintInvoice(selectedOrder)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Invoice</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  aria-label="Close"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
              <div>
                <strong>Delivery Address:</strong>{' '}
                {[selectedOrder.customer_address, selectedOrder.thana, selectedOrder.district].filter(Boolean).join(', ')}
              </div>
              {selectedOrder.notes && (
                <div className="text-slate-500">
                  <strong>Note:</strong> {selectedOrder.notes}
                </div>
              )}
            </div>

            {/* Risk & Fraud Auto-Detection */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5 bg-slate-50/50 dark:bg-slate-950/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {selectedOrder.risk_level === 'low' ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-amber-600" />
                  )}
                  <span>{lang === 'bn' ? 'অটো রিস্ক ও কুরিয়ার ডিটেকশন:' : 'Risk & Courier Auto-Detection:'}</span>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] uppercase ${getRiskBadgeClass(selectedOrder.risk_level)}`}>
                    {selectedOrder.risk_level}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={detectingOrderId === selectedOrder.id}
                  onClick={() => void handleDetectRisk(selectedOrder.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#5B35F5] dark:text-[#A78BFA] hover:bg-[#F3F0FF] dark:hover:bg-slate-800 disabled:opacity-60"
                >
                  {detectingOrderId === selectedOrder.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{lang === 'bn' ? 'আবার চেক করুন' : 'Run Auto-Detection'}</span>
                </button>
              </div>
              {selectedOrder.risk_reasons?.length > 0 ? (
                <ul className="text-xs text-slate-700 dark:text-slate-300 list-disc pl-5 space-y-1">
                  {selectedOrder.risk_reasons.map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">
                  {detectingOrderId === selectedOrder.id
                    ? 'Checking store history & courier delivery ratio...'
                    : 'Click Run Auto-Detection to fetch courier parcel history and risk signals.'}
                </p>
              )}
            </div>

            {/* Items */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2 px-3 text-left">Item</th>
                    <th className="py-2 px-3 text-right">Qty</th>
                    <th className="py-2 px-3 text-right">Unit</th>
                    <th className="py-2 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(selectedOrder.items || []).map((it) => (
                    <tr key={it.id}>
                      <td className="py-2 px-3">
                        {it.product_name} {it.variant_color || it.variant_size ? `(${it.variant_color} ${it.variant_size})` : ''}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{it.quantity}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatMoney(it.unit_price)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">{formatMoney(it.total_price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="p-3 bg-slate-50 dark:bg-slate-950 text-right text-xs space-y-1">
                <div>Delivery: {formatMoney(selectedOrder.delivery_charge)}</div>
                {Number(selectedOrder.discount || 0) > 0 && <div>Discount: -{formatMoney(selectedOrder.discount)}</div>}
                {Number(selectedOrder.advance_payment || 0) > 0 && (
                  <div className="text-emerald-600">Advance Paid: {formatMoney(selectedOrder.advance_payment || 0)}</div>
                )}
                <div className="text-sm font-bold">Total: {formatMoney(selectedOrder.total_amount)}</div>
              </div>
            </div>

            {/* Courier Shipment Details & Booking */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
              {selectedOrder.shipments && selectedOrder.shipments.length > 0 ? (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white uppercase">
                      <Truck className="w-4 h-4 text-emerald-600" />
                      <span>{selectedOrder.shipments[0].provider} Parcel</span>
                      <span className={`px-2 py-0.5 rounded-md text-[11px] capitalize ${getParcelStatusClass(selectedOrder.shipments[0].parcel_status)}`}>
                        {selectedOrder.shipments[0].parcel_status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={syncingShipmentId === selectedOrder.shipments[0].id}
                      onClick={() => void handleSyncSingleShipment(selectedOrder.shipments![0].id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                    >
                      {syncingShipmentId === selectedOrder.shipments[0].id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>{lang === 'bn' ? 'স্ট্যাটাস সিঙ্ক' : 'Sync Status'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="bg-white dark:bg-slate-900 rounded-lg p-2.5 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[10px] uppercase text-slate-500 font-semibold">Parcel ID</div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                          {selectedOrder.shipments[0].consignment_id ? `#${selectedOrder.shipments[0].consignment_id}` : 'Pending Sync'}
                        </div>
                      </div>
                      {selectedOrder.shipments[0].consignment_id && (
                        <button
                          type="button"
                          onClick={() => void copyValue('modal-pid', selectedOrder.shipments![0].consignment_id!)}
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                        >
                          {copiedKey === 'modal-pid' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>

                    <div className="bg-white dark:bg-slate-900 rounded-lg p-2.5 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase text-slate-500 font-semibold">Tracking Code</div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                          {selectedOrder.shipments[0].tracking_id}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void copyValue('modal-tid', selectedOrder.shipments![0].tracking_id)}
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                        >
                          {copiedKey === 'modal-tid' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        {selectedOrder.shipments[0].provider === 'steadfast' && (
                          <a
                            href={`https://steadfast.com.bd/t/${encodeURIComponent(selectedOrder.shipments[0].tracking_id)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-indigo-600 dark:text-indigo-400"
                            title="Track on Steadfast"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : selectedOrder.tracking_id ? (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 text-xs">
                  <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                    Booked ({selectedOrder.courier_name}): {selectedOrder.tracking_id}
                  </span>
                </div>
              ) : null}

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {selectedOrder.tracking_id
                      ? lang === 'bn'
                        ? 'এই অর্ডারের জন্য কুরিয়ার পরিবর্তন বা পুনরায় বুক করুন:'
                        : 'Switch courier or create a new booking for this order:'
                      : lang === 'bn'
                      ? 'এই অর্ডারের জন্য কুরিয়ার নির্বাচন করে পার্সেল বুক করুন:'
                      : 'Select courier for this order & book parcel:'}
                  </div>
                  {defaultCourier && (
                    <span className="px-2 py-0.5 rounded-full bg-[#F3F0FF] dark:bg-[#5B35F5]/20 text-[#5B35F5] dark:text-[#A78BFA] text-[10px] font-semibold uppercase">
                      {lang === 'bn' ? `ডিফল্ট: ${defaultCourier}` : `Default: ${defaultCourier}`}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {COURIER_PROVIDERS.map(({ id: prov, label }) => {
                    const acc = courierAccounts.find((c) => c.provider === prov);
                    const isConfigured = Boolean(acc);
                    const isActive = Boolean(acc?.is_active);
                    const isSelected = selectedCourier === prov;
                    const isDef = defaultCourier === prov || acc?.is_default;
                    return (
                      <button
                        key={prov}
                        type="button"
                        onClick={() => setSelectedCourier(prov)}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left text-xs transition-all ${
                          isSelected
                            ? 'border-[#5B35F5] bg-[#F3F0FF]/80 dark:bg-[#5B35F5]/15 ring-2 ring-[#5B35F5]/20'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#5B35F5]/50'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                              isSelected ? 'border-[#5B35F5] bg-[#5B35F5]' : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white truncate">{label}</span>
                          {isDef && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 text-[10px] font-semibold">
                              Default
                            </span>
                          )}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                            !isConfigured
                              ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                              : isActive
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                          }`}
                        >
                          {!isConfigured ? (lang === 'bn' ? 'সেটআপ নেই' : 'Not Setup') : isActive ? 'Active' : 'Inactive'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {(() => {
                  const chosenAcc = courierAccounts.find((c) => c.provider === selectedCourier);
                  const canBook = Boolean(chosenAcc?.is_active);
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-600 dark:text-slate-400">
                        {!chosenAcc
                          ? lang === 'bn'
                            ? `${selectedCourier.toUpperCase()} এখনো Integrations থেকে কানেক্ট করা হয়নি।`
                            : `${selectedCourier.toUpperCase()} is not connected yet in Integrations.`
                          : !chosenAcc.is_active
                          ? lang === 'bn'
                            ? `${selectedCourier.toUpperCase()} বর্তমানে Inactive আছে। Integrations থেকে Active করুন।`
                            : `${selectedCourier.toUpperCase()} is currently Inactive. Enable it in Integrations.`
                          : lang === 'bn'
                          ? `${selectedCourier.toUpperCase()} এর মাধ্যমে প্রকৃত পার্সেল বুকিং হবে ও Tracking ID সেভ হবে।`
                          : `Parcel will be booked via ${selectedCourier.toUpperCase()} and Tracking ID will be saved.`}
                      </span>
                      <button
                        type="button"
                        disabled={bookingLoading || !canBook}
                        onClick={() => void handleBookCourier(selectedOrder.id, selectedCourier)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                      >
                        {bookingLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Truck className="w-3.5 h-3.5" />}
                        <span>
                          {lang === 'bn'
                            ? `${selectedCourier.toUpperCase()}-এ পার্সেল পাঠান`
                            : `Book via ${selectedCourier.toUpperCase()}`}
                        </span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Order Modal */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl my-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold font-mono">Edit Order · {editingOrder.order_number}</h2>
              <button type="button" onClick={() => setEditingOrder(null)} className="p-1.5 rounded-lg text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Customer Name</label>
                  <input type="text" required value={eName} onChange={(e) => setEName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Phone</label>
                  <input type="tel" required value={ePhone} onChange={(e) => setEPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Alt Phone</label>
                  <input type="tel" value={eAltPhone} onChange={(e) => setEAltPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">District</label>
                  <input type="text" value={eDistrict} onChange={(e) => setEDistrict(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Thana / Area</label>
                  <input type="text" value={eThana} onChange={(e) => setEThana(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Delivery Address</label>
                <input type="text" required value={eAddress} onChange={(e) => setEAddress(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Discount (৳)</label>
                  <input type="number" min="0" value={eDiscount} onChange={(e) => setEDiscount(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Delivery (৳)</label>
                  <input type="number" min="0" value={eDelivery} onChange={(e) => setEDelivery(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Advance Paid</label>
                  <input type="number" min="0" value={eAdvance} onChange={(e) => setEAdvance(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Payment</label>
                  <select value={ePaymentStatus} onChange={(e) => setEPaymentStatus(e.target.value as typeof ePaymentStatus)} className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="unpaid">Unpaid</option>
                    <option value="partial">Partial</option>
                    <option value="paid">Paid</option>
                    <option value="refunded">Refunded</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Internal / Courier Note</label>
                <textarea rows={2} value={eNotes} onChange={(e) => setENotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingOrder(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold">
                  Cancel
                </button>
                <button type="submit" disabled={savingEdit} className="px-4 py-2 rounded-xl bg-[#5B35F5] text-white font-semibold hover:bg-[#4924DE] disabled:opacity-60">
                  {savingEdit ? 'Saving...' : 'Save Order Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Manual Order Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl my-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold">Create Manual Order</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1.5 rounded-lg text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateOrder} className="space-y-3 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Customer Name *"
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="tel"
                  required
                  placeholder="Phone Number *"
                  value={cPhone}
                  onChange={(e) => setCPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              {duplicateCheck?.isDuplicate && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">
                      Duplicate Alert: {duplicateCheck.recentCount} recent order(s) found in last 48h!
                    </div>
                    <div className="text-[11px]">
                      {duplicateCheck.recentOrders.map((ro) => `${ro.order_number} (${ro.order_status})`).join(', ')}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="tel"
                  placeholder="Alt Phone"
                  value={cAltPhone}
                  onChange={(e) => setCAltPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="text"
                  placeholder="District"
                  value={cDistrict}
                  onChange={(e) => setCDistrict(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="text"
                  placeholder="Thana / Area"
                  value={cThana}
                  onChange={(e) => setCThana(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <input
                type="text"
                required
                placeholder="Full Delivery Address *"
                value={cAddress}
                onChange={(e) => setCAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                required
                value={selectedProdId}
                onChange={(e) => setSelectedProdId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Select Product...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatMoney(p.discount_price ?? p.regular_price)} (Stock: {p.stock_quantity})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="text-xs text-slate-500">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    value={qty}
                    onChange={(e) => setQty(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Delivery</label>
                  <input
                    type="number"
                    min="0"
                    value={deliveryCharge}
                    onChange={(e) => setDeliveryCharge(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Advance Paid</label>
                  <input
                    type="number"
                    min="0"
                    value={advancePayment}
                    onChange={(e) => setAdvancePayment(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Initial Status</label>
                  <select
                    value={initialStatus}
                    onChange={(e) => setInitialStatus(e.target.value as 'new' | 'pending' | 'confirmed')}
                    className="w-full px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="new">New</option>
                    <option value="pending">Pending</option>
                    <option value="confirmed">Confirmed</option>
                  </select>
                </div>
              </div>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-[#5B35F5] text-white text-sm font-semibold hover:bg-[#4924DE]">
                Create Order
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
