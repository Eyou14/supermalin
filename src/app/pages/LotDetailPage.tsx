import React, { useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, Check, Clock, Gavel, Info, Loader2, MapPin, Package, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { AppContext } from '../layouts/RootLayout';
import {
  CuratedLot,
  LotRequest,
  REQUEST_STATUS,
  SIZE_LABELS,
  SERVICE_PRICING,
  PRICING_SUMMARY,
  canHold,
  isHeld,
  curatedLotsApi,
  estimateTotal,
  formatEuro,
  isPaid,
  timeLeft,
} from '../services/curatedLots';
import { PriceAnchor } from '../components/lots/PriceAnchor';
import { LotPayment } from '../components/lots/LotPayment';
import { useSeo } from '../utils/seo';
import { getSource } from '../utils/source';

export const LotDetailPage: React.FC = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { isLoggedIn, user, userProfile, openAuth } = useContext(AppContext);
  const [lot, setLot] = useState<CuratedLot | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeImage, setActiveImage] = useState(0);
  const [myRequest, setMyRequest] = useState<LotRequest | null>(null);
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ maxBid: '', name: '', phone: '', postalCode: '', message: '' });
  useSeo(lot ? {
    title: lot.title,
    description: lot.whyGoodDeal || lot.description,
    image: lot.images?.[0],
    path: `/lots-a-saisir/${id}`,
  } : { title: 'Lot à saisir', path: `/lots-a-saisir/${id}` });

  useEffect(() => {
    curatedLotsApi.get(id).then(setLot).catch(() => setLot(null)).finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!isLoggedIn) { setMyRequest(null); return; }
    curatedLotsApi.myRequest(id).then(setMyRequest).catch(() => setMyRequest(null));
    setForm((f) => ({
      ...f,
      name: f.name || userProfile?.name || user?.user_metadata?.name || '',
      phone: f.phone || userProfile?.phone || '',
    }));
  }, [id, isLoggedIn]);

  useEffect(() => {
    if (lot && !form.maxBid && lot.currentBid != null) {
      setForm((f) => ({ ...f, maxBid: String(Math.ceil((lot.currentBid as number) * 1.2)) }));
    }
  }, [lot]);

  const estimate = useMemo(
    () => (lot ? estimateTotal(Number(form.maxBid) || 0, lot) : null),
    [lot, form.maxBid]
  );

  if (loading) {
    return <div className="flex justify-center py-32"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-600" /></div>;
  }
  if (!lot) {
    return (
      <div className="container mx-auto px-4 py-24 text-center">
        <p className="font-black text-2xl mb-3">Lot introuvable</p>
        <button onClick={() => navigate('/lots-a-saisir')} className="text-orange-600 font-bold">Voir tous les lots à saisir</button>
      </div>
    );
  }

  const left = timeLeft(lot.closesAt);
  const closed = !!left?.closed;
  const showForm = !closed && (!myRequest || editing || ['refused', 'lost', 'cancelled'].includes(myRequest.status));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoggedIn) { openAuth(); return; }
    const maxBid = Number(form.maxBid);
    if (!maxBid || maxBid <= 0) return toast.error('Indiquez votre enchère maximum');
    if (maxBid < SERVICE_PRICING.minBid) return toast.error(`Pour ce service, l’enchère maximum minimale est de ${SERVICE_PRICING.minBid} €`);
    if (lot.currentBid != null && maxBid <= lot.currentBid) return toast.error('Votre maximum doit dépasser l’enchère actuelle');
    if (!form.name.trim() || !form.phone.trim() || !form.postalCode.trim()) return toast.error('Nom, téléphone et code postal requis');
    setSubmitting(true);
    try {
      const saved = await curatedLotsApi.request(lot.id, { ...form, maxBid, source: getSource() });
      setMyRequest(saved);
      setEditing(false);
      toast.success('Demande envoyée ! Nous revenons vers vous rapidement.');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const acceptCounter = async () => {
    if (!myRequest) return;
    try {
      setMyRequest(await curatedLotsApi.acceptCounter(myRequest.id));
      toast.success('Contre-offre acceptée, nous enchérirons pour vous.');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="container mx-auto px-4 py-8 md:py-12">
      <button onClick={() => navigate('/lots-a-saisir')} className="inline-flex items-center gap-2 text-sm font-bold text-gray-500 hover:text-orange-600 mb-6">
        <ArrowLeft size={16} /> Tous les lots à saisir
      </button>

      <div className="grid lg:grid-cols-[1.1fr_0.9fr] gap-10">
        {/* Galerie + description */}
        <div>
          <div className="aspect-[4/3] bg-gray-100 rounded-3xl overflow-hidden mb-3">
            {lot.images?.[activeImage] ? (
              <img src={lot.images[activeImage]} alt={lot.title} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-gray-300"><Package size={64} /></div>
            )}
          </div>
          {lot.images?.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-2">
              {lot.images.map((src, i) => (
                <button key={src} onClick={() => setActiveImage(i)} className={`shrink-0 w-20 h-20 rounded-xl overflow-hidden border-2 ${i === activeImage ? 'border-orange-500' : 'border-transparent'}`}>
                  <img src={src} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {lot.whyGoodDeal && (
            <div className="mt-6 bg-orange-50 border border-orange-100 rounded-3xl p-6">
              <p className="flex items-center gap-2 font-black text-orange-700 mb-2"><Sparkles size={18} /> Pourquoi c’est une bonne affaire</p>
              <p className="text-gray-800 leading-relaxed whitespace-pre-line">{lot.whyGoodDeal}</p>
            </div>
          )}
          {lot.description && (
            <div className="mt-6">
              <h2 className="font-black text-xl mb-3">Description du lot</h2>
              <p className="text-gray-700 leading-relaxed whitespace-pre-line">{lot.description}</p>
            </div>
          )}
        </div>

        {/* Infos + demande */}
        <div className="lg:sticky lg:top-24 self-start space-y-5">
          <div>
            <p className="text-sm font-bold text-gray-500 flex items-center gap-1.5 mb-2">
              <MapPin size={14} /> {lot.location || 'Europe'} · vente {lot.platform} · {SIZE_LABELS[lot.size]}
            </p>
            <h1 className="text-3xl md:text-4xl font-black text-gray-900 tracking-tight">{lot.title}</h1>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="bg-gray-50 rounded-2xl p-4">
              <p className="text-[10px] uppercase font-black text-gray-400 tracking-wider">Enchère actuelle</p>
              <p className="text-xl font-black">{lot.currentBid != null ? formatEuro(lot.currentBid) : '—'}</p>
            </div>
            <div className="bg-gray-50 rounded-2xl p-4">
              <p className="text-[10px] uppercase font-black text-gray-400 tracking-wider">Valeur estimée</p>
              <p className="text-xl font-black text-green-700">{lot.estimatedValue != null ? formatEuro(lot.estimatedValue) : '—'}</p>
            </div>
            <div className={`rounded-2xl p-4 ${left?.urgent ? 'bg-red-50' : 'bg-gray-50'}`}>
              <p className="text-[10px] uppercase font-black text-gray-400 tracking-wider">Clôture</p>
              <p className={`text-xl font-black flex items-center gap-1.5 ${left?.urgent ? 'text-red-600' : ''}`}>
                <Clock size={16} /> {left ? left.label : '—'}
              </p>
            </div>
          </div>
          {lot.closesAt && (
            <p className="text-xs text-gray-500 -mt-2">
              Fin de l’enchère : {new Date(lot.closesAt).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' })}. L’enchère actuelle peut avoir évolué depuis notre dernière mise à jour.
            </p>
          )}

          {/* Statut de la demande du client */}
          {myRequest && !editing && (
            <div className="border-2 border-gray-200 rounded-3xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-black text-lg">Votre demande</p>
                <span className={`text-xs font-black px-3 py-1 rounded-full ${REQUEST_STATUS[myRequest.status].className}`}>
                  {REQUEST_STATUS[myRequest.status].label}
                </span>
              </div>
              <p className="text-gray-700">Enchère maximum : <strong>{formatEuro(myRequest.maxBid)}</strong></p>
              {myRequest.adminMessage && <p className="bg-orange-50 rounded-xl p-3 text-sm text-gray-800">{myRequest.adminMessage}</p>}
              {myRequest.status === 'counter' && myRequest.counterAmount && (
                <div className="bg-blue-50 rounded-2xl p-4">
                  <p className="text-sm text-blue-900 mb-3">
                    Nous vous proposons de monter votre maximum à <strong>{formatEuro(myRequest.counterAmount)}</strong> pour avoir de vraies chances de remporter le lot.
                  </p>
                  <div className="flex gap-2">
                    <button onClick={acceptCounter} className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm flex items-center gap-1.5">
                      <Check size={16} /> Accepter {formatEuro(myRequest.counterAmount)}
                    </button>
                    <button onClick={() => setEditing(true)} className="bg-white border border-blue-200 text-blue-700 px-4 py-2.5 rounded-xl font-bold text-sm">
                      Proposer un autre montant
                    </button>
                  </div>
                </div>
              )}
              {isPaid(myRequest) && myRequest.status === 'accepted' && (
                <p className="text-sm bg-green-50 text-green-800 rounded-xl p-3">
                  {isHeld(myRequest)
                    ? <>Carte réservée à hauteur de {formatEuro(myRequest.amountPaid || 0)} : <strong>rien n’est débité</strong> tant que nous n’avons pas remporté le lot. Nous enchérissons pour vous jusqu’à {formatEuro(myRequest.maxBid)}.</>
                    : <>Paiement de {formatEuro(myRequest.amountPaid || 0)} reçu. Nous enchérissons pour vous jusqu’à {formatEuro(myRequest.maxBid)}.</>}
                </p>
              )}
              {myRequest.status === 'won' && (
                <p className="text-sm bg-emerald-50 text-emerald-800 rounded-xl p-3">
                  Lot remporté{myRequest.finalPrice ? ` à ${formatEuro(myRequest.finalPrice)}` : ''} ! Nous organisons l’enlèvement et la livraison, et vous tenons informé.
                  {myRequest.lastCapture ? ` Prélevé sur votre carte : ${formatEuro(myRequest.lastCapture.amount)} (prix réel), le reste de la réservation est libéré.` : ''}
                  {myRequest.refundedAmount ? ` ${formatEuro(myRequest.refundedAmount)} vous ont été remboursés (différence avec votre maximum).` : ''}
                </p>
              )}
              {['lost', 'refused'].includes(myRequest.status) && myRequest.releasedAmount ? (
                <p className="text-sm bg-gray-50 text-gray-700 rounded-xl p-3">
                  La réservation de {formatEuro(myRequest.releasedAmount)} sur votre carte a été annulée : rien n’a été débité.
                </p>
              ) : null}
              {['lost', 'refused'].includes(myRequest.status) && myRequest.refundedAmount ? (
                <p className="text-sm bg-gray-50 text-gray-700 rounded-xl p-3">
                  {formatEuro(myRequest.refundedAmount)} remboursés sur votre carte (délai bancaire de 5 à 10 jours).
                </p>
              ) : null}
              {['pending', 'accepted'].includes(myRequest.status) && !closed && !isPaid(myRequest) && (
                <button onClick={() => setEditing(true)} className="text-sm font-bold text-orange-600 hover:underline">Modifier mon enchère maximum</button>
              )}
            </div>
          )}

          {myRequest && !editing && myRequest.status === 'accepted' && !isPaid(myRequest) && !closed && (
            <LotPayment lot={lot} request={myRequest} onPaid={setMyRequest} />
          )}

          {closed && !myRequest && (
            <div className="bg-gray-100 rounded-3xl p-6 text-center">
              <p className="font-black mb-1">Cette enchère est terminée</p>
              <button onClick={() => navigate('/lots-a-saisir')} className="text-orange-600 font-bold text-sm">Voir les lots en cours</button>
            </div>
          )}

          {showForm && (
            <form onSubmit={submit} className="border-2 border-orange-200 rounded-3xl p-6 space-y-4 bg-white">
              <p className="font-black text-lg flex items-center gap-2"><Gavel size={20} className="text-orange-600" /> Je veux ce lot</p>
              <div>
                <label className="text-xs font-black uppercase text-gray-500">Mon enchère maximum (prix d’adjudication)</label>
                <div className="relative mt-1">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={form.maxBid}
                    onChange={(e) => setForm({ ...form, maxBid: e.target.value })}
                    className="w-full border-2 border-gray-200 focus:border-orange-500 outline-none rounded-xl pl-4 pr-10 py-3 text-2xl font-black"
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-gray-400">€</span>
                </div>
              </div>

              {estimate && estimate.bid > 0 && (
                <div className="space-y-3">
                  <div className="bg-gray-50 rounded-2xl p-4">
                    <p className="text-xs font-black uppercase tracking-wider text-gray-400">Votre prix maximum, tout compris, livré chez vous</p>
                    <p className="text-3xl font-black text-orange-600 mt-0.5">{formatEuro(estimate.total)}</p>
                    <p className="text-xs text-gray-500 mt-0.5">Plafond : si l’enchère s’arrête plus bas, vous payez moins.</p>
                  </div>
                  <PriceAnchor lot={lot} total={estimate.total} compact />
                  <div className="bg-gray-50 rounded-2xl p-4 text-sm space-y-1.5">
                    <div className="flex justify-between"><span className="text-gray-600">Adjudication (au maximum)</span><span className="font-bold">{formatEuro(estimate.bid)}</span></div>
                    <div className="flex justify-between gap-3"><span className="text-gray-600">Frais de la maison de vente {lot.platform} ({lot.buyerPremiumPct} %)<span className="block text-xs text-gray-400">Obligatoires, les mêmes en direct</span></span><span className="font-bold whitespace-nowrap">{formatEuro(estimate.premium)}</span></div>
                    <div className="flex justify-between gap-3"><span className="text-gray-600">Service SuperMalin<span className="block text-xs text-gray-400">Dégressif : {PRICING_SUMMARY}</span></span><span className="font-bold whitespace-nowrap">{formatEuro(estimate.commission)}</span></div>
                    <div className="flex justify-between gap-3"><span className="text-gray-600">Livraison chez vous<span className="block text-xs text-gray-400">Enlèvement et transport inclus</span></span><span className="font-bold whitespace-nowrap">{lot.logisticsEstimate != null ? formatEuro(estimate.logistics) : 'sur devis'}</span></div>
                    <div className="flex justify-between pt-2 border-t border-gray-200 text-base"><span className="font-black">Total maximum estimé</span><span className="font-black text-orange-600">{formatEuro(estimate.total)}</span></div>
                    <p className="text-xs text-gray-500 flex gap-1.5 pt-1"><Info size={14} className="shrink-0 mt-0.5" /> Hors TVA éventuelle. {canHold(lot) ? 'Rien n’est débité tant que nous n’avons pas remporté le lot : votre carte est seulement réservée, puis prélevée au prix réel.' : 'Lot perdu = remboursement intégral, lot obtenu moins cher = différence remboursée.'} Notre commission n’est due que si le lot est remporté.</p>
                  </div>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-3">
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom complet" autoComplete="name" className="border-2 border-gray-200 focus:border-orange-500 outline-none rounded-xl px-4 py-3" />
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Téléphone" autoComplete="tel" className="border-2 border-gray-200 focus:border-orange-500 outline-none rounded-xl px-4 py-3" />
              </div>
              <input value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} placeholder="Code postal de livraison" autoComplete="postal-code" className="w-full border-2 border-gray-200 focus:border-orange-500 outline-none rounded-xl px-4 py-3" />
              <textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Une précision ? (accès, étage, questions sur le lot…)" rows={3} className="w-full border-2 border-gray-200 focus:border-orange-500 outline-none rounded-xl px-4 py-3" />

              <button type="submit" disabled={submitting} className="w-full bg-orange-600 hover:bg-orange-500 disabled:opacity-60 text-white py-4 rounded-xl font-black text-lg flex items-center justify-center gap-2">
                {submitting ? <Loader2 className="animate-spin" size={20} /> : <Gavel size={20} />}
                {isLoggedIn ? 'Envoyer ma demande d’enchère' : 'Se connecter pour enchérir'}
              </button>
              <p className="text-xs text-gray-500 text-center">
                Gratuit et sans engagement à ce stade : nous validons votre demande avant toute enchère.
              </p>
              {editing && (
                <button type="button" onClick={() => setEditing(false)} className="w-full text-sm font-bold text-gray-500">Annuler</button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
