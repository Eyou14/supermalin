import { projectId, publicAnonKey } from '/utils/supabase/info';
import { supabase } from '../../utils/supabase/client';

export const API_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e62e42f7`;

/** Tarifs du service « Lots à saisir » — à ajuster ici, ils sont repris partout sur le site. */
export const SERVICE_PRICING = {
  commissionPct: 10, // commission SuperMalin sur le prix d'adjudication
  commissionMin: 49, // minimum par lot, en euros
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
  paymentStatus?: 'unpaid' | 'paid' | 'partially_refunded' | 'refunded';
  amountDue?: number;
  amountPaid?: number;
  refundedAmount?: number;
  lastRefund?: { amount: number; at: string };
  createdAt: string;
};

export const isPaid = (r: Pick<LotRequest, 'paymentStatus'>) =>
  r.paymentStatus === 'paid' || r.paymentStatus === 'partially_refunded' || r.paymentStatus === 'refunded';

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
  const commission = bid > 0 ? Math.max(SERVICE_PRICING.commissionMin, Math.round(bid * SERVICE_PRICING.commissionPct) / 100) : 0;
  const logistics = lot.logisticsEstimate ?? 0;
  return { bid, premium, commission, logistics, total: bid + premium + commission + logistics };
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

const userToken = async () => {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
};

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
  request: (id: string, body: { maxBid: number; name: string; phone: string; postalCode: string; message: string }): Promise<LotRequest> =>
    call(`/curated-lots/${id}/requests`, { method: 'POST', body: JSON.stringify(body) }, 'user'),
  acceptCounter: (requestId: string): Promise<LotRequest> =>
    call(`/curated-lot-requests/${requestId}/accept-counter`, { method: 'POST' }, 'user'),
  createPayment: (requestId: string): Promise<{ clientSecret: string; amount: number }> =>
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
  const fileName = `lots/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from('Products').upload(fileName, file);
  if (error) throw new Error(`Échec de l’envoi de ${file.name} : ${error.message}`);
  return supabase.storage.from('Products').getPublicUrl(fileName).data.publicUrl;
};
