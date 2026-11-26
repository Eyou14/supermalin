import React, { useState } from 'react';
import { CardElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { CreditCard, Loader2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { CuratedLot, LotRequest, curatedLotsApi, estimateTotal, formatEuro } from '../../services/curatedLots';

/** Paiement du montant maximum d'une demande acceptée (débit immédiat, remboursement auto ensuite). */
export const LotPayment: React.FC<{ lot: CuratedLot; request: LotRequest; onPaid: (r: LotRequest) => void }> = ({ lot, request, onPaid }) => {
  const stripe = useStripe();
  const elements = useElements();
  const [paying, setPaying] = useState(false);
  const est = estimateTotal(request.maxBid, lot);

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
      if (error) throw new Error(error.message || 'Paiement refusé');
      if (paymentIntent?.status !== 'succeeded') throw new Error('Paiement non finalisé');
      const updated = await curatedLotsApi.confirmPayment(request.id);
      onPaid(updated);
      toast.success('Paiement reçu ! Nous enchérissons pour vous.');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="border-2 border-green-200 bg-green-50/40 rounded-3xl p-6 space-y-4">
      <div>
        <p className="font-black text-lg text-gray-900">Dernière étape : confirmer par le paiement</p>
        <p className="text-sm text-gray-600 mt-1">
          Nous enchérissons dès réception. Vous réglez le montant maximum ; <strong>si le lot nous échappe, vous êtes intégralement remboursé</strong>,
          et s’il part moins cher, nous vous remboursons la différence.
        </p>
      </div>
      <div className="bg-white rounded-2xl p-4 text-sm space-y-1.5">
        <div className="flex justify-between"><span className="text-gray-600">Enchère maximum</span><span className="font-bold">{formatEuro(est.bid)}</span></div>
        <div className="flex justify-between"><span className="text-gray-600">Frais acheteur {lot.platform}</span><span className="font-bold">{formatEuro(est.premium)}</span></div>
        <div className="flex justify-between"><span className="text-gray-600">Service SuperMalin</span><span className="font-bold">{formatEuro(est.commission)}</span></div>
        <div className="flex justify-between"><span className="text-gray-600">Enlèvement & livraison</span><span className="font-bold">{formatEuro(est.logistics)}</span></div>
        <div className="flex justify-between pt-2 border-t border-gray-100 text-base"><span className="font-black">À régler maintenant</span><span className="font-black text-green-700">{formatEuro(est.total)}</span></div>
      </div>
      <div className="bg-white border-2 border-gray-200 rounded-xl px-4 py-3.5">
        <CardElement options={{ hidePostalCode: true, style: { base: { fontSize: '16px' } } }} />
      </div>
      <button
        onClick={pay}
        disabled={paying || !stripe}
        className="w-full bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white py-4 rounded-xl font-black text-lg flex items-center justify-center gap-2"
      >
        {paying ? <Loader2 className="animate-spin" size={20} /> : <CreditCard size={20} />}
        Payer {formatEuro(est.total)} et confirmer
      </button>
      <p className="text-xs text-gray-500 flex items-center justify-center gap-1.5"><Lock size={12} /> Paiement sécurisé par Stripe. Si une TVA s’ajoute sur ce lot, nous vous prévenons avant d’enchérir.</p>
    </div>
  );
};
