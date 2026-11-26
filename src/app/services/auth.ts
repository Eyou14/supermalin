import { supabase } from '../../utils/supabase/client';
import { publicAnonKey } from '/utils/supabase/info';

/** Jeton de la session connectée (à envoyer au serveur pour toute donnée personnelle). */
export const getAccessToken = async (): Promise<string | null> => {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
};

/** En-tête Authorization : session si connecté, sinon clé publique. */
export const authHeader = async (): Promise<string> => `Bearer ${(await getAccessToken()) || publicAnonKey}`;
