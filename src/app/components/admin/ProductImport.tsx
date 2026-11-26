import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { projectId } from '/utils/supabase/info';
import { getAccessToken } from '../../services/auth';

const API_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e62e42f7`;

export const CATEGORY_OPTIONS = [
  ['telephonie', 'Téléphonie'],
  ['informatique', 'Informatique'],
  ['audio-video', 'Audio / Vidéo'],
  ['gaming', 'Gaming'],
  ['maison', 'Maison'],
  ['cuisine', 'Cuisine'],
  ['vetements', 'Vêtements'],
  ['cosmetiques', 'Cosmétiques'],
  ['accessoires', 'Accessoires'],
  ['divers', 'Divers Arrivages'],
] as const;

const CONDITIONS = ['Neuf scellé', 'Neuf ouvert', 'Comme neuf', 'Très bon état', 'Bon état', 'Correct', 'Pour pièces'];

/** Noms de colonnes reconnus (export eBay Seller Hub, Leboncoin, tableur maison…). */
const HEADER_ALIASES: Record<string, string[]> = {
  title: ['title', 'titre', 'nom', 'name', 'item title', 'intitulé', 'intitule', 'produit', 'article'],
  price: ['price', 'prix', 'start price', 'current price', 'prix de vente', 'buy it now price', 'prix (€)', 'prix €'],
  originalPrice: ['original price', 'prix neuf', 'prix barré', 'prix barre', 'prix d’origine', "prix d'origine", 'rrp'],
  stock: ['stock', 'quantity', 'quantité', 'quantite', 'available quantity', 'qté', 'qte'],
  category: ['category', 'catégorie', 'categorie', 'category name'],
  condition: ['condition', 'état', 'etat', 'condition id'],
  description: ['description', 'desc', 'détails', 'details'],
  images: ['images', 'image', 'photos', 'photo', 'picture url', 'picurl', 'image url', 'image urls', 'url image'],
  brand: ['brand', 'marque'],
  sku: ['sku', 'custom label (sku)', 'custom label', 'référence', 'reference', 'ref'],
};

const norm = (s: string) => s.toLowerCase().replace(/^﻿/, '').replace(/\*/g, '').trim();

/** Petit parseur CSV (guillemets, séparateur « ; » ou « , » détecté automatiquement). */
export const parseCsv = (text: string): string[][] => {
  const firstLine = text.split(/\r?\n/)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : firstLine.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
};

export const toNumber = (v: string | undefined) => {
  if (!v) return NaN;
  const cleaned = v.replace(/[€\s ]/g, '').replace(/EUR/i, '');
  // « 1.234,56 » ou « 1234,56 » ou « 1234.56 »
  const n = cleaned.includes(',') && cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
    ? Number(cleaned.replace(/\./g, '').replace(',', '.'))
    : Number(cleaned.replace(/,/g, ''));
  return n;
};

export const guessCategory = (raw: string, title: string): string => {
  const t = `${raw} ${title}`.toLowerCase();
  const rules: [string, RegExp][] = [
    ['telephonie', /iphone|smartphone|téléphone|telephone|galaxy|pixel|xiaomi|mobile/],
    ['informatique', /ordinateur|laptop|macbook|pc |chromebook|clavier|souris|écran|ecran|imprimante|informatique|zebra|station d.accueil|dock/],
    ['audio-video', /casque|écouteur|ecouteur|enceinte|airpods|tv|télé|tele|audio|vidéo|video|caméra|camera/],
    ['gaming', /playstation|ps5|ps4|xbox|nintendo|switch|manette|gaming|jeu/],
    ['cuisine', /cuisine|cafetière|cafetiere|robot|four|micro-ondes|blender|poêle|poele|casserole/],
    ['maison', /maison|aspirateur|lampe|déco|deco|meuble|literie|jardin|bricolage|outil|perceuse/],
    ['vetements', /vêtement|vetement|t-shirt|pull|veste|jean|chaussure|basket|robe/],
    ['cosmetiques', /parfum|cosmétique|cosmetique|crème|creme|maquillage|soin/],
    ['accessoires', /bracelet|coque|chargeur|câble|cable|adaptateur|montre|sac|accessoire/],
  ];
  const direct = CATEGORY_OPTIONS.find(([slug, label]) => norm(raw) === slug || norm(raw) === norm(label));
  if (direct) return direct[0];
  return rules.find(([, re]) => re.test(t))?.[0] || 'divers';
};

export const guessCondition = (raw: string): string => {
  const r = norm(raw || '');
  if (!r) return 'Très bon état';
  if (/scell|sealed|^1000$|new$|^neuf$/.test(r)) return 'Neuf scellé';
  const exact = CONDITIONS.find((c) => norm(c) === r);
  if (exact) return exact;
  if (/neuf|new/.test(r)) return 'Neuf ouvert';
  if (/comme neuf|like new|excellent|^3000$/.test(r)) return 'Comme neuf';
  if (/très bon|tres bon|very good/.test(r)) return 'Très bon état';
  if (/bon|good|used|occasion/.test(r)) return 'Bon état';
  if (/pièce|piece|parts|hs/.test(r)) return 'Pour pièces';
  return 'Très bon état';
};

type Row = {
  title: string;
  price: number;
  originalPrice: number | null;
  stock: number;
  category: string;
  condition: string;
  description: string;
  images: string[];
  brand: string;
  sku: string;
  include: boolean;
  error?: string;
  status?: 'ok' | 'error';
};

export const ProductImport: React.FC<{ onClose: () => void; onImported: () => void }> = ({ onClose, onImported }) => {
  const [rows, setRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState('');
  const [discount, setDiscount] = useState(0);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);

  const onFile = async (file?: File) => {
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    const table = parseCsv(text);
    if (table.length < 2) return toast.error('Fichier vide ou illisible');
    const headers = table[0].map(norm);
    const col = (key: string) => headers.findIndex((h) => HEADER_ALIASES[key].includes(h));
    const idx = Object.fromEntries(Object.keys(HEADER_ALIASES).map((k) => [k, col(k)])) as Record<string, number>;
    if (idx.title < 0 || idx.price < 0) {
      return toast.error('Colonnes « titre » et « prix » introuvables. Vérifiez la première ligne du fichier.');
    }
    const get = (r: string[], k: string) => (idx[k] >= 0 ? (r[idx[k]] || '').trim() : '');
    const parsed: Row[] = table.slice(1).map((r) => {
      const title = get(r, 'title');
      const price = toNumber(get(r, 'price'));
      const stockRaw = parseInt(get(r, 'stock'), 10);
      const images = get(r, 'images').split(/[|\s;]+/).filter((u) => /^https?:\/\//.test(u)).slice(0, 10);
      const original = toNumber(get(r, 'originalPrice'));
      const row: Row = {
        title: title.slice(0, 160),
        price: Number.isFinite(price) ? Math.round(price * 100) / 100 : NaN,
        originalPrice: Number.isFinite(original) && original > 0 ? original : null,
        stock: Number.isFinite(stockRaw) && stockRaw > 0 ? stockRaw : 1,
        category: guessCategory(get(r, 'category'), title),
        condition: guessCondition(get(r, 'condition')),
        description: get(r, 'description').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4000),
        images,
        brand: get(r, 'brand'),
        sku: get(r, 'sku'),
        include: true,
      };
      if (!row.title) row.error = 'Titre manquant';
      else if (!(row.price > 0)) row.error = 'Prix invalide';
      if (row.error) row.include = false;
      return row;
    });
    setRows(parsed);
    toast.success(`${parsed.length} lignes lues`);
  };

  const selected = useMemo(() => rows.filter((r) => r.include && !r.error), [rows]);
  const finalPrice = (p: number) => Math.max(0.5, Math.round(p * (1 - discount / 100) * 100) / 100);
  const update = (i: number, patch: Partial<Row>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const runImport = async () => {
    const token = await getAccessToken();
    if (!token) return toast.error('Session admin expirée, reconnectez-vous');
    setImporting(true);
    setProgress(0);
    let ok = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.include || r.error) continue;
      try {
        const res = await fetch(`${API_URL}/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            name: r.title,
            price: finalPrice(r.price),
            originalPrice: r.originalPrice,
            description: r.description,
            category: r.category,
            condition: r.condition,
            stock: r.stock,
            brand: r.brand,
            sku: r.sku || null,
            type: 'direct',
            is_new_arrival: true,
            image: r.images[0] || null,
            images: r.images,
            tags: ['Import CSV'],
          }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Erreur');
        update(i, { status: 'ok', include: false });
        ok++;
      } catch (e: any) {
        update(i, { status: 'error', error: e.message });
      }
      setProgress((p) => p + 1);
    }
    setImporting(false);
    toast.success(`${ok} article(s) ajouté(s) au catalogue`);
    onImported();
  };

  return (
    <div className="fixed inset-0 z-[200] bg-black/50 flex items-start justify-center overflow-y-auto p-4">
      <div className="bg-white rounded-3xl w-full max-w-6xl my-8 p-6 md:p-8 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-black">Importer des articles (CSV)</h2>
            <p className="text-sm text-gray-500">Export eBay Seller Hub (« Annonces en cours »), ou votre propre tableur enregistré en CSV.</p>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-900"><X size={20} /></button>
        </div>

        {rows.length === 0 ? (
          <label className="block border-2 border-dashed border-gray-300 hover:border-orange-400 rounded-3xl p-12 text-center cursor-pointer">
            <FileUp size={36} className="mx-auto text-gray-300 mb-3" />
            <p className="font-bold text-gray-700">Choisir un fichier .csv</p>
            <p className="text-xs text-gray-400 mt-2 max-w-lg mx-auto">
              Colonnes reconnues : titre / title, prix / price (obligatoires) ; quantité, catégorie, état, description, marque, SKU,
              images (URL séparées par | ou espace), prix neuf. Rien n’est créé avant votre validation.
            </p>
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-4 bg-orange-50 rounded-2xl p-4">
              <p className="text-sm font-bold text-gray-700">{fileName} · {rows.length} lignes · <span className="text-orange-700">{selected.length} à importer</span></p>
              <label className="text-sm font-bold text-gray-700 flex items-center gap-2 ml-auto">
                Prix site = prix du fichier moins
                <input type="number" min={0} max={50} value={discount} onChange={(e) => setDiscount(Math.min(50, Math.max(0, Number(e.target.value))))} className="w-16 border border-gray-200 rounded-lg px-2 py-1 text-center" />
                %
              </label>
            </div>
            <p className="text-xs text-gray-500 -mt-2">
              Astuce : vos prix eBay incluent ~13 % de commission. Une remise de 5 à 10 % ici rend « le meilleur prix est sur le site » vrai tout en gardant plus de marge.
            </p>

            <div className="overflow-x-auto border border-gray-100 rounded-2xl max-h-[55vh]">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-[10px] uppercase text-gray-400 font-black sticky top-0">
                  <tr>
                    <th className="p-3"></th>
                    <th className="text-left p-3">Article</th>
                    <th className="text-right p-3">Prix fichier</th>
                    <th className="text-right p-3">Prix site</th>
                    <th className="text-left p-3">Catégorie</th>
                    <th className="text-left p-3">État</th>
                    <th className="text-right p-3">Stock</th>
                    <th className="text-left p-3">Photos</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className={`border-t border-gray-100 ${r.error ? 'bg-red-50/50' : r.status === 'ok' ? 'bg-green-50/50' : ''}`}>
                      <td className="p-3 text-center">
                        {r.status === 'ok' ? <CheckCircle2 size={16} className="text-green-600" /> :
                          <input type="checkbox" checked={r.include} disabled={!!r.error || importing} onChange={(e) => update(i, { include: e.target.checked })} />}
                      </td>
                      <td className="p-3 max-w-xs">
                        <p className="font-bold text-gray-900 truncate">{r.title || '—'}</p>
                        {r.error && <p className="text-xs text-red-600 flex items-center gap-1"><AlertTriangle size={12} /> {r.error}</p>}
                      </td>
                      <td className="p-3 text-right text-gray-500">{Number.isFinite(r.price) ? `${r.price.toFixed(2)} €` : '—'}</td>
                      <td className="p-3 text-right font-black">{Number.isFinite(r.price) ? `${finalPrice(r.price).toFixed(2)} €` : '—'}</td>
                      <td className="p-3">
                        <select value={r.category} onChange={(e) => update(i, { category: e.target.value })} className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs">
                          {CATEGORY_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </td>
                      <td className="p-3">
                        <select value={r.condition} onChange={(e) => update(i, { condition: e.target.value })} className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs">
                          {CONDITIONS.map((c) => <option key={c}>{c}</option>)}
                        </select>
                      </td>
                      <td className="p-3 text-right">{r.stock}</td>
                      <td className="p-3">
                        <div className="flex gap-1">
                          {r.images.slice(0, 3).map((src) => <img key={src} src={src} alt="" className="w-8 h-8 rounded object-cover bg-gray-100" />)}
                          {r.images.length === 0 && <span className="text-xs text-amber-600 font-bold">aucune</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button onClick={() => { setRows([]); setFileName(''); }} disabled={importing} className="text-sm font-bold text-gray-500">Changer de fichier</button>
              <button
                onClick={runImport}
                disabled={importing || selected.length === 0}
                className="bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2"
              >
                {importing && <Loader2 size={18} className="animate-spin" />}
                {importing ? `Import ${progress}/${selected.length + progress}…` : `Ajouter ${selected.length} article(s) au catalogue`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
