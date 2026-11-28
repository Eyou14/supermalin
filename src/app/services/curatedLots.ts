import { projectId, publicAnonKey } from '/utils/supabase/info';
import { supabase } from '../../utils/supabase/client';
import { getAccessToken } from './auth';
import { optimizeImage } from '../utils/image';

export const API_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e62e42f7`;

/** Tarifs du service « Lots à saisir » — à ajuster ici, ils sont repris partout sur le site. */
export const SERVICE_PRICING = {
  // Commission dégressive par tranches : plus le lot est gros, plus le taux baisse. À garder identique au serveur.
  tiers: [
    { upTo: 500, pct: 12 },
    { upTo: 2000, pct: 8 },
    { upTo: Infinity, pct: 5 },
  ],
  commissionMin: 39, // minimum par lot, en euros
  minBid: 250, // enchère maximum minimale acceptée
  holdMaxDays: 5, // carte réservée (sans débit) si la vente se clôture dans ce délai
};

/** Commission SuperMalin (tranches marginales, minimum appliqué). */
export const commissionFor = (bid: number) => {
  if (!(bid > 0)) return 0;
  let total = 0;
  let prev = 0;
  for (const t of SERVICE_PRICING.tiers) {
    if (bid > prev) total += ((Math.min(bid, t.upTo) - prev) * t.pct) / 100;
    prev = t.upTo;
  }
  return Math.max(SERVICE_PRICING.commissionMin, Math.round(total * 100) / 100);
};

/** Texte court des tarifs, repris sur la page des lots. */
export const PRICING_SUMMARY = `${SERVICE_PRICING.tiers[0].pct} % jusqu’à ${SERVICE_PRICING.tiers[0].upTo} €, ${SERVICE_PRICING.tiers[1].pct} % de ${SERVICE_PRICING.tiers[0].upTo} à ${SERVICE_PRICING.tiers[1].upTo} €, puis ${SERVICE_PRICING.tiers[2].pct} % au-delà (minimum ${SERVICE_PRICING.commissionMin} €)`;

/** La carte peut être réservée sans débit seulement si la vente se clôture bientôt (réservation valable 7 jours). */
export const canHold = (lot: Pick<CuratedLot, 'closesAt'>) => {
  if (!lot.closesAt) return false;
  const ms = new Date(lot.closesAt).getTime() - Date.now();
  return ms > 0 && ms <= SERVICE_PRICING.holdMaxDays * 86400000;
};

export const PLATFORMS = ['Troostwijk', 'Vavato', 'Auctim', 'Surplex', 'Autre'] as const;

export const SIZE_LABELS: Record<string, string> = {
  colis: 'Colis',
  palette: 'Palette',
  volumineux: 'Volumineux',
};

export type CuratedLot = {
  id: string;
  title: string;
  description: string;
  whyGoodDeal: string;
  platform: string;
  sourceUrl?: string; // uniquement côté admin
  location: string;
  category: string;
  closesAt: string | null;
  currentBid: number | null;
  estimatedValue: number | null;
  buyerPremiumPct: number;
  logisticsEstimate: number | null;
  size: 'colis' | 'palette' | 'volumineux';
  images: string[];
  status: 'draft' | 'published';
  adminNotes?: string;
  createdAt: string;
};

export type LotRequest = {
  id: string;
  lotId: string;
  lotTitle: string;
  email: string;
  name: string;
  phone: string;
  postalCode: string;
  maxBid: number;
  message: string;
  status: 'pending' | 'accepted' | 'counter' | 'refused' | 'won' | 'lost' | 'cancelled';
  counterAmount: number | null;
  adminMessage: string;
  adminNote?: string;
  finalPrice?: number | null;
  finalTotal?: number | null;
  paymentStatus?: 'unpaid' | 'authorized' | 'paid' | 'partially_refunded' | 'refunded' | 'released';
  amountDue?: number;
  amountPaid?: number;
  refundedAmount?: number;
  lastRefund?: { amount: number; at: string };
  lastRelease?: { amount: number; at: string };
  lastCapture?: { amount: number; held: number; at: string };
  heldAmount?: number;
  releasedAmount?: number;
  createdAt: string;
};

/** Montant réglé ou réservé : nous pouvons enchérir. */
export const isPaid = (r: Pick<LotRequest, 'paymentStatus'>) =>
  r.paymentStatus === 'paid' || r.paymentStatus === 'partially_refunded' || r.paymentStatus === 'refunded' ||
  r.paymentStatus === 'authorized' || r.paymentStatus === 'released';

/** Carte réservée : rien n’est encore débité. */
export const isHeld = (r: Pick<LotRequest, 'paymentStatus'>) => r.paymentStatus === 'authorized';

export const REQUEST_STATUS: Record<LotRequest['status'], { label: string; className: string }> = {
  pending: { label: 'En cours d’étude', className: 'bg-yellow-100 text-yellow-800' },
  accepted: { label: 'Acceptée', className: 'bg-green-100 text-green-700' },
  counter: { label: 'Contre-offre', className: 'bg-blue-100 text-blue-700' },
  refused: { label: 'Refusée', className: 'bg-gray-200 text-gray-600' },
  won: { label: 'Lot remporté', className: 'bg-emerald-600 text-white' },
  lost: { label: 'Non remporté', className: 'bg-gray-200 text-gray-600' },
  cancelled: { label: 'Annulée', className: 'bg-gray-100 text-gray-400' },
};

/** Estimation du coût total pour le client, hors TVA éventuelle. */
export const estimateTotal = (maxBid: number, lot: Pick<CuratedLot, 'buyerPremiumPct' | 'logisticsEstimate'>) => {
  const bid = Math.max(0, maxBid || 0);
  const premium = Math.round(bid * (lot.buyerPremiumPct ?? 19)) / 100;
  const commission = commissionFor(bid);
  const logistics = lot.logisticsEstimate ?? 0;
  return { bid, premium, commission, logistics, total: Math.round((bid + premium + commission + logistics) * 100) / 100 };
};

export const formatEuro = (n: number) =>
  n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: n % 1 === 0 ? 0 : 2 });

export const timeLeft = (closesAt: string | null) => {
  if (!closesAt) return null;
  const ms = new Date(closesAt).getTime() - Date.now();
  if (ms <= 0) return { closed: true, label: 'Terminé', urgent: false };
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const label = d > 0 ? `${d} j ${h} h` : h > 0 ? `${h} h ${m} min` : `${m} min`;
  return { closed: false, label, urgent: ms < 86400000 };
};

const userToken = () => getAccessToken();

const call = async (path: string, init: RequestInit = {}, auth: 'anon' | 'user' = 'anon') => {
  const token = auth === 'user' ? await userToken() : publicAnonKey;
  if (!token) throw new Error('Connectez-vous pour continuer');
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erreur serveur');
  return data;
};

export const curatedLotsApi = {
  list: (): Promise<CuratedLot[]> => call('/curated-lots'),
  get: (id: string): Promise<CuratedLot> => call(`/curated-lots/${id}`),
  myRequest: (id: string): Promise<LotRequest | null> => call(`/curated-lots/${id}/my-request`, {}, 'user'),
  request: (id: string, body: { maxBid: number; name: string; phone: string; postalCode: string; message: string; source?: string }): Promise<LotRequest> =>
    call(`/curated-lots/${id}/requests`, { method: 'POST', body: JSON.stringify(body) }, 'user'),
  acceptCounter: (requestId: string): Promise<LotRequest> =>
    call(`/curated-lot-requests/${requestId}/accept-counter`, { method: 'POST' }, 'user'),
  createPayment: (requestId: string): Promise<{ clientSecret: string; amount: number; hold?: boolean }> =>
    call(`/curated-lot-requests/${requestId}/payment-intent`, { method: 'POST' }, 'user'),
  confirmPayment: (requestId: string): Promise<LotRequest> =>
    call(`/curated-lot-requests/${requestId}/confirm-payment`, { method: 'POST' }, 'user'),

  // Admin (le token de session admin est requis par le serveur)
  adminList: (): Promise<CuratedLot[]> => call('/admin/curated-lots', {}, 'user'),
  adminCreate: (lot: Partial<CuratedLot>): Promise<CuratedLot> =>
    call('/admin/curated-lots', { method: 'POST', body: JSON.stringify(lot) }, 'user'),
  adminUpdate: (id: string, lot: Partial<CuratedLot>): Promise<CuratedLot> =>
    call(`/admin/curated-lots/${id}`, { method: 'PUT', body: JSON.stringify(lot) }, 'user'),
  adminDelete: (id: string) => call(`/admin/curated-lots/${id}`, { method: 'DELETE' }, 'user'),
  adminRequests: (): Promise<LotRequest[]> => call('/admin/curated-lot-requests', {}, 'user'),
  adminUpdateRequest: (id: string, body: Partial<LotRequest> & { notify?: boolean }): Promise<LotRequest> =>
    call(`/admin/curated-lot-requests/${id}`, { method: 'PUT', body: JSON.stringify(body) }, 'user'),
};

/** Envoi d'une photo dans le stockage Supabase (même bucket que les produits). */
export const uploadLotImage = async (file: File): Promise<string> => {
  const dot = file.name.lastIndexOf('.');
  const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : 'jpg';
  const optimized = await optimizeImage(file);
  const finalExt = optimized.name.includes('.') ? optimized.name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') || ext : ext;
  const fileName = `lots/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${finalExt}`;
  const { error } = await supabase.storage.from('Products').upload(fileName, optimized);
  if (error) throw new Error(`Échec de l’envoi de ${file.name} : ${error.message}`);
  return supabase.storage.from('Products').getPublicUrl(fileName).data.publicUrl;
};
