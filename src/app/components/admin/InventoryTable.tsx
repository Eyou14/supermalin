import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp, Check, ChevronLeft, ChevronRight, Download, Edit3, Eye, EyeOff, Loader2, PackageX, Pencil, Trash2, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { projectId } from '/utils/supabase/info';
import { getAccessToken } from '../../services/auth';
import { CATEGORY_OPTIONS } from './ProductImport';

const API_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e62e42f7`;
const CONDITIONS = ['Neuf scellé', 'Neuf ouvert', 'Comme neuf', 'Très bon état', 'Bon état', 'Correct', 'Pour pièces'];
const PAGE_SIZE = 50;

type Item = any;

const categoryLabel = (c: string) => CATEGORY_OPTIONS.find(([v, l]) => v === c || l.toLowerCase() === String(c || '').toLowerCase())?.[1] || c || '—';
const imageOf = (i: Item) => i.image_url || i.image || i.images?.[0] || '';
const titleOf = (i: Item) => i.title || i.name || 'Produit';
const priceOf = (i: Item) => Number(i.type === 'auction' ? i.currentBid ?? i.price : i.price) || 0;
const isVisible = (i: Item) => i.is_active !== false && Number(i.stock) > 0;

const call = async (path: string, init: RequestInit = {}) => {
  const token = await getAccessToken();
  if (!token) throw new Error('Session admin expirée, reconnectez-vous');
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erreur serveur');
  return data;
};

type BulkForm = {
  priceMode: '' | 'set' | 'percent' | 'amount';
  priceValue: string;
  keepStrikePrice: boolean;
  category: string;
  condition: string;
  stock: string;
  visibility: '' | 'show' | 'hide';
  newArrival: '' | 'on' | 'off';
  featured: '' | 'on' | 'off';
  addTag: string;
  removeTag: string;
};
const EMPTY_BULK: BulkForm = { priceMode: '', priceValue: '', keepStrikePrice: true, category: '', condition: '', stock: '', visibility: '', newArrival: '', featured: '', addTag: '', removeTag: '' };

export const InventoryTable: React.FC<{
  inventory: Item[];
  searchTerm: string;
  onEdit: (item: Item) => void;
  onRefresh: () => void | Promise<void>;
}> = ({ inventory, searchTerm, onEdit, onRefresh }) => {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState<'' | 'visible' | 'out' | 'hidden' | 'new' | 'auction'>('');
  const [sort, setSort] = useState<'recent' | 'price-asc' | 'price-desc' | 'stock' | 'name'>('recent');
  const [page, setPage] = useState(0);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulk, setBulk] = useState<BulkForm>(EMPTY_BULK);
  const [busy, setBusy] = useState(false);
  const [inline, setInline] = useState<{ id: string; field: 'price' | 'stock'; value: string } | null>(null);

  // Filtres + tri
  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    let list = inventory.filter((i) => {
      if (q && !`${titleOf(i)} ${i.sku || ''} ${i.brand || ''}`.toLowerCase().includes(q)) return false;
      if (category && categoryLabel(i.category) !== categoryLabel(category)) return false;
      if (status === 'visible' && !isVisible(i)) return false;
      if (status === 'out' && Number(i.stock) > 0) return false;
      if (status === 'hidden' && i.is_active !== false) return false;
      if (status === 'new' && !i.is_new_arrival) return false;
      if (status === 'auction' && i.type !== 'auction') return false;
      return true;
    });
    const by: Record<string, (a: Item, b: Item) => number> = {
      recent: (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
      'price-asc': (a, b) => priceOf(a) - priceOf(b),
      'price-desc': (a, b) => priceOf(b) - priceOf(a),
      stock: (a, b) => Number(a.stock || 0) - Number(b.stock || 0),
      name: (a, b) => titleOf(a).localeCompare(titleOf(b), 'fr'),
    };
    return [...list].sort(by[sort]);
  }, [inventory, searchTerm, category, status, sort]);

  useEffect(() => setPage(0), [searchTerm, category, status, sort]);
  // Retire de la sélection les produits qui n'existent plus
  useEffect(() => {
    setSelected((prev) => new Set([...prev].filter((id) => inventory.some((i) => i.id === id))));
  }, [inventory]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const allFilteredSelected = filtered.length > 0 && filtered.every((i) => selected.has(i.id));
  const pageAllSelected = pageItems.length > 0 && pageItems.every((i) => selected.has(i.id));

  const toggle = (id: string) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const togglePage = () => setSelected((prev) => {
    const n = new Set(prev);
    pageItems.forEach((i) => (pageAllSelected ? n.delete(i.id) : n.add(i.id)));
    return n;
  });

  const stats = useMemo(() => ({
    total: inventory.length,
    visible: inventory.filter(isVisible).length,
    out: inventory.filter((i) => !(Number(i.stock) > 0)).length,
    value: inventory.reduce((s, i) => s + (Number(i.stock) > 0 ? priceOf(i) * Number(i.stock) : 0), 0),
  }), [inventory]);

  // ── Actions ──────────────────────────────────────────────
  const bulkDelete = async () => {
    const n = selected.size;
    if (!window.confirm(`Supprimer définitivement ${n} produit(s) ? Les enchères liées seront aussi supprimées. Action irréversible.`)) return;
    setBusy(true);
    try {
      await call('/admin/products/bulk', { method: 'POST', body: JSON.stringify({ ids: [...selected], action: 'delete' }) });
      toast.success(`${n} produit(s) supprimé(s)`);
      setSelected(new Set());
      await onRefresh();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  const bulkUpdate = async () => {
    const changes: any = {};
    if (bulk.priceMode && bulk.priceValue !== '') {
      changes.price = { mode: bulk.priceMode, value: Number(String(bulk.priceValue).replace(',', '.')) };
      changes.originalPriceFromCurrent = bulk.keepStrikePrice;
    }
    if (bulk.category) changes.category = bulk.category;
    if (bulk.condition) changes.condition = bulk.condition;
    if (bulk.stock !== '') changes.stock = Number(bulk.stock);
    if (bulk.visibility) changes.is_active = bulk.visibility === 'show';
    if (bulk.newArrival) changes.is_new_arrival = bulk.newArrival === 'on';
    if (bulk.featured) changes.is_featured = bulk.featured === 'on';
    if (bulk.addTag.trim()) changes.addTag = bulk.addTag.trim();
    if (bulk.removeTag.trim()) changes.removeTag = bulk.removeTag.trim();
    if (Object.keys(changes).length === 0) return toast.error('Aucune modification choisie');
    setBusy(true);
    try {
      const r = await call('/admin/products/bulk', { method: 'POST', body: JSON.stringify({ ids: [...selected], action: 'update', changes }) });
      toast.success(`${r.updated} produit(s) modifié(s)`);
      setBulkOpen(false);
      setBulk(EMPTY_BULK);
      await onRefresh();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  const quickToggleVisible = async (item: Item) => {
    try {
      await call(`/products/${item.id}`, { method: 'PUT', body: JSON.stringify({ is_active: !(item.is_active !== false) }) });
      await onRefresh();
    } catch (e: any) { toast.error(e.message); }
  };

  const saveInline = async () => {
    if (!inline) return;
    const v = Number(inline.value.replace(',', '.'));
    if (!Number.isFinite(v) || v < 0) { setInline(null); return toast.error('Valeur invalide'); }
    try {
      const body = inline.field === 'price' ? { price: Math.round(v * 100) / 100 } : { stock: Math.round(v), is_active: Math.round(v) > 0 };
      await call(`/products/${inline.id}`, { method: 'PUT', body: JSON.stringify(body) });
      setInline(null);
      await onRefresh();
    } catch (e: any) { toast.error(e.message); }
  };

  const exportCsv = () => {
    const rows = (selected.size ? inventory.filter((i) => selected.has(i.id)) : filtered);
    const head = ['titre', 'prix', 'prix_neuf', 'stock', 'categorie', 'etat', 'sku', 'marque', 'visible', 'images', 'description'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [head.join(';'), ...rows.map((i) => [
      titleOf(i), priceOf(i), i.original_price ?? i.originalPrice ?? '', i.stock ?? 0, i.category, i.condition, i.sku, i.brand,
      isVisible(i) ? 'oui' : 'non', (i.images || []).join('|'), i.description,
    ].map(esc).join(';'))].join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `catalogue-supermalin-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sel = 'bg-white border border-gray-200 rounded-xl px-3 py-2 text-sm font-bold text-gray-700 outline-none';
  const input = 'w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-orange-500/30';

  return (
    <div className="space-y-4">
      {/* Indicateurs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Produits', stats.total, ''],
          ['En ligne', stats.visible, 'text-green-700'],
          ['En rupture', stats.out, stats.out ? 'text-red-600' : ''],
          ['Valeur du stock', stats.value.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }), ''],
        ].map(([label, value, cls]) => (
          <div key={label as string} className="bg-white rounded-2xl border border-gray-100 p-4">
            <p className="text-[10px] uppercase font-black text-gray-400 tracking-wider">{label}</p>
            <p className={`text-2xl font-black ${cls}`}>{value}</p>
          </div>
        ))}
      </div>

      {/* Filtres */}
      <div className="flex flex-wrap items-center gap-2">
        <select className={sel} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Toutes catégories</option>
          {CATEGORY_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select className={sel} value={status} onChange={(e) => setStatus(e.target.value as any)}>
          <option value="">Tous les statuts</option>
          <option value="visible">En ligne</option>
          <option value="out">En rupture</option>
          <option value="hidden">Masqués</option>
          <option value="new">Nouveautés</option>
          <option value="auction">Enchères</option>
        </select>
        <div className="flex items-center gap-1.5">
          <ArrowDownUp size={14} className="text-gray-400" />
          <select className={sel} value={sort} onChange={(e) => setSort(e.target.value as any)}>
            <option value="recent">Plus récents</option>
            <option value="price-asc">Prix croissant</option>
            <option value="price-desc">Prix décroissant</option>
            <option value="stock">Stock le plus bas</option>
            <option value="name">Nom A → Z</option>
          </select>
        </div>
        <span className="text-sm text-gray-400 font-bold ml-1">{filtered.length} résultat(s)</span>
        <button onClick={exportCsv} className="ml-auto inline-flex items-center gap-1.5 text-sm font-bold text-gray-600 hover:text-gray-900">
          <Download size={15} /> Exporter {selected.size ? `la sélection (${selected.size})` : 'en CSV'}
        </button>
      </div>

      {/* Barre d'actions groupées */}
      {selected.size > 0 && (
        <div className="sticky top-2 z-20 bg-gray-900 text-white rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3 shadow-xl">
          <span className="font-black">{selected.size} sélectionné(s)</span>
          {!allFilteredSelected && filtered.length > pageItems.length && (
            <button onClick={() => setSelected(new Set(filtered.map((i) => i.id)))} className="text-xs font-bold text-orange-300 hover:text-orange-200">
              Sélectionner les {filtered.length} résultats
            </button>
          )}
          <div className="flex gap-2 ml-auto">
            <button onClick={() => setBulkOpen(true)} disabled={busy} className="inline-flex items-center gap-1.5 bg-white text-gray-900 px-3 py-2 rounded-xl text-sm font-bold">
              <Pencil size={15} /> Modifier
            </button>
            <button onClick={bulkDelete} disabled={busy} className="inline-flex items-center gap-1.5 bg-red-600 hover:bg-red-700 px-3 py-2 rounded-xl text-sm font-bold">
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />} Supprimer
            </button>
            <button onClick={() => setSelected(new Set())} className="p-2 text-gray-400 hover:text-white" title="Tout désélectionner"><X size={18} /></button>
          </div>
        </div>
      )}

      {/* Tableau */}
      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 border-b border-gray-100 text-[10px] font-black text-gray-400 uppercase tracking-widest">
            <tr>
              <th className="pl-5 py-3 w-10"><input type="checkbox" checked={pageAllSelected} onChange={togglePage} className="accent-orange-600 w-4 h-4" /></th>
              <th className="px-3 py-3">Produit</th>
              <th className="px-3 py-3">Catégorie</th>
              <th className="px-3 py-3">État</th>
              <th className="px-3 py-3 text-right">Stock</th>
              <th className="px-3 py-3 text-right">Prix</th>
              <th className="px-3 py-3">Statut</th>
              <th className="px-3 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {pageItems.length === 0 ? (
              <tr><td colSpan={8} className="py-16 text-center text-gray-400 font-bold"><PackageX className="mx-auto mb-2 text-gray-200" size={36} />Aucun produit</td></tr>
            ) : pageItems.map((item) => {
              const checked = selected.has(item.id);
              const strike = Number(item.original_price ?? item.originalPrice) || 0;
              return (
                <tr key={item.id} className={`${checked ? 'bg-orange-50/60' : 'hover:bg-gray-50/60'} transition-colors`}>
                  <td className="pl-5 py-3"><input type="checkbox" checked={checked} onChange={() => toggle(item.id)} className="accent-orange-600 w-4 h-4" /></td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-3 min-w-[220px]">
                      {imageOf(item) ? <img src={imageOf(item)} alt="" className="w-11 h-11 rounded-xl object-cover bg-gray-100 shrink-0" /> : <div className="w-11 h-11 rounded-xl bg-gray-100 shrink-0" />}
                      <div className="min-w-0">
                        <button onClick={() => onEdit(item)} className="font-bold text-gray-900 hover:text-orange-600 text-left line-clamp-1">{titleOf(item)}</button>
                        <p className="text-[11px] text-gray-400">{[item.sku, item.brand, item.tags?.[0]].filter(Boolean).join(' · ') || ' '}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-gray-600 whitespace-nowrap">{categoryLabel(item.category)}</td>
                  <td className="px-3 py-3 text-gray-600 whitespace-nowrap">{item.condition || '—'}</td>
                  <td className="px-3 py-3 text-right">
                    {inline?.id === item.id && inline.field === 'stock' ? (
                      <input autoFocus value={inline.value} onChange={(e) => setInline({ ...inline, value: e.target.value })} onBlur={saveInline} onKeyDown={(e) => { if (e.key === 'Enter') saveInline(); if (e.key === 'Escape') setInline(null); }} className="w-16 border-2 border-orange-400 rounded-lg px-2 py-1 text-right font-bold" />
                    ) : (
                      <button onClick={() => setInline({ id: item.id, field: 'stock', value: String(item.stock ?? 0) })} title="Modifier le stock" className={`font-bold px-2 py-1 rounded-lg hover:bg-gray-100 ${Number(item.stock) > 0 ? 'text-gray-900' : 'text-red-600'}`}>
                        {item.stock ?? 0}
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap">
                    {inline?.id === item.id && inline.field === 'price' ? (
                      <input autoFocus value={inline.value} onChange={(e) => setInline({ ...inline, value: e.target.value })} onBlur={saveInline} onKeyDown={(e) => { if (e.key === 'Enter') saveInline(); if (e.key === 'Escape') setInline(null); }} className="w-24 border-2 border-orange-400 rounded-lg px-2 py-1 text-right font-bold" />
                    ) : (
                      <button disabled={item.type === 'auction'} onClick={() => setInline({ id: item.id, field: 'price', value: String(item.price ?? '') })} title={item.type === 'auction' ? 'Prix géré par l’enchère' : 'Modifier le prix'} className="px-2 py-1 rounded-lg hover:bg-gray-100 disabled:hover:bg-transparent">
                        <span className="font-black text-gray-900">{priceOf(item).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €</span>
                        {strike > priceOf(item) && <span className="block text-[11px] text-gray-400 line-through">{strike.toFixed(2)} €</span>}
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-1">
                      {isVisible(item)
                        ? <span className="text-[10px] font-black bg-green-100 text-green-700 px-2 py-0.5 rounded-full">En ligne</span>
                        : Number(item.stock) > 0
                          ? <span className="text-[10px] font-black bg-gray-200 text-gray-600 px-2 py-0.5 rounded-full">Masqué</span>
                          : <span className="text-[10px] font-black bg-red-100 text-red-600 px-2 py-0.5 rounded-full">Rupture</span>}
                      {item.is_new_arrival && <span className="text-[10px] font-black bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">Nouveau</span>}
                      {item.type === 'auction' && <span className="text-[10px] font-black bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">Enchère</span>}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap">
                    <button onClick={() => quickToggleVisible(item)} title={item.is_active !== false ? 'Masquer du site' : 'Remettre en ligne'} className="p-2 text-gray-400 hover:text-gray-900">
                      {item.is_active !== false ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                    <button onClick={() => onEdit(item)} title="Modifier" className="p-2 text-gray-400 hover:text-blue-600"><Edit3 size={17} /></button>
                    <button
                      onClick={async () => {
                        if (!window.confirm(`Supprimer « ${titleOf(item)} » ?`)) return;
                        try {
                          await call('/admin/products/bulk', { method: 'POST', body: JSON.stringify({ ids: [item.id], action: 'delete' }) });
                          toast.success('Produit supprimé');
                          await onRefresh();
                        } catch (e: any) { toast.error(e.message); }
                      }}
                      title="Supprimer" className="p-2 text-gray-400 hover:text-red-600"
                    ><Trash2 size={17} /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm font-bold">
          <button disabled={page === 0} onClick={() => setPage(page - 1)} className="p-2 rounded-lg bg-white border border-gray-200 disabled:opacity-40"><ChevronLeft size={16} /></button>
          <span>Page {page + 1} / {pages}</span>
          <button disabled={page >= pages - 1} onClick={() => setPage(page + 1)} className="p-2 rounded-lg bg-white border border-gray-200 disabled:opacity-40"><ChevronRight size={16} /></button>
        </div>
      )}
      <p className="text-xs text-gray-400">Astuce : cliquez sur un prix ou un stock pour le modifier directement (Entrée pour valider, Échap pour annuler).</p>

      {/* Modale de modification groupée */}
      {bulkOpen && (
        <div className="fixed inset-0 z-[200] bg-black/50 flex items-start justify-center overflow-y-auto p-4">
          <div className="bg-white rounded-3xl w-full max-w-2xl my-8 p-6 md:p-8 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-black">Modifier {selected.size} produit(s)</h2>
                <p className="text-sm text-gray-500">Seuls les champs remplis sont modifiés ; le reste ne change pas.</p>
              </div>
              <button onClick={() => setBulkOpen(false)} className="p-2 text-gray-400 hover:text-gray-900"><X size={20} /></button>
            </div>

            <div className="bg-orange-50 rounded-2xl p-4 space-y-3">
              <p className="text-xs font-black uppercase text-orange-700">Prix</p>
              <div className="grid grid-cols-[1fr_140px] gap-2">
                <select className={input} value={bulk.priceMode} onChange={(e) => setBulk({ ...bulk, priceMode: e.target.value as any })}>
                  <option value="">Ne pas changer</option>
                  <option value="percent">Augmenter / baisser de … %</option>
                  <option value="amount">Augmenter / baisser de … €</option>
                  <option value="set">Fixer le prix à … €</option>
                </select>
                <input className={input} disabled={!bulk.priceMode} placeholder={bulk.priceMode === 'percent' ? 'ex. -10' : 'ex. 19.90'} value={bulk.priceValue} onChange={(e) => setBulk({ ...bulk, priceValue: e.target.value })} />
              </div>
              {bulk.priceMode && (
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={bulk.keepStrikePrice} onChange={(e) => setBulk({ ...bulk, keepStrikePrice: e.target.checked })} className="accent-orange-600" />
                  En cas de baisse, afficher l’ancien prix barré (promo)
                </label>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-gray-400">Catégorie</span>
                <select className={input} value={bulk.category} onChange={(e) => setBulk({ ...bulk, category: e.target.value })}>
                  <option value="">Ne pas changer</option>
                  {CATEGORY_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-gray-400">État</span>
                <select className={input} value={bulk.condition} onChange={(e) => setBulk({ ...bulk, condition: e.target.value })}>
                  <option value="">Ne pas changer</option>
                  {CONDITIONS.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-gray-400">Stock</span>
                <input className={input} type="number" min={0} placeholder="Ne pas changer" value={bulk.stock} onChange={(e) => setBulk({ ...bulk, stock: e.target.value })} />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-gray-400">Visibilité sur le site</span>
                <select className={input} value={bulk.visibility} onChange={(e) => setBulk({ ...bulk, visibility: e.target.value as any })}>
                  <option value="">Ne pas changer</option>
                  <option value="show">Mettre en ligne</option>
                  <option value="hide">Masquer</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-gray-400">Badge « Nouveau »</span>
                <select className={input} value={bulk.newArrival} onChange={(e) => setBulk({ ...bulk, newArrival: e.target.value as any })}>
                  <option value="">Ne pas changer</option>
                  <option value="on">Activer</option>
                  <option value="off">Retirer</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-gray-400">Mis en avant</span>
                <select className={input} value={bulk.featured} onChange={(e) => setBulk({ ...bulk, featured: e.target.value as any })}>
                  <option value="">Ne pas changer</option>
                  <option value="on">Mettre en avant</option>
                  <option value="off">Retirer</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-gray-400">Ajouter une étiquette</span>
                <input className={input} placeholder="ex. Black Friday" value={bulk.addTag} onChange={(e) => setBulk({ ...bulk, addTag: e.target.value })} />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-black uppercase text-gray-400">Retirer une étiquette</span>
                <input className={input} placeholder="ex. Import CSV" value={bulk.removeTag} onChange={(e) => setBulk({ ...bulk, removeTag: e.target.value })} />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button onClick={() => { setBulkOpen(false); setBulk(EMPTY_BULK); }} className="px-4 py-2.5 rounded-xl text-sm font-bold text-gray-500">Annuler</button>
              <button onClick={bulkUpdate} disabled={busy} className="px-5 py-2.5 rounded-xl text-sm font-bold bg-orange-600 hover:bg-orange-700 text-white flex items-center gap-2">
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Appliquer à {selected.size} produit(s)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
