import React, { useState, useEffect } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { Header } from '../components/Header';
import { Footer } from '../components/Footer';
import { AuthModal } from '../components/AuthModal';
import { ContactBubble } from '../components/ContactBubble';
import { DevTools } from '../components/DevTools';
import { DevBanner } from '../components/DevBanner';
import { Toaster } from 'sonner';
import { supabase } from '/src/utils/supabase/client';
import { projectId, publicAnonKey } from '/utils/supabase/info';
import { authHeader } from '../services/auth';
import { Product } from '../components/ProductCard';
import { Elements } from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js';

import { API_URL } from '/src/utils/api';

export interface AppContextType {
  cart: Product[];
  addToCart: (product: Product) => void;
  removeFromCart: (index: number) => void;
  clearCart: () => void;
  user: any;
  isLoggedIn: boolean;
  isAdmin: boolean;
  userProfile: any;
  walletBalance: number;
  fetchUserProfile: (userId: string) => Promise<void>;
  updateUserProfile: (updates: any) => Promise<void>;
  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  openAuth: () => void;
}

export const AppContext = React.createContext<AppContextType>({} as AppContextType);

// Chaque changement de page repart en haut (sauf lien vers une ancre, ex. /#alertes)
const ScrollToTop = () => {
  const { pathname, hash } = useLocation();
  React.useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
  }, [pathname]);
  return null;
};

export const RootLayout: React.FC = () => {
  const navigate = useNavigate();

  const [stripePromise] = useState(() => {
    return fetch(`${API_URL}/config`, {
      headers: { Authorization: `Bearer ${publicAnonKey}` },
    })
      .then((res) => res.json())
      .then((config) => {
        if (config.stripePublicKey && config.stripePublicKey !== 'pk_test_placeholder') {
          return loadStripe(config.stripePublicKey);
        }
        return null;
      })
      .catch(() => null);
  });

  const [cart, setCart] = useState<Product[]>(() => {
    try {
      const saved = localStorage.getItem('supermalin_cart');
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          Number.isFinite(Number(item.price))
      );
    } catch {
      return [];
    }
  });

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [walletBalance, setWalletBalance] = useState<number>(0);

  useEffect(() => {
    localStorage.setItem('supermalin_cart', JSON.stringify(cart));
  }, [cart]);

  const resetUserState = () => {
    setUserProfile(null);
    setWalletBalance(0);
    setIsAdmin(false);
    setCart([]);
  };

  const checkSession = async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.user?.id) {
        setUser(session.user);
        setIsLoggedIn(true);
        resetUserState();
        await fetchUserProfile(session.user.id, session.access_token);
      } else {
        setUser(null);
        setIsLoggedIn(false);
        resetUserState();
      }
    } catch (error) {
      console.error('Session check error:', error);
    }
  };

 // Le jeton est passé explicitement : appeler supabase.auth.getSession() pendant un
 // événement onAuthStateChange bloque le client Supabase et renvoie une session vide (→ 403).
 const fetchUserProfile = async (userId: string, accessToken?: string) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const authorization = accessToken ? `Bearer ${accessToken}` : await authHeader();
    const response = await fetch(`${API_URL}/profile/${userId}`, {
      headers: { Authorization: authorization },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (response.ok) {
      const data = await response.json();
      const role = data.role?.toLowerCase?.() || 'user';
      setUserProfile(data);
      setWalletBalance(Number(data.balance) || 0);
      setIsAdmin(role === 'admin');
      return;
    }

    // Accès refusé ou autre erreur : on ne tente surtout pas de recréer le profil
    if (response.status !== 404) {
      console.warn('⚠️ Profil inaccessible:', response.status);
      return;
    }

    // Ne jamais écraser un admin si le profil n'existe pas dans le KV store
    console.warn('⚠️ Profil absent du KV store, création légère sans override du rôle');
    const controller2 = new AbortController();
    const timeout2 = setTimeout(() => controller2.abort(), 4000);
    await fetch(`${API_URL}/profile/${userId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorization,
      },
      body: JSON.stringify({ userId }),
      signal: controller2.signal,
    }).finally(() => clearTimeout(timeout2));
  } catch (error) {
    clearTimeout(timeout);
    console.error('❌ Error fetching profile:', error);
    setIsAdmin(false);
  }
};


  const updateUserProfile = async (updates: any) => {
    if (!user) return;

    try {
      const safeUpdates = {
        firstName: updates.firstName ?? userProfile?.firstName ?? '',
        lastName: updates.lastName ?? userProfile?.lastName ?? '',
        name:
          updates.name ??
          [updates.firstName ?? userProfile?.firstName ?? '', updates.lastName ?? userProfile?.lastName ?? '']
            .filter(Boolean)
            .join(' ')
            .trim(),
        email: userProfile?.email || user?.email || '',
        phone: updates.phone ?? userProfile?.phone ?? '',
        street: updates.street ?? userProfile?.street ?? '',
        zipCode: updates.zipCode ?? userProfile?.zipCode ?? '',
        city: updates.city ?? userProfile?.city ?? '',
        country: updates.country ?? userProfile?.country ?? 'France',
        avatar: updates.avatar ?? userProfile?.avatar,
        addresses: updates.addresses ?? userProfile?.addresses,
      };

      const response = await fetch(`${API_URL}/profile/${user.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: await authHeader(),
        },
        body: JSON.stringify(safeUpdates),
      });

      if (response.ok) {
        const data = await response.json();
        setUserProfile(data);
        setWalletBalance(Number(data.balance) || 0);
        setIsAdmin(data.role === 'admin');
      }
    } catch (error) {
      console.error('Error updating profile:', error);
    }
  };

  useEffect(() => {
    checkSession();

    const {
      data: authListener,
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log('🔄 Auth state changed:', event, session?.user?.email);

      // Ne rien « await » sur le client Supabase dans ce callback (risque de blocage) :
      // on reporte l'appel réseau juste après l'événement, avec le jeton fourni.
      if (event === 'SIGNED_IN' && session?.user?.id) {
        setUser(session.user);
        setIsLoggedIn(true);
        resetUserState();
        const { id } = session.user;
        const token = session.access_token;
        setTimeout(() => fetchUserProfile(id, token), 0);
      } else if (event === 'SIGNED_OUT') {
        setUser(null);
        setIsLoggedIn(false);
        resetUserState();
      } else if (event === 'TOKEN_REFRESHED' && session?.user?.id) {
        const { id } = session.user;
        const token = session.access_token;
        setTimeout(() => fetchUserProfile(id, token), 0);
      }
    });

    return () => {
      authListener?.subscription.unsubscribe();
    };
  }, []);

  const addToCart = (product: Product) => {
    if (!product?.id || !product?.name || !Number.isFinite(Number(product.price))) return;
    setCart((prev) => [...prev, product]);
  };

  const removeFromCart = (index: number) => {
    setCart((prev) => prev.filter((_, i) => i !== index));
  };

  const clearCart = () => {
    setCart([]);
  };

  const toggleWishlist = (productId: string) => {
    setWishlist((prev) => {
      if (prev.includes(productId)) {
        return prev.filter((id) => id !== productId);
      }
      return [...prev, productId];
    });
  };

  const handleNavigate = (page: string) => {
    const routes: Record<string, string> = {
      home: '/',
      shop: '/boutique',
      cart: '/panier',
      checkout: '/checkout',
      profile: '/profil',
      admin: '/admin',
      cgv: '/cgv',
      mentions: '/mentions-legales',
      privacy: '/politique-confidentialite',
      returns: '/politique-retours',
      contact: '/contact',
      'nouveaux-arrivages': '/nouveaux-arrivages',
      'depot-vente': '/depot-vente',
      'lots-a-saisir': '/lots-a-saisir',
      lots: '/lots-a-saisir',
    };

    navigate(routes[page] || '/');
  };

  const contextValue: AppContextType = {
    cart,
    addToCart,
    removeFromCart,
    clearCart,
    user,
    isLoggedIn,
    isAdmin,
    userProfile,
    walletBalance,
    fetchUserProfile,
    updateUserProfile,
    wishlist,
    toggleWishlist,
    openAuth: () => setIsAuthOpen(true),
  };

  return (
    <Elements stripe={stripePromise}>
      <AppContext.Provider value={contextValue}>
        <div className="min-h-screen bg-white flex flex-col font-sans">
          <Toaster position="top-center" richColors />

          <Header
            cartCount={cart.length}
            onNavigate={handleNavigate}
            onAuthOpen={() => setIsAuthOpen(true)}
            isLoggedIn={isLoggedIn}
            isAdmin={isAdmin}
            user={user}
            profile={userProfile}
          />

          <DevBanner />
          <ScrollToTop />

          <main className="flex-1 pb-14 md:pb-0">
            <Outlet />
          </main>

          <Footer onNavigate={handleNavigate} />
          <ContactBubble />

          <AuthModal
            isOpen={isAuthOpen}
            onClose={() => setIsAuthOpen(false)}
            onSuccess={(session) => {
              const authUser = session?.user;
              if (!authUser?.id) {
                console.error('AuthModal onSuccess: session.user manquant', session);
                return;
              }

              setUser(authUser);
              setIsLoggedIn(true);
              resetUserState();
              fetchUserProfile(authUser.id);
              setIsAuthOpen(false);
            }}
          />

          <DevTools />
        </div>
      </AppContext.Provider>
    </Elements>
  );
};
