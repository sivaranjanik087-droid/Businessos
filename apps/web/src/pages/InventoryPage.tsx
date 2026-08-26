import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { apiGet, apiPost, apiDelete } from '../lib/api-client';
import { Modal, FormField, inputClass, SubmitButton } from '../components/Modal';
import { ApiClientError } from '../lib/api-client';

interface Product {
  id: string;
  sku: string;
  name: string;
  unitPrice: string;
  costPrice: string;
  category: string | null;
  isActive: boolean;
  _count?: { stockLevels: number };
}

interface StockLevel {
  id: string;
  quantity: number;
  reorderPoint: number | null;
  product: { id: string; name: string; sku: string; reorderPoint: number };
  warehouse: { id: string; name: string };
}

interface Warehouse {
  id: string;
  name: string;
  location: string | null;
}

type InventoryTab = 'products' | 'stock' | 'warehouses';

export function InventoryPage() {
  const [tab, setTab] = useState<InventoryTab>('products');

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-white">Inventory</h1>
      <div className="flex gap-1 border-b border-slate-800">
        {(['products', 'stock', 'warehouses'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2.5 text-sm font-medium capitalize transition-colors ${
              tab === t
                ? 'border-b-2 border-emerald-400 text-emerald-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === 'products' && <ProductsTab />}
      {tab === 'stock' && <StockTab />}
      {tab === 'warehouses' && <WarehousesTab />}
    </div>
  );
}

function ProductsTab() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['inventory', 'products'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Product[]; total: number }>('/inventory/products', signal),
  });

  const createMut = useMutation({
    mutationFn: (input: { sku: string; name: string; unitPrice: number; costPrice: number; category?: string; reorderPoint?: number }) =>
      apiPost('/inventory/products', input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory', 'products'] });
      setCreateOpen(false);
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Failed'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiDelete(`/inventory/products/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory', 'products'] }),
  });

  return (
    <div className="space-y-3">
      <button
        onClick={() => setCreateOpen(true)}
        className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
      >
        + Add product
      </button>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">SKU</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Name</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Category</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase text-right">Unit Price</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase text-right">Cost</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {(data?.rows ?? []).map((p) => (
                <tr key={p.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-mono text-xs text-slate-400">{p.sku}</td>
                  <td className="px-4 py-3 font-medium text-slate-100">{p.name}</td>
                  <td className="px-4 py-3 text-slate-300">{p.category ?? '—'}</td>
                  <td className="px-4 py-3 text-right text-slate-200">₹{Number(p.unitPrice).toLocaleString()}</td>
                  <td className="px-4 py-3 text-right text-slate-200">₹{Number(p.costPrice).toLocaleString()}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => { if (confirm(`Delete "${p.name}"?`)) deleteMut.mutate(p.id); }}
                      className="text-xs text-slate-500 hover:text-rose-400"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(data?.rows ?? []).length === 0 && (
            <div className="p-12 text-center text-sm text-slate-500">No products yet.</div>
          )}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New product">
        <CreateProductForm
          loading={createMut.isPending}
          error={error}
          onSubmit={(input) => { setError(''); createMut.mutate(input); }}
        />
      </Modal>
    </div>
  );
}

function CreateProductForm({
  loading, error, onSubmit,
}: {
  loading: boolean; error: string;
  onSubmit: (input: { sku: string; name: string; unitPrice: number; costPrice: number; category?: string; reorderPoint?: number }) => void;
}) {
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [category, setCategory] = useState('');
  const [reorderPoint, setReorderPoint] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      sku, name,
      unitPrice: Number(unitPrice), costPrice: Number(costPrice),
      ...(category && { category }),
      ...(reorderPoint && { reorderPoint: Number(reorderPoint) }),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{error}</div>}
      <div className="grid grid-cols-2 gap-3">
        <FormField label="SKU">
          <input required value={sku} onChange={(e) => setSku(e.target.value)} className={inputClass} placeholder="WIDGET-001" />
        </FormField>
        <FormField label="Name">
          <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Widget" />
        </FormField>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Unit price (₹)">
          <input required type="number" min="0" step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className={inputClass} />
        </FormField>
        <FormField label="Cost price (₹)">
          <input required type="number" min="0" step="0.01" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} className={inputClass} />
        </FormField>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Category">
          <input value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass} placeholder="Electronics" />
        </FormField>
        <FormField label="Reorder point">
          <input type="number" min="0" value={reorderPoint} onChange={(e) => setReorderPoint(e.target.value)} className={inputClass} placeholder="10" />
        </FormField>
      </div>
      <div className="flex justify-end pt-2">
        <SubmitButton loading={loading}>Create</SubmitButton>
      </div>
    </form>
  );
}

function StockTab() {
  const { data, isLoading } = useQuery({
    queryKey: ['inventory', 'stock'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: StockLevel[]; total: number }>('/inventory/stock-levels', signal),
  });

  return (
    <div className="space-y-3">
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Product</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">SKU</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Warehouse</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase text-right">Qty</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase text-right">Reorder</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {(data?.rows ?? []).map((s) => {
                const threshold = s.reorderPoint ?? s.product.reorderPoint;
                const isLow = s.quantity <= threshold && threshold > 0;
                return (
                  <tr key={s.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3 font-medium text-slate-100">{s.product.name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400">{s.product.sku}</td>
                    <td className="px-4 py-3 text-slate-300">{s.warehouse.name}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-200">{s.quantity}</td>
                    <td className="px-4 py-3 text-right text-slate-400">{threshold}</td>
                    <td className="px-4 py-3">
                      {isLow ? (
                        <span className="inline-block rounded-full bg-rose-500/15 px-2 py-0.5 text-xs font-medium text-rose-300">
                          Low stock
                        </span>
                      ) : (
                        <span className="inline-block rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300">
                          OK
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {(data?.rows ?? []).length === 0 && (
            <div className="p-12 text-center text-sm text-slate-500">No stock levels recorded.</div>
          )}
        </div>
      )}
    </div>
  );
}

function WarehousesTab() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['inventory', 'warehouses'],
    queryFn: ({ signal }) =>
      apiGet<{ rows: Warehouse[]; total: number }>('/inventory/warehouses', signal),
  });

  const createMut = useMutation({
    mutationFn: (input: { name: string; location?: string }) =>
      apiPost('/inventory/warehouses', input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory', 'warehouses'] });
      setCreateOpen(false);
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Failed'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiDelete(`/inventory/warehouses/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory', 'warehouses'] }),
  });

  return (
    <div className="space-y-3">
      <button
        onClick={() => setCreateOpen(true)}
        className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
      >
        + Add warehouse
      </button>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Name</th>
                <th className="px-4 py-3 text-xs font-medium text-slate-400 uppercase">Location</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {(data?.rows ?? []).map((w) => (
                <tr key={w.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-medium text-slate-100">{w.name}</td>
                  <td className="px-4 py-3 text-slate-300">{w.location ?? '—'}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => { if (confirm(`Delete "${w.name}"?`)) deleteMut.mutate(w.id); }}
                      className="text-xs text-slate-500 hover:text-rose-400"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(data?.rows ?? []).length === 0 && (
            <div className="p-12 text-center text-sm text-slate-500">No warehouses yet.</div>
          )}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New warehouse">
        <CreateWarehouseForm
          loading={createMut.isPending}
          error={error}
          onSubmit={(input) => { setError(''); createMut.mutate(input); }}
        />
      </Modal>
    </div>
  );
}

function CreateWarehouseForm({
  loading, error, onSubmit,
}: {
  loading: boolean; error: string;
  onSubmit: (input: { name: string; location?: string }) => void;
}) {
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit({ name, ...(location && { location }) }); }} className="space-y-3">
      {error && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{error}</div>}
      <FormField label="Name">
        <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Main Warehouse" />
      </FormField>
      <FormField label="Location">
        <input value={location} onChange={(e) => setLocation(e.target.value)} className={inputClass} placeholder="Mumbai, India" />
      </FormField>
      <div className="flex justify-end pt-2">
        <SubmitButton loading={loading}>Create</SubmitButton>
      </div>
    </form>
  );
}
