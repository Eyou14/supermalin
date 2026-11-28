/**
 * Mémorise d'où vient un visiteur (premier contact) : ?utm_source=colis&utm_medium=carte, ?ref=…
 * La valeur est ensuite jointe aux inscriptions aux alertes et aux demandes d'enchère.
 */
const KEY = 'sm_source';

const capture = () => {
  try {
    const q = new URLSearchParams(window.location.search);
    const src = q.get('utm_source') || q.get('ref');
    if (!src) return;
    if (localStorage.getItem(KEY)) return; // on garde la première source
    const medium = q.get('utm_medium');
    const campaign = q.get('utm_campaign');
    localStorage.setItem(KEY, [src, medium, campaign].filter(Boolean).join('/').slice(0, 80));
  } catch { /* stockage indisponible : sans conséquence */ }
};
if (typeof window !== 'undefined') capture();

export const getSource = (): string => {
  try { return localStorage.getItem(KEY) || ''; } catch { return ''; }
};
