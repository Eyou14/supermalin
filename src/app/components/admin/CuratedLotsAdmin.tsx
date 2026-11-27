import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Eye, EyeOff, ImagePlus, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  CuratedLot,
  LotRequest,
  PLATFORMS,
  REQUEST_STATUS,
  curatedLotsApi,
  estimateTotal,
  formatEuro,
  isPaid,
  isHeld,
  timeLeft,
  uploadLotImage,
} from '../../services/curatedLots';

const EMPTY: Partial<CuratedLot> = {
  title: '',
  description: '',
  whyGoodDeal: '',
  platform: 'Troostwijk',
  sourceUrl: '',
  location: '',
  category: '',
  closesAt: null,
  currentBid: null,
  estimatedValue: null,
  buyerPremiumPct: 19,
  logisticsEstimate: null,
  size: 'colis',
  images: [],
  status: 'draft',
  adminNotes: '',
};

// <input type="datetime-local"> attend l'heure locale sans fuseau
const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const inputCls = 'w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-orange-500/30';
const labelCls = 'text-[10px] font-black uppercase text-gray-400';

export const CuratedLotsAdmin: React.FC = () => {
  const [view, setView] = useState<'lots' | 'requests'>('lots');
  const [lots, setLots] = useState<CuratedLot[]>([]);
  const [requests, setRequests] = useState<LotRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<CuratedLot> | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [requestFilter, setRequestFilter] = useState<string>('open');

  const load = async () => {
    setLoading(true);
    try {
      const [l, r] = await Promise.all([curatedLotsApi.adminList(), curatedLotsApi.adminRequests()]);
      setLots(l);
      setRequests(r);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const requestCountByLot = useMemo(() => {
    const m: Record<string, number> = {};
    requests.forEach((r) => { if (['pending', 'counter', 'accepted'].includes(r.status)) m[r.lotId] = (m[r.lotId] || 0) + 1; });
    return m;
  }, [requests]);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  const save = async (status: CuratedLot['status']) => {
    if (!editing?.title?.trim()) return toast.error('Le titre est obligatoire');
    const payload = { ...editing, status };
    setSaving(true);
    try {
      if (payload.id) {
        const updated = await curatedLotsApi.adminUpdate(payload.id, payload);
        setLots((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      } else {
        const created = await curatedLotsApi.adminCreate(payload);
        setLots((prev) => [created, ...prev]);
      }
      toast.success(status === 'published' ? 'Lot publié ✅' : 'Brouillon enregistré');
      setEditing(null);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (lot: CuratedLot) => {
    try {
      const updated = await curatedLotsApi.adminUpdate(lot.id, { ...lot, status: lot.status === 'published' ? 'draft' : 'published' });
      setLots((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const remove = async (lot: CuratedLot) => {
    if (!window.confirm(`Supprimer définitivement « ${lot.title} » ?`)) return;
    try {
      await curatedLotsApi.adminDelete(lot.id);
      setLots((prev) => prev.filter((l) => l.id !== lot.id));
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const onFiles = async (files: FileList | null) => {
    if (!files?.length || !editing) return;
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const f of Array.from(files)) urls.push(await uploadLotImage(f));
      setEditing((prev) => ({ ...prev!, images: [...(prev?.images || []), ...urls] }));
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setUploading(false);
    }
  };

  const updateRequest = async (r: LotRequest, body: Partial<LotRequest>) => {
    try {
      const updated = await curatedLotsApi.adminUpdateRequest(r.id, body);
      setRequests((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      const recent = (x?: { at: string }) => !!x && Date.now() - new Date(x.at).getTime() < 60000;
      const refund = recent(updated.lastRefund) ? ` · ${formatEuro(updated.lastRefund!.amount)} remboursés`
        : recent(updated.lastRelease) ? ` · réservation de ${formatEuro(updated.lastRelease!.amount)} annulée (rien débité)`
        : recent(updated.lastCapture) ? ` · ${formatEuro(updated.lastCapture!.amount)} prélevés` : '';
      toast.success(`Demande : ${REQUEST_STATUS[updated.status].label}${refund} — client prévenu par e-mail`);
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const counter = (r: LotRequest) => {
    const amount = window.prompt('Enchère maximum proposée au client (€) :', String(Math.ceil(r.maxBid * 1.2)));
    if (!amount) return;
    const message = window.prompt('Message pour le client (facultatif) :', '') || '';
    updateRequest(r, { status: 'counter', counterAmount: Number(amount), adminMessage: message });
  };

  const filteredRequests = requests.filter((r) =>
    requestFilter === 'all' ? true : requestFilter === 'open' ? ['pending', 'counter', 'accepted'].includes(r.status) : r.status === requestFilter
  );

  if (loading) {
    return <div className="flex justify-center py-20"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-orange-600" /></div>;
  }

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="bg-white border border-gray-100 rounded-2xl p-1 flex">
          <button onClick={() => setView('lots')} className={`px-4 py-2 rounded-xl text-sm font-bold ${view === 'lots' ? 'bg-gray-900 text-white' : 'text-gray-500'}`}>
            Lots ({lots.length})
          </button>
          <button onClick={() => setView('requests')} className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 ${view === 'requests' ? 'bg-gray-900 text-white' : 'text-gray-500'}`}>
            Demandes clients
            {pendingCount > 0 && <span className="bg-orange-600 text-white text-[10px] px-1.5 py-0.5 rounded-full">{pendingCount}</span>}
          </button>
        </div>
        {view === 'lots' && (
          <button onClick={() => setEditing({ ...EMPTY })} className="ml-auto inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm">
            <Plus size={16} /> Nouveau lot à saisir
          </button>
        )}
      </div>

      {view === 'lots' ? (
        lots.length === 0 ? (
          <div className="bg-white rounded-3xl border border-gray-100 p-12 text-center">
            <p className="font-bold text-gray-400 mb-1">Aucun lot pour l’instant</p>
            <p className="text-xs text-gray-400">Repérez un lot sur Troostwijk, Vavato ou Auctim et cliquez sur « Nouveau lot à saisir ».</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {lots.map((lot) => {
              const left = timeLeft(lot.closesAt);
              return (
                <div key={lot.id} className="bg-white rounded-2xl border border-gray-100 p-4 flex items-center gap-4">
                  <div className="w-16 h-16 rounded-xl bg-gray-100 overflow-hidden shrink-0">
                    {lot.images?.[0] && <img src={lot.images[0]} alt="" className="w-full h-full object-cover" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-black text-gray-900 truncate">{lot.title}</p>
                    <p className="text-xs text-gray-500">
                      {lot.platform} · {lot.location || '—'} · {left ? (left.closed ? 'terminé' : `fin dans ${left.label}`) : 'pas de date'}
                      {lot.currentBid != null && ` · enchère ${formatEuro(lot.currentBid)}`}
                    </p>
                  </div>
                  {requestCountByLot[lot.id] > 0 && (
                    <button onClick={() => { setView('requests'); setRequestFilter('open'); }} className="text-xs font-black bg-orange-100 text-orange-700 px-3 py-1.5 rounded-full">
                      {requestCountByLot[lot.id]} demande(s)
                    </button>
                  )}
                  <span className={`text-xs font-black px-3 py-1 rounded-full ${lot.status === 'published' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                    {lot.status === 'published' ? 'Publié' : 'Brouillon'}
                  </span>
                  {lot.sourceUrl && (
                    <a href={lot.sourceUrl} target="_blank" rel="noreferrer" title="Ouvrir l’annonce d’origine" className="p-2 text-gray-400 hover:text-gray-900"><ExternalLink size={18} /></a>
                  )}
                  <button onClick={() => togglePublish(lot)} title={lot.status === 'published' ? 'Dépublier' : 'Publier'} className="p-2 text-gray-400 hover:text-gray-900">
                    {lot.status === 'published' ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                  <button onClick={() => setEditing({ ...lot })} title="Modifier" className="p-2 text-gray-400 hover:text-gray-900"><Pencil size={18} /></button>
                  <button onClick={() => remove(lot)} title="Supprimer" className="p-2 text-gray-400 hover:text-red-600"><Trash2 size={18} /></button>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {[['open', 'À traiter / en cours'], ['won', 'Remportés'], ['lost', 'Perdus'], ['refused', 'Refusés'], ['all', 'Toutes']].map(([k, label]) => (
              <button key={k} onClick={() => setRequestFilter(k)} className={`px-3 py-1.5 rounded-full text-xs font-bold ${requestFilter === k ? 'bg-orange-600 text-white' : 'bg-white border border-gray-200 text-gray-600'}`}>
                {label}
              </button>
            ))}
          </div>
          {filteredRequests.length === 0 ? (
            <div className="bg-white rounded-3xl border border-gray-100 p-12 text-center text-gray-400 font-bold">Aucune demande</div>
          ) : (
            filteredRequests.map((r) => {
              const lot = lots.find((l) => l.id === r.lotId);
              const est = lot ? estimateTotal(r.maxBid, lot) : null;
              return (
                <div key={r.id} className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-black text-gray-900">{r.lotTitle}</p>
                      <p className="text-sm text-gray-600">
                        {r.name} · <a href={`mailto:${r.email}`} className="underline">{r.email}</a> · <a href={`tel:${r.phone}`} className="underline">{r.phone}</a> · CP {r.postalCode}
                      </p>
                      <p className="text-xs text-gray-400">Reçue le {new Date(r.createdAt).toLocaleString('fr-FR')}</p>
                    </div>
                    <div className="text-right">
                      {isPaid(r) ? (
                        <span className={`text-xs font-black px-3 py-1 rounded-full text-white mr-1.5 ${isHeld(r) ? 'bg-sky-600' : 'bg-green-600'}`}>
                          {isHeld(r) ? `Carte réservée ${formatEuro(r.amountPaid || 0)}` : r.paymentStatus === 'released' ? `Réservation annulée ${formatEuro(r.releasedAmount || 0)}` : `Payé ${formatEuro(r.amountPaid || 0)}`}{r.refundedAmount ? ` · remb. ${formatEuro(r.refundedAmount)}` : ''}
                        </span>
                      ) : r.status === 'accepted' ? (
                        <span className="text-xs font-black px-3 py-1 rounded-full bg-amber-100 text-amber-800 mr-1.5">En attente de paiement</span>
                      ) : null}
                      <span className={`text-xs font-black px-3 py-1 rounded-full ${REQUEST_STATUS[r.status].className}`}>{REQUEST_STATUS[r.status].label}</span>
                      <p className="text-2xl font-black mt-1">{formatEuro(r.maxBid)}</p>
                      <p className="text-xs text-gray-400">enchère max{est ? ` · total client ≈ ${formatEuro(est.total)}` : ''}</p>
                    </div>
                  </div>
                  {r.message && <p className="text-sm bg-gray-50 rounded-xl p-3 text-gray-700">« {r.message} »</p>}
                  {r.status === 'counter' && r.counterAmount && <p className="text-sm text-blue-700">Contre-offre envoyée : {formatEuro(r.counterAmount)} — en attente du client</p>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {r.status === 'pending' && (
                      <>
                        <button onClick={() => updateRequest(r, { status: 'accepted' })} className="bg-green-600 text-white px-3 py-2 rounded-xl text-xs font-bold">Accepter</button>
                        <button onClick={() => counter(r)} className="bg-blue-600 text-white px-3 py-2 rounded-xl text-xs font-bold">Contre-offre</button>
                        <button onClick={() => updateRequest(r, { status: 'refused', adminMessage: window.prompt('Motif (facultatif, envoyé au client) :', '') || '' })} className="bg-gray-200 text-gray-700 px-3 py-2 rounded-xl text-xs font-bold">Refuser</button>
                      </>
                    )}
                    {['accepted', 'counter'].includes(r.status) && (
                      <>
                        <button
                          onClick={() => {
                            const price = Number(window.prompt(isHeld(r) ? 'Prix d’adjudication obtenu (€) — nous prélèverons uniquement le total réel (le reste de la réservation est libéré) :' : 'Prix d’adjudication obtenu (€) — la différence avec le maximum payé sera remboursée automatiquement :', '') || 0);
                            if (price > 0) updateRequest(r, { status: 'won', finalPrice: price });
                          }}
                          className="bg-emerald-600 text-white px-3 py-2 rounded-xl text-xs font-bold"
                        >Lot remporté</button>
                        <button
                          onClick={() => {
                            if (window.confirm(isHeld(r) ? `Lot perdu : annuler la réservation de ${formatEuro(r.amountPaid || 0)} (rien ne sera débité) ?` : isPaid(r) ? `Lot perdu : rembourser intégralement ${formatEuro((r.amountPaid || 0) - (r.refundedAmount || 0))} au client ?` : 'Marquer le lot comme perdu ?')) updateRequest(r, { status: 'lost' });
                          }}
                          className="bg-gray-200 text-gray-700 px-3 py-2 rounded-xl text-xs font-bold"
                        >Lot perdu</button>
                      </>
                    )}
                    {r.finalPrice ? <span className="text-xs font-bold text-emerald-700 self-center">Adjugé {formatEuro(r.finalPrice)}</span> : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Formulaire lot */}
      {editing && (
        <div className="fixed inset-0 z-[200] bg-black/50 flex items-start justify-center overflow-y-auto p-4">
          <div className="bg-white rounded-3xl w-full max-w-3xl my-8 p-6 md:p-8 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black">{editing.id ? 'Modifier le lot' : 'Nouveau lot à saisir'}</h2>
              <button onClick={() => setEditing(null)} className="p-2 text-gray-400 hover:text-gray-900"><X size={20} /></button>
            </div>

            <div className="grid md:grid-cols-[1fr_180px] gap-3">
              <div className="space-y-1">
                <label className={labelCls}>Lien de l’annonce (privé, jamais affiché aux clients)</label>
                <input className={inputCls} value={editing.sourceUrl || ''} onChange={(e) => setEditing({ ...editing, sourceUrl: e.target.value })} placeholder="https://www.troostwijkauctions.com/…" />
              </div>
              <div className="space-y-1">
                <label className={labelCls}>Plateforme</label>
                <select className={inputCls} value={editing.platform} onChange={(e) => setEditing({ ...editing, platform: e.target.value })}>
                  {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className={labelCls}>Titre affiché *</label>
              <input className={inputCls} value={editing.title || ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="Ex : Lot de 12 perceuses-visseuses Makita 18 V" />
            </div>

            <div className="space-y-1">
              <label className={labelCls}>Pourquoi c’est une bonne affaire (votre avis)</label>
              <textarea rows={3} className={inputCls} value={editing.whyGoodDeal || ''} onChange={(e) => setEditing({ ...editing, whyGoodDeal: e.target.value })} placeholder="Ex : vendu ~180 € pièce en neuf, enchère à 35 € la pièce aujourd’hui…" />
            </div>

            <div className="space-y-1">
              <label className={labelCls}>Description du lot</label>
              <textarea rows={4} className={inputCls} value={editing.description || ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} placeholder="Contenu, état, dimensions, poids… (rédigé avec vos mots)" />
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className={labelCls}>Clôture de l’enchère</label>
                <input type="datetime-local" className={inputCls} value={toLocalInput(editing.closesAt)} onChange={(e) => setEditing({ ...editing, closesAt: e.target.value ? new Date(e.target.value).toISOString() : null })} />
              </div>
              <div className="space-y-1">
                <label className={labelCls}>Lieu</label>
                <input className={inputCls} value={editing.location || ''} onChange={(e) => setEditing({ ...editing, location: e.target.value })} placeholder="Gand, Belgique" />
              </div>
              <div className="space-y-1">
                <label className={labelCls}>Format</label>
                <select className={inputCls} value={editing.size} onChange={(e) => setEditing({ ...editing, size: e.target.value as CuratedLot['size'] })}>
                  <option value="colis">Colis</option>
                  <option value="palette">Palette</option>
                  <option value="volumineux">Volumineux</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className={labelCls}>Catégorie</label>
                <input className={inputCls} value={editing.category || ''} onChange={(e) => setEditing({ ...editing, category: e.target.value })} placeholder="Outillage" />
              </div>
              {([
                ['currentBid', 'Enchère actuelle (€)'],
                ['estimatedValue', 'Valeur estimée (€)'],
                ['buyerPremiumPct', 'Frais acheteur plateforme (%)'],
                ['logisticsEstimate', 'Logistique estimée (€)'],
              ] as const).map(([key, label]) => (
                <div key={key} className="space-y-1">
                  <label className={labelCls}>{label}</label>
                  <input
                    type="number"
                    className={inputCls}
                    value={editing[key] ?? ''}
                    onChange={(e) => setEditing({ ...editing, [key]: e.target.value === '' ? null : Number(e.target.value) })}
                  />
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <label className={labelCls}>Photos</label>
              <div className="flex flex-wrap gap-2">
                {(editing.images || []).map((src, i) => (
                  <div key={src} className="relative w-20 h-20 rounded-xl overflow-hidden bg-gray-100">
                    <img src={src} alt="" className="w-full h-full object-cover" />
                    <button
                      onClick={() => setEditing({ ...editing, images: editing.images!.filter((_, j) => j !== i) })}
                      className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-0.5"
                    ><X size={12} /></button>
                  </div>
                ))}
                <label className="w-20 h-20 rounded-xl border-2 border-dashed border-gray-300 flex items-center justify-center text-gray-400 cursor-pointer hover:border-orange-400 hover:text-orange-500">
                  {uploading ? <Loader2 className="animate-spin" size={20} /> : <ImagePlus size={20} />}
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
                </label>
              </div>
              <p className="text-xs text-gray-400">Utilisez vos propres photos ou des visuels que vous avez le droit de réutiliser. La première photo sert de vignette.</p>
            </div>

            <div className="space-y-1">
              <label className={labelCls}>Notes internes (jamais affichées)</label>
              <textarea rows={2} className={inputCls} value={editing.adminNotes || ''} onChange={(e) => setEditing({ ...editing, adminNotes: e.target.value })} placeholder="Jour d’enlèvement, contact transporteur, plafond perso…" />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-gray-100">
              <button onClick={() => setEditing(null)} className="px-4 py-2.5 rounded-xl font-bold text-sm text-gray-500">Annuler</button>
              <button
                disabled={saving}
                onClick={() => save('draft')}
                className="px-4 py-2.5 rounded-xl font-bold text-sm bg-gray-100 text-gray-700"
              >
                Enregistrer en brouillon
              </button>
              <button
                disabled={saving}
                onClick={() => save('published')}
                className="px-5 py-2.5 rounded-xl font-bold text-sm bg-orange-600 hover:bg-orange-700 text-white flex items-center gap-2"
              >
                {saving && <Loader2 className="animate-spin" size={16} />} Publier sur le site
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
