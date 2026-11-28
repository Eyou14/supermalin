import { useEffect } from 'react';

export const SITE_URL = 'https://supermalin.fr';
const DEFAULT_TITLE = 'SuperMalin – Les bonnes affaires des liquidations européennes';
const DEFAULT_DESC =
  'SuperMalin remporte des lots aux enchères de liquidation (fins de série, surplus, faillites) et vous les revend au meilleur prix. Nouveaux arrivages chaque semaine, photos réelles, livraison offerte dès 50 €.';
const DEFAULT_IMAGE = `${SITE_URL}/og-image.png`;

export type Seo = {
  /** Titre court de la page : « | SuperMalin » est ajouté automatiquement. */
  title?: string;
  description?: string;
  image?: string;
  /** Chemin canonique ; par défaut, l'adresse courante sans paramètres. */
  path?: string;
  /** Pages privées (panier, compte, admin) : à ne pas indexer. */
  noindex?: boolean;
  jsonLd?: Record<string, unknown>;
};

const upsert = (selector: string, make: () => HTMLElement, attr: 'content' | 'href', value: string) => {
  let el = document.head.querySelector(selector) as HTMLElement | null;
  if (!el) {
    el = make();
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
};
const metaName = (name: string, value: string) =>
  upsert(`meta[name="${name}"]`, () => { const m = document.createElement('meta'); m.setAttribute('name', name); return m; }, 'content', value);
const metaProp = (prop: string, value: string) =>
  upsert(`meta[property="${prop}"]`, () => { const m = document.createElement('meta'); m.setAttribute('property', prop); return m; }, 'content', value);

/** Titre, description, partage social, URL canonique et données structurées de la page courante. */
export const useSeo = (seo: Seo) => {
  const key = JSON.stringify(seo);
  useEffect(() => {
    const title = seo.title ? `${seo.title} | SuperMalin` : DEFAULT_TITLE;
    const description = (seo.description || DEFAULT_DESC).replace(/\s+/g, ' ').trim().slice(0, 160);
    const image = seo.image || DEFAULT_IMAGE;
    const pathname = seo.path ?? window.location.pathname;
    const url = SITE_URL + (pathname === '/' ? '/' : pathname.replace(/\/$/, ''));

    document.title = title;
    metaName('description', description);
    metaName('robots', seo.noindex ? 'noindex,nofollow' : 'index,follow');
    metaProp('og:title', title);
    metaProp('og:description', description);
    metaProp('og:image', image);
    metaProp('og:url', url);
    metaName('twitter:card', 'summary_large_image');
    metaName('twitter:title', title);
    metaName('twitter:description', description);
    metaName('twitter:image', image);
    upsert('link[rel="canonical"]', () => { const l = document.createElement('link'); l.setAttribute('rel', 'canonical'); return l; }, 'href', url);

    let ld = document.getElementById('seo-jsonld');
    if (seo.jsonLd) {
      if (!ld) {
        ld = document.createElement('script');
        ld.id = 'seo-jsonld';
        ld.setAttribute('type', 'application/ld+json');
        document.head.appendChild(ld);
      }
      ld.textContent = JSON.stringify(seo.jsonLd);
    } else if (ld) {
      ld.remove();
    }

    return () => {
      document.title = DEFAULT_TITLE;
      metaName('robots', 'index,follow');
      document.getElementById('seo-jsonld')?.remove();
    };
  }, [key]);
};

/** Données structurées « Product » : permettent l'affichage du prix et de la disponibilité dans Google. */
export const productJsonLd = (p: {
  name: string; description?: string; images?: string[]; price: number; condition?: string; inStock: boolean; url: string;
}) => {
  const cond = String(p.condition || '').toLowerCase();
  const itemCondition = /neuf/.test(cond)
    ? 'https://schema.org/NewCondition'
    : /reconditionn/.test(cond)
      ? 'https://schema.org/RefurbishedCondition'
      : cond ? 'https://schema.org/UsedCondition' : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    description: p.description || undefined,
    image: p.images && p.images.length ? p.images : undefined,
    offers: {
      '@type': 'Offer',
      url: p.url,
      priceCurrency: 'EUR',
      price: Number(p.price).toFixed(2),
      availability: p.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition,
      seller: { '@type': 'Organization', name: 'SuperMalin' },
    },
  };
};

export const organizationJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'SuperMalin',
  url: SITE_URL,
  logo: `${SITE_URL}/favicon.svg`,
  email: 'contact@supermalin.fr',
  telephone: '+33977454776',
};
