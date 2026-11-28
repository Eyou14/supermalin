import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BellOff, Loader2 } from 'lucide-react';
import { projectId, publicAnonKey } from '/utils/supabase/info';
import { useSeo } from '../utils/seo';

const API_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e62e42f7`;

export const UnsubscribePage: React.FC = () => {
  useSeo({ title: 'Désinscription', noindex: true });
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState<'loading' | 'done' | 'error'>(token ? 'loading' : 'error');

  useEffect(() => {
    if (!token) return;
    fetch(`${API_URL}/alerts/unsubscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${publicAnonKey}` },
      body: JSON.stringify({ token }),
    })
      .then((res) => setState(res.ok ? 'done' : 'error'))
      .catch(() => setState('error'));
  }, [token]);

  return (
    <div className="container mx-auto px-4 py-24 flex justify-center">
      <div className="bg-white border border-gray-200 rounded-3xl p-10 max-w-md w-full text-center shadow-sm">
        {state === 'loading' ? (
          <Loader2 className="animate-spin text-orange-600 mx-auto" size={36} />
        ) : (
          <>
            <div className="w-14 h-14 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center mx-auto mb-5">
              <BellOff size={26} />
            </div>
            <h1 className="text-2xl font-black text-gray-900 mb-3">
              {state === 'done' ? 'Vous êtes désinscrit' : 'Lien invalide'}
            </h1>
            <p className="text-gray-600 mb-6">
              {state === 'done'
                ? 'Vous ne recevrez plus nos alertes. Vous pouvez vous réinscrire à tout moment depuis la page d’accueil.'
                : 'Ce lien de désinscription n’est pas reconnu. Écrivez-nous à contact@supermalin.fr, nous vous retirons de la liste.'}
            </p>
            <Link to="/" className="text-orange-600 font-bold hover:underline">Retour à l’accueil</Link>
          </>
        )}
      </div>
    </div>
  );
};
