import React, { useState } from 'react';
import { CardElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { CreditCard, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { CuratedLot, LotRequest, canHold, curatedLotsApi, estimateTotal, formatEuro } from '../../services/curatedLots';
import { PriceAnchor } from './PriceAnchor';

/**
 * Dernière étape d'une demande acceptée.
 * - Vente qui se clôture bientôt : la carte est seulement RÉSERVÉE (pré-autorisation), le prélèvement n'a lieu que si le lot est gagné, au prix réel.
 * - Vente plus lointaine : paiement du maximum, remboursement automatique du surplus ou de la totalité.
 */
export const LotPayment: React.FC<{ lot: CuratedLot; request: LotRequest; onPaid: (r: LotRequest) => void }> = ({ lot, request, onPaid }) => {
  const stripe = useStripe();
  const elements = useElements();
  const [paying, setPaying] = useState(false);
  const est = estimateTotal(request.maxBid, lot);
  const hold = canHold(lot);

  const pay = async () => {
    if (!stripe || !elements) {
      toast.error('Paiement indisponible pour le moment, réessayez dans un instant.');
      return;
    }
    const card = elements.getElement(CardElement);
    if (!card) return;
    setPaying(true);
    try {
      const { clientSecret } = await curatedLotsApi.createPayment(request.id);
      const { error, paymentIntent } = await stripe.confirmCardPayment(clientSecret, {
        payment_method: { card, billing_details: { name: request.name, email: request.email } },
      });
      if (error) throw new Error(error.message || 'Carte refusée');
      if (!paymentIntent || !['succeeded', 'requires_capture'].includes(paymentIntent.status)) throw new Error('Paiement non finalisé');
      const updated = await curatedLotsApi.confirmPayment(request.id);
      onPaid(updated);
      toast.success(paymentIntent.status === 'requires_capture' ? 'Carte réservée, rien n’est débité ! Nous enchérissons pour vous.' : 'Paiement reçu ! Nous enchérissons pour vous.');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="border-2 border-green-200 bg-green-50/40 rounded-3xl p-6 space-y-4">
      <div>
        <p className="font-black text-lg text-gray-900">{hold ? 'Dernière étape : réservez votre budget' : 'Dernière étape : confirmer par le paiement'}</p>
        {hold ? (
          <p className="text-sm text-gray-600 mt-1">
            Nous réservons le montant sur votre carte, <strong>sans le débiter</strong>. Il n’est prélevé que <strong>si nous remportons le lot</strong>,
            et seulement au prix réel.
          </p>
        ) : (
          <p className="text-sm text-gray-600 mt-1">
            Nous enchérissons dès réception. Vous réglez le montant maximum ; <strong>si le lot nous échappe, vous êtes intégralement remboursé</strong>,
            et s’il part moins cher, nous vous remboursons la différence.
          </p>
        )}
      </div>

      <div className="bg-white rounded-2xl p-4">
        <p className="text-xs font-black uppercase tracking-wider text-gray-400">Votre prix maximum, tout compris, livré chez vous</p>
        <p className="text-3xl font-black text-green-700 mt-0.5">{formatEuro(est.total)}</p>
        <p className="text-xs text-gray-500 mt-0.5">C’est un plafond : si l’enchère s’arrête plus bas, vous payez moins.</p>
      </div>

      <PriceAnchor lot={lot} total={est.total} compact />

      <div className="bg-white rounded-2xl p-4 text-sm space-y-2">
        <div className="flex justify-between gap-3">
          <span className="text-gray-600">Enchère maximum</span>
          <span className="font-bold whitespace-nowrap">{formatEuro(est.bid)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-gray-600">Frais de la maison de vente ({lot.platform})<span className="block text-xs text-gray-400">Obligatoires, les mêmes si vous enchérissiez seul</span></span>
          <span className="font-bold whitespace-nowrap">{formatEuro(est.premium)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-gray-600">Service SuperMalin<span className="block text-xs text-gray-400">Recherche, enchère, suivi — dû seulement si le lot est remporté</span></span>
          <span className="font-bold whitespace-nowrap">{formatEuro(est.commission)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-gray-600">Livraison chez vous<span className="block text-xs text-gray-400">Enlèvement sur place et transport inclus</span></span>
          <span className="font-bold whitespace-nowrap">{formatEuro(est.logistics)}</span>
        </div>
        <div className="flex justify-between gap-3 pt-2 border-t border-gray-100 text-base">
          <span className="font-black">{hold ? 'Réservé sur votre carte' : 'À régler maintenant'}</span>
          <span className="font-black text-green-700 whitespace-nowrap">{formatEuro(est.total)}</span>
        </div>
      </div>

      {hold && (
        <ul className="text-sm text-gray-700 space-y-1.5">
          {[
            'Rien n’est débité tant que nous n’avons pas remporté le lot',
            'Lot perdu : la réservation est annulée, vous ne payez rien',
            'Lot remporté moins cher : seul le prix réel est prélevé',
          ].map((t) => (
            <li key={t} className="flex gap-2"><ShieldCheck size={16} className="text-green-600 shrink-0 mt-0.5" /> {t}</li>
          ))}
        </ul>
      )}

      <div className="bg-white border-2 border-gray-200 rounded-xl px-4 py-3.5">
        <CardElement options={{ hidePostalCode: true, style: { base: { fontSize: '16px' } } }} />
      </div>
      <button
        onClick={pay}
        disabled={paying || !stripe}
        className="w-full bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white py-4 rounded-xl font-black text-lg flex items-center justify-center gap-2"
      >
        {paying ? <Loader2 className="animate-spin" size={20} /> : <CreditCard size={20} />}
        {hold ? `Réserver ${formatEuro(est.total)} (sans débit)` : `Payer ${formatEuro(est.total)} et confirmer`}
      </button>
      <p className="text-xs text-gray-500 flex items-start justify-center gap-1.5"><Lock size={12} className="shrink-0 mt-0.5" /> Paiement sécurisé par Stripe. Si une TVA s’ajoute sur ce lot, nous vous prévenons avant d’enchérir.</p>
    </div>
  );
};
