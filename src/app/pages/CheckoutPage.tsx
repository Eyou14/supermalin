import React, { useState, useContext, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { AppContext } from '../layouts/RootLayout';
import { CheckoutTunnel } from '../components/CheckoutTunnel';
import { projectId, publicAnonKey } from '/utils/supabase/info';
import { authHeader } from '../services/auth';
import { toast } from 'sonner';
import confetti from 'canvas-confetti';

import { API_URL } from '/src/utils/api';
import { useSeo } from '../utils/seo';

export const CheckoutPage: React.FC = () => {
  useSeo({ title: 'Paiement', noindex: true });
  const navigate = useNavigate();
  const { cart, clearCart, user, userProfile, walletBalance, fetchUserProfile, openAuth } = useContext(AppContext);

  useEffect(() => {
    // Redirect to login if user is not authenticated
    if (!user) {
      toast.error("Veuillez vous connecter pour passer commande");
      openAuth();
      navigate('/boutique');
    }
  }, [user, navigate, openAuth]);

  // Ensure cartTotal is always a valid number
  const cartTotal = cart?.reduce((sum, item) => sum + (Number(item.price) || 0), 0) || 0;

  const finalizeCheckout = async (
    usedWallet: boolean,
    shippingMethod: string,
    shippingCost: number,
    payment?: { paymentIntentId?: string | null; promoCode?: string | null; address?: { address: string; postalCode: string; city: string } }
  ) => {
    try {
      // Le serveur vérifie le paiement auprès de Stripe et recalcule tous les montants
      const orderData = {
        items: cart.map((p) => p.id),
        useWallet: usedWallet,
        shippingMethod,
        promoCode: payment?.promoCode || null,
        paymentIntentId: payment?.paymentIntentId || null,
        shippingInfo: {
          name: user?.user_metadata?.name || userProfile?.name || 'Client',
          ...(payment?.address || {}),
        },
      };

      const response = await fetch(`${API_URL}/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': await authHeader(),
        },
        body: JSON.stringify(orderData)
      });

      if (response.ok) {
        const order = await response.json();

        // NOTE: La déduction du wallet est gérée côté serveur dans l'edge function (/orders)
        // Ne pas déduire ici pour éviter le double débit.

        clearCart();
        
        // Refresh user profile to update wallet balance
        if (user?.id) {
          await fetchUserProfile(user.id);
        }
        
        toast.success("Commande validée et enregistrée !");
        confetti({
          particleCount: 150,
          spread: 70,
          origin: { y: 0.6 },
          colors: ['#f97316', '#fb923c', '#ffffff', '#0055A4']
        });
        
        // Redirect to orders history
        setTimeout(() => {
          navigate('/profil', { replace: true });
        }, 3000);
      } else {
        const error = await response.json();
        console.error('❌ Erreur création commande:', error);
        toast.error(`Erreur: ${error.error || 'Impossible de créer la commande'}`);
      }
    } catch (e) {
      console.error("Checkout error:", e);
      toast.error("Erreur lors de l'enregistrement de la commande");
    }
  };

  if (!cart || cart.length === 0) {
    return (
      <div className="container mx-auto px-4 py-12 text-center">
        <h1 className="text-3xl font-black mb-4">Votre panier est vide</h1>
        <button
          onClick={() => navigate('/boutique')}
          className="bg-orange-600 text-white px-6 py-3 rounded-xl font-bold hover:bg-orange-700 transition-all"
        >
          Découvrir la boutique
        </button>
      </div>
    );
  }

  return (
    <CheckoutTunnel 
      cart={cart}
      total={cartTotal}
      walletBalance={walletBalance}
      profile={{
        userId: user?.id,
        name: user?.user_metadata?.name || userProfile?.name || 'Client',
        email: user?.email || userProfile?.email || '',
        street: userProfile?.street || '',
        zipCode: userProfile?.zipCode || '',
        city: userProfile?.city || '',
      }}
      onBack={() => navigate('/panier')}
      onComplete={finalizeCheckout}
    />
  );
};
