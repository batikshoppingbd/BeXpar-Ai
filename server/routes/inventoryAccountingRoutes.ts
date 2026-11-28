import { Router } from 'express';
import { getSupabaseAdmin } from '../config/supabaseConfig.ts';
import { requireAuth, requireBusinessAccess, requireFeature, type AuthedRequest } from '../middleware/auth.ts';
import { getCourierPerformanceMetrics } from '../services/courierService.ts';

const router = Router();

// ==================== SUPPLIERS & INVENTORY MANAGEMENT ====================

router.get('/businesses/:businessId/suppliers', requireAuth, requireBusinessAccess('products'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from('suppliers')
      .select('*')
      .eq('business_id', req.businessId!)
      .order('created_at', { ascending: false });
    if (error) return res.status(400).json({ error: error.message });
    return res.json({ suppliers: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load suppliers.' });
  }
});

router.post('/businesses/:businessId/suppliers', requireAuth, requireBusinessAccess('products'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { name, phone, email, company, address, notes } = req.body as Record<string, string>;
    if (!name?.trim()) return res.status(400).json({ error: 'Supplier name is required.' });
    const { data, error } = await admin
      .from('suppliers')
      .insert({
        business_id: req.businessId!,
        name: name.trim(),
        phone: (phone || '').trim(),
        email: (email || '').trim(),
        company: (company || '').trim(),
        address: (address || '').trim(),
        notes: (notes || '').trim(),
      })
      .select('*')
      .single();
    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ supplier: data });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create supplier.' });
  }
});

router.delete('/businesses/:businessId/suppliers/:supplierId', requireAuth, requireBusinessAccess('products'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from('suppliers')
      .delete()
      .eq('id', req.params.supplierId)
      .eq('business_id', req.businessId!);
    if (error) return res.status(400).json({ error: error.message });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete supplier.' });
  }
});

router.get('/businesses/:businessId/inventory/overview', requireAuth, requireBusinessAccess('products'), requireFeature('inventory'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const businessId = req.businessId!;
    const [{ data: products }, { data: purchases }, { data: movements }, { data: suppliers }] = await Promise.all([
      admin.from('products').select('id, name, sku, category_name, stock_quantity, low_stock_threshold, purchase_cost, regular_price, discount_price, status').eq('business_id', businessId).order('name'),
      admin.from('inventory_purchases').select('*, supplier:suppliers(id, name, company), product:products(id, name, sku)').eq('business_id', businessId).order('created_at', { ascending: false }).limit(80),
      admin.from('inventory_movements').select('*, product:products(id, name, sku)').eq('business_id', businessId).order('created_at', { ascending: false }).limit(120),
      admin.from('suppliers').select('*').eq('business_id', businessId).order('name'),
    ]);

    const tallyMap = new Map<string, { purchased: number; sold: number; returned: number; damaged: number }>();
    for (const m of movements || []) {
      const pid = String(m.product_id);
      const cur = tallyMap.get(pid) || { purchased: 0, sold: 0, returned: 0, damaged: 0 };
      const ch = Math.abs(Number(m.quantity_change || 0));
      if (m.movement_type === 'purchase') cur.purchased += ch;
      else if (m.movement_type === 'sale') cur.sold += ch;
      else if (m.movement_type === 'return') cur.returned += ch;
      else if (m.movement_type === 'damage') cur.damaged += ch;
      tallyMap.set(pid, cur);
    }

    const enrichedProducts = (products || []).map((p) => ({
      ...p,
      ...(tallyMap.get(p.id) || { purchased: 0, sold: 0, returned: 0, damaged: 0 }),
    }));

    return res.json({
      products: enrichedProducts,
      purchases: purchases || [],
      movements: movements || [],
      suppliers: suppliers || [],
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load inventory overview.' });
  }
});

router.post('/businesses/:businessId/inventory/purchases', requireAuth, requireBusinessAccess('products'), requireFeature('inventory'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const businessId = req.businessId!;
    const { supplier_id, product_id, quantity, unit_cost, paid_amount, invoice_ref, notes, purchase_date, record_expense } = req.body as {
      supplier_id?: string;
      product_id?: string;
      quantity?: number;
      unit_cost?: number;
      paid_amount?: number;
      invoice_ref?: string;
      notes?: string;
      purchase_date?: string;
      record_expense?: boolean;
    };

    const qty = Math.max(1, Math.round(Number(quantity || 0)));
    const cost = Math.max(0, Number(unit_cost || 0));
    if (!product_id || qty <= 0) {
      return res.status(400).json({ error: 'Product and positive quantity are required.' });
    }

    const { data: product } = await admin
      .from('products')
      .select('id, name, stock_quantity, status')
      .eq('id', product_id)
      .eq('business_id', businessId)
      .maybeSingle();

    if (!product) return res.status(404).json({ error: 'Product not found.' });

    const totalCost = qty * cost;
    const paid = Math.min(totalCost, Math.max(0, Number(paid_amount ?? totalCost)));
    const due = Math.max(0, totalCost - paid);

    const { data: purchase, error } = await admin
      .from('inventory_purchases')
      .insert({
        business_id: businessId,
        supplier_id: supplier_id || null,
        product_id,
        quantity: qty,
        unit_cost: cost,
        total_cost: totalCost,
        paid_amount: paid,
        due_amount: due,
        invoice_ref: (invoice_ref || '').trim(),
        notes: (notes || '').trim(),
        purchase_date: purchase_date || new Date().toISOString().slice(0, 10),
        created_by: req.user!.id,
      })
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });

    const stockBefore = Number(product.stock_quantity || 0);
    const stockAfter = stockBefore + qty;
    await admin
      .from('products')
      .update({
        stock_quantity: stockAfter,
        ...(cost > 0 ? { purchase_cost: cost } : {}),
        ...(product.status === 'out_of_stock' && stockAfter > 0 ? { status: 'active' } : {}),
      })
      .eq('id', product_id)
      .eq('business_id', businessId);

    await admin.from('inventory_movements').insert({
      business_id: businessId,
      product_id,
      movement_type: 'purchase',
      quantity_change: qty,
      stock_before: stockBefore,
      stock_after: stockAfter,
      reference_type: 'purchase',
      reference_id: purchase.id,
      note: notes || `Stock purchase (${qty} units @ ৳${cost})`,
      created_by: req.user!.id,
    });

    if (record_expense !== false && totalCost > 0) {
      await admin.from('accounting_entries').insert({
        business_id: businessId,
        entry_type: 'expense',
        category: 'inventory_purchase',
        title: `Stock Purchase: ${product.name} (${qty} pcs)`,
        amount: totalCost,
        paid_amount: paid,
        payment_status: due === 0 ? 'paid' : paid > 0 ? 'partial' : 'due',
        payment_method: 'cash',
        reference_type: 'purchase',
        reference_id: purchase.id,
        entry_date: purchase_date || new Date().toISOString().slice(0, 10),
        notes: invoice_ref || notes || '',
        created_by: req.user!.id,
      });
    }

    return res.status(201).json({ purchase, stockAfter });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Purchase entry failed.' });
  }
});

router.post('/businesses/:businessId/inventory/adjust', requireAuth, requireBusinessAccess('products'), requireFeature('inventory'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const businessId = req.businessId!;
    const { product_id, movement_type, quantity_change, note } = req.body as {
      product_id?: string;
      movement_type?: 'damage' | 'return' | 'adjustment';
      quantity_change?: number;
      note?: string;
    };

    if (!product_id || !quantity_change) {
      return res.status(400).json({ error: 'Product and quantity change are required.' });
    }

    const { data: product } = await admin
      .from('products')
      .select('id, stock_quantity, status')
      .eq('id', product_id)
      .eq('business_id', businessId)
      .maybeSingle();

    if (!product) return res.status(404).json({ error: 'Product not found.' });

    const mType = movement_type && ['damage', 'return', 'adjustment'].includes(movement_type) ? movement_type : 'adjustment';
    const rawQty = Math.round(Number(quantity_change));
    const delta = mType === 'damage' ? -Math.abs(rawQty) : mType === 'return' ? Math.abs(rawQty) : rawQty;
    const stockBefore = Number(product.stock_quantity || 0);
    const stockAfter = Math.max(0, stockBefore + delta);

    await admin
      .from('products')
      .update({
        stock_quantity: stockAfter,
        ...(stockAfter === 0 && product.status === 'active' ? { status: 'out_of_stock' } : {}),
        ...(stockAfter > 0 && product.status === 'out_of_stock' ? { status: 'active' } : {}),
      })
      .eq('id', product_id)
      .eq('business_id', businessId);

    const { data: movement, error } = await admin
      .from('inventory_movements')
      .insert({
        business_id: businessId,
        product_id,
        movement_type: mType,
        quantity_change: delta,
        stock_before: stockBefore,
        stock_after: stockAfter,
        reference_type: 'manual_adjustment',
        note: (note || `${mType} adjustment`).trim(),
        created_by: req.user!.id,
      })
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ movement, stockAfter });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Stock adjustment failed.' });
  }
});

// ==================== ACCOUNTING & EXPENSE MANAGEMENT ====================

router.get('/businesses/:businessId/accounting/overview', requireAuth, requireBusinessAccess('analytics'), requireFeature('accounting'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const businessId = req.businessId!;
    const start = req.query.start as string | undefined;
    const end = req.query.end as string | undefined;

    let entryQuery = admin
      .from('accounting_entries')
      .select('*')
      .eq('business_id', businessId)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (start) entryQuery = entryQuery.gte('entry_date', start);
    if (end) entryQuery = entryQuery.lte('entry_date', end);

    let orderQuery = admin
      .from('orders')
      .select('id, total_amount, advance_payment, delivery_charge, payment_status, order_status, created_at')
      .eq('business_id', businessId);
    if (start) orderQuery = orderQuery.gte('created_at', `${start}T00:00:00.000Z`);
    if (end) orderQuery = orderQuery.lte('created_at', `${end}T23:59:59.999Z`);

    const [{ data: entries, error }, { data: orders }, { data: orderItems }] = await Promise.all([
      entryQuery,
      orderQuery,
      admin.from('order_items').select('order_id, quantity, unit_cost').eq('business_id', businessId),
    ]);

    if (error) return res.status(400).json({ error: error.message });

    const validOrders = (orders || []).filter((o) => !['cancelled', 'returned', 'refunded'].includes(o.order_status));
    const orderRevenue = validOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const validOrderIds = new Set(validOrders.map((o) => o.id));
    const cogs = (orderItems || [])
      .filter((i) => validOrderIds.has(i.order_id))
      .reduce((s, i) => s + Number(i.unit_cost || 0) * Number(i.quantity || 1), 0);

    const entryList = entries || [];
    const manualIncome = entryList.filter((e) => e.entry_type === 'income').reduce((s, e) => s + Number(e.amount || 0), 0);
    const totalExpenses = entryList.filter((e) => e.entry_type === 'expense').reduce((s, e) => s + Number(e.amount || 0), 0);
    const paidIncomeCash = entryList.filter((e) => e.entry_type === 'income').reduce((s, e) => s + Number(e.paid_amount || 0), 0);
    const paidExpenseCash = entryList.filter((e) => e.entry_type === 'expense').reduce((s, e) => s + Number(e.paid_amount || 0), 0);

    const dueReceivables = entryList
      .filter((e) => e.entry_type === 'income' && e.payment_status !== 'paid')
      .reduce((s, e) => s + Math.max(0, Number(e.amount || 0) - Number(e.paid_amount || 0)), 0) +
      validOrders
        .filter((o) => o.payment_status !== 'paid')
        .reduce((s, o) => s + Math.max(0, Number(o.total_amount || 0) - Number(o.advance_payment || 0)), 0);

    const duePayables = entryList
      .filter((e) => e.entry_type === 'expense' && e.payment_status !== 'paid')
      .reduce((s, e) => s + Math.max(0, Number(e.amount || 0) - Number(e.paid_amount || 0)), 0);

    const orderCollectedCash = validOrders.reduce(
      (s, o) => s + (o.payment_status === 'paid' ? Number(o.total_amount || 0) : Number(o.advance_payment || 0)),
      0
    );

    const totalIncome = orderRevenue + manualIncome;
    const netProfit = totalIncome - totalExpenses - cogs;
    const cashBalance = orderCollectedCash + paidIncomeCash - paidExpenseCash;

    const categoryTotals: Record<string, { income: number; expense: number }> = {};
    for (const e of entryList) {
      const cat = String(e.category || 'general');
      if (!categoryTotals[cat]) categoryTotals[cat] = { income: 0, expense: 0 };
      if (e.entry_type === 'income') categoryTotals[cat].income += Number(e.amount || 0);
      else categoryTotals[cat].expense += Number(e.amount || 0);
    }

    return res.json({
      summary: {
        orderRevenue,
        manualIncome,
        totalIncome,
        totalExpenses,
        cogs,
        netProfit,
        cashBalance,
        dueReceivables,
        duePayables,
      },
      categoryBreakdown: Object.entries(categoryTotals).map(([category, vals]) => ({ category, ...vals })),
      entries: entryList,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load accounting summary.' });
  }
});

router.post('/businesses/:businessId/accounting/entries', requireAuth, requireBusinessAccess('analytics'), requireFeature('accounting'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { entry_type, category, title, amount, paid_amount, payment_status, payment_method, entry_date, notes } = req.body as {
      entry_type?: 'income' | 'expense';
      category?: string;
      title?: string;
      amount?: number;
      paid_amount?: number;
      payment_status?: 'paid' | 'partial' | 'due';
      payment_method?: string;
      entry_date?: string;
      notes?: string;
    };

    if (!title?.trim() || Number(amount || 0) <= 0) {
      return res.status(400).json({ error: 'Entry title and positive amount are required.' });
    }

    const totalAmt = Math.max(0, Number(amount));
    const status = payment_status && ['paid', 'partial', 'due'].includes(payment_status) ? payment_status : 'paid';
    const paidAmt =
      status === 'paid' ? totalAmt : status === 'due' ? 0 : Math.min(totalAmt, Math.max(0, Number(paid_amount || 0)));

    const { data, error } = await admin
      .from('accounting_entries')
      .insert({
        business_id: req.businessId!,
        entry_type: entry_type === 'income' ? 'income' : 'expense',
        category: (category || 'general').trim(),
        title: title.trim(),
        amount: totalAmt,
        paid_amount: paidAmt,
        payment_status: status,
        payment_method: (payment_method || 'cash').trim(),
        entry_date: entry_date || new Date().toISOString().slice(0, 10),
        notes: (notes || '').trim(),
        created_by: req.user!.id,
      })
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.status(201).json({ entry: data });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create accounting entry.' });
  }
});

router.patch('/businesses/:businessId/accounting/entries/:entryId', requireAuth, requireBusinessAccess('analytics'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { payment_status, paid_amount, title, category, notes, amount } = req.body as Record<string, unknown>;
    const { data, error } = await admin
      .from('accounting_entries')
      .update({
        ...(payment_status !== undefined ? { payment_status } : {}),
        ...(paid_amount !== undefined ? { paid_amount: Number(paid_amount) } : {}),
        ...(amount !== undefined ? { amount: Number(amount) } : {}),
        ...(title !== undefined ? { title: String(title).trim() } : {}),
        ...(category !== undefined ? { category: String(category).trim() } : {}),
        ...(notes !== undefined ? { notes: String(notes).trim() } : {}),
      })
      .eq('id', req.params.entryId)
      .eq('business_id', req.businessId!)
      .select('*')
      .single();

    if (error) return res.status(400).json({ error: error.message });
    return res.json({ entry: data });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update accounting entry.' });
  }
});

router.delete('/businesses/:businessId/accounting/entries/:entryId', requireAuth, requireBusinessAccess('analytics'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const { error } = await admin
      .from('accounting_entries')
      .delete()
      .eq('id', req.params.entryId)
      .eq('business_id', req.businessId!);
    if (error) return res.status(400).json({ error: error.message });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete entry.' });
  }
});

// ==================== COMPREHENSIVE 8-MODULE REPORTS ====================

router.get('/businesses/:businessId/reports/comprehensive', requireAuth, requireBusinessAccess('analytics'), requireFeature('analytics'), async (req: AuthedRequest, res) => {
  try {
    const admin = getSupabaseAdmin();
    const businessId = req.businessId!;
    const endDate = req.query.end ? new Date(`${String(req.query.end)}T23:59:59.999Z`) : new Date();
    const startDate = req.query.start
      ? new Date(`${String(req.query.start)}T00:00:00.000Z`)
      : new Date(endDate.getTime() - 30 * 86400000);

    const startIso = startDate.toISOString();
    const endIso = endDate.toISOString();
    const startDay = startIso.slice(0, 10);
    const endDay = endIso.slice(0, 10);

    const [
      { data: orders },
      { data: orderItems },
      { data: customers },
      { data: products },
      { data: movements },
      { data: entries },
      { data: capiEvents },
      courierPerf,
    ] = await Promise.all([
      admin.from('orders').select('*').eq('business_id', businessId).gte('created_at', startIso).lte('created_at', endIso).order('created_at', { ascending: false }),
      admin.from('order_items').select('*').eq('business_id', businessId).gte('created_at', startIso).lte('created_at', endIso),
      admin.from('customers').select('*').eq('business_id', businessId).order('total_spent', { ascending: false }),
      admin.from('products').select('id, name, sku, category_name, stock_quantity, low_stock_threshold, purchase_cost, regular_price, discount_price').eq('business_id', businessId),
      admin.from('inventory_movements').select('*, product:products(name, sku)').eq('business_id', businessId).gte('created_at', startIso).lte('created_at', endIso).order('created_at', { ascending: false }).limit(200),
      admin.from('accounting_entries').select('*').eq('business_id', businessId).gte('entry_date', startDay).lte('entry_date', endDay).order('entry_date', { ascending: false }),
      admin.from('meta_capi_events').select('*').eq('business_id', businessId).gte('created_at', startIso).lte('created_at', endIso).order('created_at', { ascending: false }),
      getCourierPerformanceMetrics(businessId),
    ]);

    const orderList = orders || [];
    const activeOrders = orderList.filter((o) => !['cancelled', 'returned', 'refunded'].includes(o.order_status));
    const activeIds = new Set(activeOrders.map((o) => o.id));
    const totalSales = activeOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const totalDiscount = activeOrders.reduce((s, o) => s + Number(o.discount || 0), 0);
    const totalDelivery = activeOrders.reduce((s, o) => s + Number(o.delivery_charge || 0), 0);
    const totalCogs = (orderItems || []).filter((i) => activeIds.has(i.order_id)).reduce((s, i) => s + Number(i.unit_cost || 0) * Number(i.quantity || 1), 0);

    // Daily sales breakdown
    const salesByDay = new Map<string, { date: string; orders: number; revenue: number; delivered: number; cancelled: number }>();
    const bySource = new Map<string, { source: string; orders: number; revenue: number }>();
    const byStatus = new Map<string, number>();

    for (const o of orderList) {
      const d = o.created_at.slice(0, 10);
      const curDay = salesByDay.get(d) || { date: d, orders: 0, revenue: 0, delivered: 0, cancelled: 0 };
      curDay.orders += 1;
      if (!['cancelled', 'returned', 'refunded'].includes(o.order_status)) curDay.revenue += Number(o.total_amount || 0);
      if (o.order_status === 'delivered') curDay.delivered += 1;
      if (o.order_status === 'cancelled' || o.order_status === 'returned') curDay.cancelled += 1;
      salesByDay.set(d, curDay);

      const src = String(o.order_source || 'manual');
      const curSrc = bySource.get(src) || { source: src, orders: 0, revenue: 0 };
      curSrc.orders += 1;
      if (!['cancelled', 'returned', 'refunded'].includes(o.order_status)) curSrc.revenue += Number(o.total_amount || 0);
      bySource.set(src, curSrc);

      byStatus.set(o.order_status, (byStatus.get(o.order_status) || 0) + 1);
    }

    const productSales = new Map<string, { product_name: string; sku: string; units: number; revenue: number; cost: number; profit: number }>();
    for (const it of orderItems || []) {
      if (!activeIds.has(it.order_id)) continue;
      const key = it.product_id || it.product_name;
      const cur = productSales.get(key) || { product_name: it.product_name, sku: it.sku || '', units: 0, revenue: 0, cost: 0, profit: 0 };
      cur.units += Number(it.quantity || 1);
      cur.revenue += Number(it.total_price || 0);
      cur.cost += Number(it.unit_cost || 0) * Number(it.quantity || 1);
      cur.profit = cur.revenue - cur.cost;
      productSales.set(key, cur);
    }

    const expensesList = (entries || []).filter((e) => e.entry_type === 'expense');
    const incomeList = (entries || []).filter((e) => e.entry_type === 'income');
    const totalExpenses = expensesList.reduce((s, e) => s + Number(e.amount || 0), 0);
    const manualIncome = incomeList.reduce((s, e) => s + Number(e.amount || 0), 0);

    const capiSuccess = (capiEvents || []).filter((e) => e.status === 'sent').length;
    const capiPurchaseCount = (capiEvents || []).filter((e) => e.event_name === 'Purchase').length;

    return res.json({
      period: { start: startDay, end: endDay },
      salesReport: {
        totalSales,
        totalDiscount,
        totalDelivery,
        totalCogs,
        netSalesProfit: totalSales - totalCogs - totalDelivery,
        dailySeries: Array.from(salesByDay.values()).sort((a, b) => a.date.localeCompare(b.date)),
        bySource: Array.from(bySource.values()),
      },
      orderReport: {
        totalOrders: orderList.length,
        statusBreakdown: Array.from(byStatus.entries()).map(([status, count]) => ({ status, count })),
        orders: orderList.slice(0, 150),
      },
      productReport: {
        totalProducts: (products || []).length,
        topProducts: Array.from(productSales.values()).sort((a, b) => b.revenue - a.revenue),
      },
      customerReport: {
        totalCustomers: (customers || []).length,
        repeatCustomers: (customers || []).filter((c) => Number(c.total_orders || 0) > 1).length,
        blacklistedCustomers: (customers || []).filter((c) => Boolean(c.is_blacklisted)).length,
        topCustomers: (customers || []).slice(0, 50),
      },
      courierReport: courierPerf,
      inventoryReport: {
        lowStockCount: (products || []).filter((p) => Number(p.stock_quantity) <= Number(p.low_stock_threshold || 5)).length,
        stockValuation: (products || []).reduce((s, p) => s + Number(p.stock_quantity || 0) * Number(p.purchase_cost || 0), 0),
        products: products || [],
        movements: movements || [],
      },
      accountingReport: {
        orderRevenue: totalSales,
        manualIncome,
        totalExpenses,
        netProfit: totalSales + manualIncome - totalExpenses - totalCogs,
        entries: entries || [],
      },
      marketingReport: {
        totalCapiEvents: (capiEvents || []).length,
        deliveredEvents: capiSuccess,
        purchaseEvents: capiPurchaseCount,
        events: capiEvents || [],
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build comprehensive report.' });
  }
});

export default router;
