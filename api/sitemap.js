// Plan du site dynamique (Vercel Function) : pages fixes + produits en stock + lots à saisir publiés.
const BASE = 'https://supermalin.fr';
const REF = process.env.VITE_SUPABASE_URL ? process.env.VITE_SUPABASE_URL.replace('https://', '').replace('.supabase.co', '') : 'qjntjgilcptcxqxxycsr';
const API = `https://${REF}.supabase.co/functions/v1/make-server-e62e42f7`;
const KEY = process.env.VITE_SUPABASE_ANON_KEY || '';

const STATIC = [
  ['/', 'daily', '1.0'],
  ['/boutique', 'daily', '0.9'],
  ['/nouveaux-arrivages', 'daily', '0.8'],
  ['/lots-a-saisir', 'daily', '0.9'],
  ['/depot-vente', 'monthly', '0.5'],
  ['/contact', 'monthly', '0.4'],
  ['/cgv', 'yearly', '0.2'],
  ['/mentions-legales', 'yearly', '0.2'],
  ['/politique-confidentialite', 'yearly', '0.2'],
  ['/politique-retours', 'yearly', '0.2'],
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const get = async (path) => {
  try {
    const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${KEY}` } });
    return r.ok ? await r.json() : [];
  } catch {
    return [];
  }
};

export default async function handler(req, res) {
  const [products, lots] = await Promise.all([get('/products'), get('/curated-lots')]);
  const urls = STATIC.map(([p, f, pr]) => ({ loc: BASE + p, changefreq: f, priority: pr }));

  for (const p of Array.isArray(products) ? products : []) {
    if (!p || !p.id || p.is_active === false || Number(p.stock) === 0) continue;
    urls.push({ loc: `${BASE}/boutique/${p.id}`, lastmod: p.updated_at || p.created_at, changefreq: 'weekly', priority: '0.7' });
  }
  for (const l of Array.isArray(lots) ? lots : []) {
    if (!l || !l.id) continue;
    urls.push({ loc: `${BASE}/lots-a-saisir/${l.id}`, lastmod: l.createdAt, changefreq: 'daily', priority: '0.8' });
  }

  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString().slice(0, 10)}</lastmod>` : ''}<changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`)
    .join('\n')}\n</urlset>\n`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
  res.status(200).send(body);
}
