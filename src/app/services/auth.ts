import { supabase } from '../../utils/supabase/client';
import { publicAnonKey } from '/utils/supabase/info';

/**
 * Dernier jeton de session connu, tenu à jour par les événements Supabase.
 * On évite ainsi d'appeler supabase.auth.getSession() au mauvais moment
 * (pendant un événement d'authentification, il peut renvoyer une session vide).
 */
let currentToken: string | null = null;

supabase.auth.onAuthStateChange((_event, session) => {
  // Callback synchrone : aucun appel au client Supabase ici
  currentToken = session?.access_token ?? null;
});

/** Jeton de la session connectée (à envoyer au serveur pour toute donnée personnelle). */
export const getAccessToken = async (): Promise<string | null> => {
  if (currentToken) return currentToken;
  const { data } = await supabase.auth.getSession();
  currentToken = data.session?.access_token ?? null;
  return currentToken;
};

/** En-tête Authorization : session si connecté, sinon clé publique. */
export const authHeader = async (): Promise<string> => `Bearer ${(await getAccessToken()) || publicAnonKey}`;
