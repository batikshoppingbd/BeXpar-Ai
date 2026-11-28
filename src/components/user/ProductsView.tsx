import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Copy,
  Download,
  Edit2,
  FileSpreadsheet,
  FolderTree,
  Layers,
  Loader2,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, fileToBase64, formatMoney } from '../../lib/api';
import { downloadCsvFile } from '../../lib/csv';
import type { Business, InventoryMovement, Product, ProductCategory, Supplier } from '../../types';
import type { Lang } from '../../i18n/translations';

interface ProductsViewProps {
  business: Business;
  lang: Lang;
}

export const ProductsView: React.FC<ProductsViewProps> = ({ business, lang }) => {
  const [activeTab, setActiveTab] = useState<'catalog' | 'inventory' | 'categories'>('catalog');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [invProducts, setInvProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'low_stock' | 'out_of_stock'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Product Form fields
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryName, setCategoryName] = useState('General');
  const [description, setDescription] = useState('');
  const [regularPrice, setRegularPrice] = useState('0');
  const [discountPrice, setDiscountPrice] = useState('');
  const [purchaseCost, setPurchaseCost] = useState('0');
  const [stockQuantity, setStockQuantity] = useState('10');
  const [colorsText, setColorsText] = useState('');
  const [sizesText, setSizesText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [status, setStatus] = useState<'active' | 'draft' | 'out_of_stock'>('active');

  // Variant creation inside Edit Modal
  const [vColor, setVColor] = useState('');
  const [vSize, setVSize] = useState('');
  const [vSku, setVSku] = useState('');
  const [vPrice, setVPrice] = useState('');
  const [vStock, setVStock] = useState('5');
  const [addingVariant, setAddingVariant] = useState(false);

  // CSV Bulk Import Modal
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);

  // Categories form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // Inventory tab state
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCompany, setSupCompany] = useState('');
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [pSupplierId, setPSupplierId] = useState('');
  const [pProductId, setPProductId] = useState('');
  const [pQty, setPQty] = useState('10');
  const [pUnitCost, setPUnitCost] = useState('0');
  const [pPaid, setPPaid] = useState('0');
  const [pInvoice, setPInvoice] = useState('');
  const [pNotes, setPNotes] = useState('');
  const [pRecordExpense, setPRecordExpense] = useState(true);

  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjType, setAdjType] = useState<'damage' | 'return' | 'adjustment'>('damage');
  const [adjQty, setAdjQty] = useState('1');
  const [adjNote, setAdjNote] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [prodRes, catRes, invRes] = await Promise.all([
        apiFetch<{ products: Product[] }>(`/api/businesses/${business.id}/products`, { businessId: business.id }),
        apiFetch<{ categories: ProductCategory[] }>(`/api/businesses/${business.id}/product-categories`, {
          businessId: business.id,
        }).catch(() => ({ categories: [] })),
        apiFetch<{ products: Product[]; movements: InventoryMovement[]; suppliers: Supplier[] }>(
          `/api/businesses/${business.id}/inventory/overview`,
          { businessId: business.id }
        ).catch(() => ({ products: [], movements: [], suppliers: [] })),
      ]);
      setProducts(prodRes.products || []);
      setCategories(catRes.categories || []);
      setInvProducts(invRes.products || []);
      setMovements(invRes.movements || []);
      setSuppliers(invRes.suppliers || []);
      setEditing((prev) => (prev ? prodRes.products.find((p) => p.id === prev.id) || prev : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch products.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [business.id]);

  const openModal = (prod?: Product) => {
    if (prod) {
      setEditing(prod);
      setName(prod.name);
      setSku(prod.sku);
      setCategoryName(prod.category_name);
      setDescription(prod.description);
      setRegularPrice(String(prod.regular_price));
      setDiscountPrice(prod.discount_price !== null ? String(prod.discount_price) : '');
      setPurchaseCost(String(prod.purchase_cost));
      setStockQuantity(String(prod.stock_quantity));
      setColorsText((prod.colors || []).join(', '));
      setSizesText((prod.sizes || []).join(', '));
      setImages(prod.images?.map((i) => i.image_url) || (prod.primary_image_url ? [prod.primary_image_url] : []));
      setStatus(prod.status);
    } else {
      setEditing(null);
      setName('');
      setSku('');
      setCategoryName(categories[0]?.name || 'General');
      setDescription('');
      setRegularPrice('');
      setDiscountPrice('');
      setPurchaseCost('');
      setStockQuantity('10');
      setColorsText('');
      setSizesText('');
      setImages([]);
      setStatus('active');
    }
    setVColor('');
    setVSize('');
    setVSku('');
    setVPrice('');
    setVStock('5');
    setModalOpen(true);
  };

  const handleUploadImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      const b64 = await fileToBase64(file);
      try {
        const uploaded = await apiFetch<{ url: string }>(`/api/businesses/${business.id}/upload`, {
          method: 'POST',
          businessId: business.id,
          body: JSON.stringify({
            bucket: 'product-images',
            fileName: file.name,
            base64Data: b64,
            contentType: file.type,
          }),
        });
        setImages((prev) => [...prev, uploaded.url]);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Image upload failed');
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        name,
        sku,
        category_name: categoryName,
        description,
        regular_price: Number(regularPrice || 0),
        discount_price: discountPrice ? Number(discountPrice) : null,
        purchase_cost: Number(purchaseCost || 0),
        stock_quantity: Number(stockQuantity || 0),
        colors: colorsText.split(',').map((s) => s.trim()).filter(Boolean),
        sizes: sizesText.split(',').map((s) => s.trim()).filter(Boolean),
        images,
        primary_image_url: images[0] || '',
        status,
      };

      if (editing) {
        await apiFetch(`/api/businesses/${business.id}/products/${editing.id}`, {
          method: 'PATCH',
          businessId: business.id,
          body: JSON.stringify(payload),
        });
        setNotice(lang === 'bn' ? 'পণ্য আপডেট হয়েছে।' : 'Product updated.');
      } else {
        await apiFetch(`/api/businesses/${business.id}/products`, {
          method: 'POST',
          businessId: business.id,
          body: JSON.stringify(payload),
        });
        setNotice(lang === 'bn' ? 'নতুন পণ্য যোগ হয়েছে।' : 'Product added.');
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddVariant = async () => {
    if (!editing) return;
    if (!vColor.trim() && !vSize.trim()) return;
    setAddingVariant(true);
    setError('');
    try {
      await apiFetch(`/api/businesses/${business.id}/products/${editing.id}/variants`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({
          color: vColor.trim(),
          size: vSize.trim(),
          sku: vSku.trim() || `${editing.sku}-${vColor || vSize}`.toUpperCase(),
          price_override: vPrice ? Number(vPrice) : null,
          stock_quantity: Number(vStock || 0),
        }),
      });
      setVColor('');
      setVSize('');
      setVSku('');
      setVPrice('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add variant.');
    } finally {
      setAddingVariant(false);
    }
  };

  const handleDeleteVariant = async (productId: string, variantId: string) => {
    try {
      await apiFetch(`/api/businesses/${business.id}/products/${productId}/variants/${variantId}`, {
        method: 'DELETE',
        businessId: business.id,
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete variant.');
    }
  };

  const handleDuplicate = async (prod: Product) => {
    await apiFetch(`/api/businesses/${business.id}/products`, {
      method: 'POST',
      businessId: business.id,
      body: JSON.stringify({
        ...prod,
        name: `${prod.name} (Copy)`,
        sku: `${prod.sku}-COPY`,
        images: prod.images?.map((i) => i.image_url) || [],
      }),
    });
    await loadAll();
  };

  const handleDelete = async (id: string) => {
    setConfirmDeleteId(null);
    await apiFetch(`/api/businesses/${business.id}/products/${id}`, {
      method: 'DELETE',
      businessId: business.id,
    });
    await loadAll();
  };

  const handleExportProductsCsv = () => {
    downloadCsvFile(
      `bexpar-products-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Name', 'SKU', 'Category', 'Regular Price', 'Discount Price', 'Purchase Cost', 'Stock', 'Status', 'Description'],
      filtered.map((p) => [
        p.name,
        p.sku,
        p.category_name,
        p.regular_price,
        p.discount_price ?? '',
        p.purchase_cost,
        p.stock_quantity,
        p.status,
        p.description || '',
      ])
    );
  };

  const handleImportCsvSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportingCsv(true);
    setError('');
    setNotice('');
    try {
      const lines = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) throw new Error('Paste CSV lines first.');
      const parsedRows = lines
        .filter((l, idx) => !(idx === 0 && l.toLowerCase().startsWith('name,')))
        .map((line) => {
          const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
          return {
            name: cols[0] || '',
            sku: cols[1] || '',
            regular_price: Number(cols[2] || 0),
            discount_price: cols[3] ? Number(cols[3]) : undefined,
            purchase_cost: Number(cols[4] || 0),
            stock_quantity: Number(cols[5] || 10),
            category_name: cols[6] || 'General',
            description: cols[7] || '',
          };
        })
        .filter((r) => r.name);

      const res = await apiFetch<{ importedCount: number }>(`/api/businesses/${business.id}/products/import-csv`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({ rows: parsedRows }),
      });
      setNotice(`Imported ${res.importedCount} product(s) from CSV!`);
      setCsvModalOpen(false);
      setCsvText('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV bulk import failed.');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${business.id}/product-categories`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({ name: catName.trim(), description: catDesc.trim() }),
      });
      setCatName('');
      setCatDesc('');
      setNotice('Category saved.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Category save failed.');
    }
  };

  const handleDeleteCategory = async (id: string) => {
    await apiFetch(`/api/businesses/${business.id}/product-categories/${id}`, {
      method: 'DELETE',
      businessId: business.id,
    });
    await loadAll();
  };

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${business.id}/suppliers`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({ name: supName.trim(), phone: supPhone.trim(), company: supCompany.trim() }),
      });
      setSupName('');
      setSupPhone('');
      setSupCompany('');
      setNotice('Supplier added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add supplier.');
    }
  };

  const handleDeleteSupplier = async (id: string) => {
    await apiFetch(`/api/businesses/${business.id}/suppliers/${id}`, {
      method: 'DELETE',
      businessId: business.id,
    });
    await loadAll();
  };

  const handleRecordPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch(`/api/businesses/${business.id}/inventory/purchases`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({
          supplier_id: pSupplierId || null,
          product_id: pProductId,
          quantity: Number(pQty),
          unit_cost: Number(pUnitCost),
          paid_amount: Number(pPaid || 0),
          invoice_ref: pInvoice,
          notes: pNotes,
          record_expense: pRecordExpense,
        }),
      });
      setPurchaseModalOpen(false);
      setPInvoice('');
      setPNotes('');
      setNotice('Stock purchase recorded and inventory updated!');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purchase recording failed.');
    }
  };

  const handleStockAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${business.id}/inventory/adjust`, {
        method: 'POST',
        businessId: business.id,
        body: JSON.stringify({
          product_id: adjustTarget.id,
          movement_type: adjType,
          quantity_change: Number(adjQty),
          note: adjNote,
        }),
      });
      setAdjustTarget(null);
      setAdjNote('');
      setNotice('Stock adjustment recorded.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Adjustment failed.');
    }
  };

  const filtered = products.filter((p) => {
    if (statusFilter === 'active' && p.status !== 'active') return false;
    if (statusFilter === 'out_of_stock' && p.stock_quantity > 0) return false;
    if (statusFilter === 'low_stock' && (p.stock_quantity <= 0 || p.stock_quantity > p.low_stock_threshold)) return false;
    if (search && !p.name.toLowerCase().includes(search.toLowerCase()) && !p.sku.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    return true;
  });

  const lowStockCount = products.filter((p) => p.stock_quantity > 0 && p.stock_quantity <= (p.low_stock_threshold || 5)).length;
  const outOfStockCount = products.filter((p) => p.stock_quantity <= 0).length;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {lang === 'bn' ? 'পণ্য, স্টক ও ইনভেন্টরি ম্যানেজমেন্ট' : 'Products, Stock & Inventory'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Catalog, variants, bulk CSV import/export, supplier purchases &amp; stock movement ledger.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-[#F3F0FF] dark:bg-slate-950 rounded-xl border border-[#E6E0FF] dark:border-slate-800">
            {(
              [
                ['catalog', lang === 'bn' ? 'পণ্য তালিকা' : 'Catalog'],
                ['inventory', lang === 'bn' ? 'স্টক ও ক্রয়' : 'Inventory & Purchases'],
                ['categories', lang === 'bn' ? 'ক্যাটাগরি' : 'Categories'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActiveTab(k)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === k ? 'bg-[#5B35F5] text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-[#5B35F5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'catalog' && (
            <>
              <button
                type="button"
                onClick={handleExportProductsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 text-xs font-semibold hover:bg-[#F3F0FF] dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setCsvModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 text-xs font-semibold hover:bg-[#F3F0FF] dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#5B35F5]" />
                <span>Import CSV</span>
              </button>
              <button
                type="button"
                onClick={() => openModal()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#5B35F5] text-white text-xs font-semibold hover:bg-[#4924DE] shadow-sm shadow-[#5B35F5]/20 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{lang === 'bn' ? 'নতুন পণ্য' : 'Add Product'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 p-3.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {(lowStockCount > 0 || outOfStockCount > 0) && activeTab === 'catalog' && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {lang === 'bn'
              ? `স্টক সতর্কতা: ${lowStockCount}টি পণ্য লো-স্টক এবং ${outOfStockCount}টি পণ্য স্টক শেষ হয়েছে।`
              : `Stock Alert: ${lowStockCount} low-stock product(s) and ${outOfStockCount} out-of-stock item(s).`}
          </span>
        </div>
      )}

      {activeTab === 'catalog' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by product name or SKU..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-white dark:bg-slate-900 rounded-xl border border-[#E6E0FF] dark:border-slate-800">
              {(
                [
                  ['all', 'All'],
                  ['active', 'Active'],
                  ['low_stock', 'Low Stock'],
                  ['out_of_stock', 'Out of Stock'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStatusFilter(k)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    statusFilter === k ? 'bg-[#5B35F5] text-white shadow-sm' : 'text-slate-500 hover:text-[#5B35F5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl bx-card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F9F7FF] dark:bg-slate-950/60 border-b border-[#E6E0FF] dark:border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">Product</th>
                  <th className="py-3.5 px-4 font-semibold">SKU</th>
                  <th className="py-3.5 px-4 font-semibold">Category</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Price</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Stock</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-slate-400">
                      Loading products...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm text-slate-400">
                      No products found. Click "Add Product" to create your first item.
                    </td>
                  </tr>
                ) : (
                  filtered.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {p.primary_image_url ? (
                            <img
                              src={p.primary_image_url}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4 text-slate-400" />
                            </div>
                          )}
                          <div>
                            <div className="font-medium text-slate-900 dark:text-white">{p.name}</div>
                            <div className="text-xs text-slate-400">
                              {[
                                p.colors?.length ? `Colors: ${p.colors.join('/')}` : '',
                                p.sizes?.length ? `Sizes: ${p.sizes.join('/')}` : '',
                                p.variants?.length ? `${p.variants.length} variants` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">{p.sku}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">{p.category_name}</td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {p.discount_price !== null ? (
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-white">{formatMoney(p.discount_price)}</span>
                            <span className="ml-1.5 text-xs line-through text-slate-400">{formatMoney(p.regular_price)}</span>
                          </div>
                        ) : (
                          <span className="font-semibold text-slate-900 dark:text-white">{formatMoney(p.regular_price)}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-mono">
                        <span className={p.stock_quantity <= p.low_stock_threshold ? 'text-amber-600 font-semibold' : ''}>
                          {p.stock_quantity}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs capitalize">
                        <span
                          className={
                            p.stock_quantity <= 0
                              ? 'text-rose-600 font-medium'
                              : p.status === 'active'
                              ? 'text-emerald-600 font-medium'
                              : 'text-slate-500'
                          }
                        >
                          {p.stock_quantity <= 0 ? 'Out of stock' : p.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button type="button" onClick={() => openModal(p)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500" title="Edit">
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button type="button" onClick={() => void handleDuplicate(p)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500" title="Duplicate">
                            <Copy className="w-4 h-4" />
                          </button>
                          {confirmDeleteId === p.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(p.id)}
                                className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-medium hover:bg-rose-700"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button type="button" onClick={() => setConfirmDeleteId(p.id)} className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 text-rose-600" title="Delete">
                              <Trash2 className="w-4 h-4" />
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
        </>
      ) : activeTab === 'inventory' ? (
        <div className="space-y-6">
          {/* Purchase & Stock Tally */}
          <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-display font-bold flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#5B35F5]" />
                <span>Product Stock Overview (Purchased · Sold · Returned · Damaged)</span>
              </h2>
              <button
                type="button"
                onClick={() => {
                  setPProductId(products[0]?.id || '');
                  setPSupplierId(suppliers[0]?.id || '');
                  setPUnitCost(String(products[0]?.purchase_cost || 0));
                  setPurchaseModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#5B35F5] text-white text-xs font-semibold hover:bg-[#4924DE]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Stock Purchase</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F9F7FF] dark:bg-slate-950/60 border-b border-[#E6E0FF] dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3">Product</th>
                    <th className="py-2.5 px-3 text-right">Current Stock</th>
                    <th className="py-2.5 px-3 text-right">Purchased</th>
                    <th className="py-2.5 px-3 text-right">Sold</th>
                    <th className="py-2.5 px-3 text-right">Returned</th>
                    <th className="py-2.5 px-3 text-right">Damaged</th>
                    <th className="py-2.5 px-3 text-right">Adjust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E0FF]/50 dark:divide-slate-800">
                  {(invProducts.length > 0 ? invProducts : products).map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{p.name}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums">{p.stock_quantity}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600">{p.purchased || 0}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#5B35F5]">{p.sold || 0}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-600">{p.returned || 0}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-600">{p.damaged || 0}</td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustTarget(p);
                            setAdjType('damage');
                            setAdjQty('1');
                          }}
                          className="px-2.5 py-1 rounded-lg border border-[#E6E0FF] dark:border-slate-700 font-semibold hover:bg-[#F3F0FF] dark:hover:bg-slate-800"
                        >
                          Adjust
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Suppliers & Movements */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-4">
              <h2 className="text-sm font-display font-bold flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#5B35F5]" />
                <span>Suppliers ({suppliers.length})</span>
              </h2>
              <form onSubmit={handleAddSupplier} className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <input type="text" required placeholder="Supplier Name *" value={supName} onChange={(e) => setSupName(e.target.value)} className="px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F8F9FC] dark:bg-slate-950" />
                <input type="text" placeholder="Phone" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} className="px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F8F9FC] dark:bg-slate-950" />
                <div className="flex gap-1.5">
                  <input type="text" placeholder="Company" value={supCompany} onChange={(e) => setSupCompany(e.target.value)} className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F8F9FC] dark:bg-slate-950" />
                  <button type="submit" className="px-3 py-2 rounded-xl bg-[#5B35F5] text-white font-semibold shrink-0">
                    Add
                  </button>
                </div>
              </form>
              <div className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800 text-xs max-h-60 overflow-y-auto">
                {suppliers.length === 0 ? (
                  <p className="text-slate-400 py-3">No suppliers saved yet.</p>
                ) : (
                  suppliers.map((s) => (
                    <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{s.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {[s.company, s.phone].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <button type="button" onClick={() => void handleDeleteSupplier(s.id)} className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3">
              <h2 className="text-sm font-display font-bold">Recent Stock Movements</h2>
              <div className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800 text-xs max-h-72 overflow-y-auto">
                {movements.length === 0 ? (
                  <p className="text-slate-400 py-3">No stock movements recorded yet.</p>
                ) : (
                  movements.map((m) => (
                    <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {m.product?.name || 'Product'} · <span className="uppercase text-[10px] text-[#5B35F5]">{m.movement_type}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {m.note || 'Stock update'} · {new Date(m.created_at).toLocaleDateString()}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className={m.quantity_change >= 0 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold'}>
                          {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                        </div>
                        <div className="text-[10px] text-slate-400">After: {m.stock_after}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Categories Tab */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleAddCategory} className="bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3 h-fit text-xs">
            <h2 className="text-sm font-display font-bold flex items-center gap-2">
              <FolderTree className="w-4 h-4 text-[#5B35F5]" />
              <span>Create Product Category</span>
            </h2>
            <input type="text" required placeholder="Category Name *" value={catName} onChange={(e) => setCatName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F8F9FC] dark:bg-slate-950" />
            <textarea rows={2} placeholder="Description (optional)" value={catDesc} onChange={(e) => setCatDesc(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F8F9FC] dark:bg-slate-950" />
            <button type="submit" className="w-full py-2 rounded-xl bg-[#5B35F5] text-white font-semibold hover:bg-[#4924DE]">
              Add Category
            </button>
          </form>
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 bx-card space-y-3">
            <h2 className="text-sm font-display font-bold">Saved Categories ({categories.length})</h2>
            {categories.length === 0 ? (
              <p className="text-xs text-slate-400">No custom categories yet. Products default to "General".</p>
            ) : (
              <div className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800 text-xs">
                {categories.map((cat) => (
                  <div key={cat.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{cat.name}</div>
                      {cat.description && <div className="text-slate-400">{cat.description}</div>}
                    </div>
                    <button type="button" onClick={() => void handleDeleteCategory(cat.id)} className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal (with Variants Manager) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {editing ? 'Edit Product & Variants' : 'Add New Product'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Product Name *</label>
                  <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">SKU</label>
                  <input type="text" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Auto-generated if blank" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono" />
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Regular Price *</label>
                  <input type="number" required min="0" step="0.01" value={regularPrice} onChange={(e) => setRegularPrice(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Discount Price</label>
                  <input type="number" min="0" step="0.01" value={discountPrice} onChange={(e) => setDiscountPrice(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Purchase Cost</label>
                  <input type="number" min="0" step="0.01" value={purchaseCost} onChange={(e) => setPurchaseCost(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Stock Qty *</label>
                  <input type="number" required min="0" value={stockQuantity} onChange={(e) => setStockQuantity(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Category</label>
                  <input
                    type="text"
                    list="bexpar-cat-options"
                    value={categoryName}
                    onChange={(e) => setCategoryName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <datalist id="bexpar-cat-options">
                    <option value="General" />
                    {categories.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Colors (comma separated)</label>
                  <input type="text" value={colorsText} onChange={(e) => setColorsText(e.target.value)} placeholder="Black, Navy, White" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Sizes (comma separated)</label>
                  <input type="text" value={sizesText} onChange={(e) => setSizesText(e.target.value)} placeholder="M, L, XL" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Description</label>
                <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Product Images (Supabase Storage)</label>
                <div className="flex flex-wrap items-center gap-2">
                  {images.map((img, i) => (
                    <div key={i} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                      <img src={img} alt="Product" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                        className="absolute top-0.5 right-0.5 bg-black/60 text-white rounded-full p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  <label className="w-16 h-16 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center cursor-pointer text-xs text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Upload className="w-4 h-4" />
                    <input type="file" multiple accept="image/*" onChange={handleUploadImages} className="hidden" />
                  </label>
                </div>
              </div>

              {editing && (
                <div className="rounded-xl border border-[#E6E0FF] dark:border-slate-800 bg-[#F9F7FF] dark:bg-slate-950 p-3.5 space-y-2.5 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    SKU Variants ({editing.variants?.length || 0})
                  </div>
                  {editing.variants && editing.variants.length > 0 && (
                    <div className="divide-y divide-[#E6E0FF]/60 dark:divide-slate-800">
                      {editing.variants.map((v) => (
                        <div key={v.id} className="py-1.5 flex items-center justify-between gap-2">
                          <span>
                            {[v.color, v.size].filter(Boolean).join(' / ')} · <span className="font-mono text-slate-500">{v.sku}</span>
                          </span>
                          <div className="flex items-center gap-3">
                            <span>Stock: {v.stock_quantity}</span>
                            {v.price_override != null && <span>{formatMoney(v.price_override)}</span>}
                            <button type="button" onClick={() => void handleDeleteVariant(editing.id, v.id)} className="text-rose-600">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-1">
                    <input type="text" placeholder="Color" value={vColor} onChange={(e) => setVColor(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" />
                    <input type="text" placeholder="Size" value={vSize} onChange={(e) => setVSize(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" />
                    <input type="text" placeholder="SKU" value={vSku} onChange={(e) => setVSku(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono" />
                    <input type="number" placeholder="Price" value={vPrice} onChange={(e) => setVPrice(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" />
                    <input type="number" placeholder="Stock" value={vStock} onChange={(e) => setVStock(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" />
                    <button type="button" disabled={addingVariant} onClick={() => void handleAddVariant()} className="px-2.5 py-1.5 rounded-lg bg-[#5B35F5] text-white font-semibold">
                      {addingVariant ? '...' : '+ Variant'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 text-sm">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#5B35F5] text-white text-sm font-semibold flex items-center gap-2 hover:bg-[#4924DE]">
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Save Product</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV Bulk Import Modal */}
      {csvModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleImportCsvSubmit} className="w-full max-w-lg bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 space-y-3 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">Bulk Import Products (CSV)</h3>
              <button type="button" onClick={() => setCsvModalOpen(false)} className="p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-500">
              Format per line: <span className="font-mono">name, sku, regular_price, discount_price, purchase_cost, stock_quantity, category_name, description</span>
            </p>
            <textarea
              rows={7}
              required
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={`Cotton Panjabi, PANJ-01, 1450, 1190, 750, 25, Fashion, Premium Eid Panjabi`}
              className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F8F9FC] dark:bg-slate-950 font-mono"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCsvModalOpen(false)} className="px-4 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={importingCsv} className="px-4 py-2 rounded-xl bg-[#5B35F5] text-white font-semibold">
                {importingCsv ? 'Importing...' : 'Import Products'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Stock Purchase Modal */}
      {purchaseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleRecordPurchase} className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-6 space-y-3 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold">Record Inventory Purchase</h3>
              <button type="button" onClick={() => setPurchaseModalOpen(false)} className="p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <select required value={pProductId} onChange={(e) => setPProductId(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F8F9FC] dark:bg-slate-950">
              <option value="">Select Product *</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock: {p.stock_quantity})
                </option>
              ))}
            </select>
            <select value={pSupplierId} onChange={(e) => setPSupplierId(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F8F9FC] dark:bg-slate-950">
              <option value="">Supplier (Optional)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-semibold mb-1">Qty *</label>
                <input type="number" min="1" required value={pQty} onChange={(e) => setPQty(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Unit Cost *</label>
                <input type="number" min="0" required value={pUnitCost} onChange={(e) => setPUnitCost(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Paid (৳)</label>
                <input type="number" min="0" value={pPaid} onChange={(e) => setPPaid(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
            </div>
            <input type="text" placeholder="Invoice / Chalan Ref" value={pInvoice} onChange={(e) => setPInvoice(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={pRecordExpense} onChange={(e) => setPRecordExpense(e.target.checked)} />
              <span>Automatically log purchase expense in Accounting</span>
            </label>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#5B35F5] text-white font-semibold">
              Save Purchase &amp; Add Stock
            </button>
          </form>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleStockAdjust} className="w-full max-w-sm bg-white dark:bg-slate-900 border border-[#E6E0FF] dark:border-slate-800 rounded-2xl p-5 space-y-3 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold">Adjust Stock · {adjustTarget.name}</h3>
              <button type="button" onClick={() => setAdjustTarget(null)} className="p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <select value={adjType} onChange={(e) => setAdjType(e.target.value as typeof adjType)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-[#F8F9FC] dark:bg-slate-950">
              <option value="damage">Damaged / Lost (- Stock)</option>
              <option value="return">Customer Return (+ Stock)</option>
              <option value="adjustment">Manual Count Adjustment</option>
            </select>
            <input type="number" required value={adjQty} onChange={(e) => setAdjQty(e.target.value)} placeholder="Quantity" className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input type="text" placeholder="Reason / Note" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E6E0FF] dark:border-slate-700 bg-white dark:bg-slate-950" />
            <button type="submit" className="w-full py-2 rounded-xl bg-[#5B35F5] text-white font-semibold">
              Apply Adjustment
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
