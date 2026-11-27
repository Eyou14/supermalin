/** Outils d'affichage du catalogue, partagés par toutes les pages. */

export const CATEGORIES = [
  { name: 'Téléphonie', slug: 'telephonie', icon: '📱' },
  { name: 'Informatique', slug: 'informatique', icon: '💻' },
  { name: 'Audio / Vidéo', slug: 'audio-video', icon: '🎧' },
  { name: 'Gaming', slug: 'gaming', icon: '🎮' },
  { name: 'Maison', slug: 'maison', icon: '🏠' },
  { name: 'Cuisine', slug: 'cuisine', icon: '🍳' },
  { name: 'Vêtements', slug: 'vetements', icon: '👕' },
  { name: 'Cosmétiques', slug: 'cosmetiques', icon: '💄' },
  { name: 'Accessoires', slug: 'accessoires', icon: '⌚' },
  { name: 'Divers Arrivages', slug: 'divers', icon: '📦' },
];

const normalize = (s: string) =>
  String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** « telephonie », « Téléphonie », « TELEPHONIE » → même catégorie. */
export const sameCategory = (a: string, b: string) => {
  const na = normalize(a);
  const nb = normalize(b);
  if (na === nb) return true;
  const cat = CATEGORIES.find((c) => c.slug === na || normalize(c.name) === na);
  return !!cat && (cat.slug === nb || normalize(cat.name) === nb);
};

export const categoryLabel = (value: string) =>
  CATEGORIES.find((c) => sameCategory(c.slug, value))?.name || value || '';

/** Catégories qui contiennent au moins un produit en stock. */
export const nonEmptyCategories = (products: { category?: string; stock?: number }[]) =>
  CATEGORIES.filter((c) => products.some((p) => Number(p.stock) > 0 && sameCategory(c.slug, p.category || '')));

/** 129 → « 129 € » ; 15.9 → « 15,90 € ». */
export const formatPrice = (n: number | null | undefined) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('fr-FR', {
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: 2,
  }) + ' €';
};

export const isOutOfStock = (p: { stock?: number | null }) => !(Number(p.stock) > 0);

/** Le badge « Nouveau » ne dure que 14 jours après la mise en ligne. */
export const NEW_ARRIVAL_DAYS = 14;
export const isFreshArrival = (p: { is_new_arrival?: boolean; created_at?: string; createdAt?: string }) => {
  if (!p.is_new_arrival) return false;
  const created = new Date(p.created_at || p.createdAt || 0).getTime();
  return created > 0 && Date.now() - created < NEW_ARRIVAL_DAYS * 86400000;
};

/** Tri : produits disponibles d'abord, ruptures à la fin (ordre conservé sinon). */
export const inStockFirst = <T extends { stock?: number | null }>(list: T[]) =>
  [...list].sort((a, b) => Number(isOutOfStock(a)) - Number(isOutOfStock(b)));
