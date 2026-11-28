import { Hono } from "npm:hono";
import type { Context, Next } from "npm:hono";
import { cors } from "npm:hono/cors";
import { Resend } from "npm:resend";
import { createClient } from "npm:@supabase/supabase-js";
import * as kv from "./kv_store.ts";
import Stripe from "npm:stripe";

// Initialize the Hono app
const app = new Hono();

// IMPORTANT: CORS must be the first middleware
app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-Client-Info', 'Apikey'],
  maxAge: 600,
}));

// Initialize services with environment variables
const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY") || "";
const STRIPE_WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET") || "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const resend = new Resend(RESEND_API_KEY);

// Lazy Stripe initialization — évite le crash au démarrage si la clé est absente
let _stripe: Stripe | null = null;
const getStripe = (): Stripe => {
  if (!_stripe) {
    if (!STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY is not configured");
    _stripe = new Stripe(STRIPE_SECRET_KEY, { apiVersion: "2023-10-16" });
  }
  return _stripe;
};

const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const supabase = createClient(supabaseUrl, supabaseServiceKey);

// ── Middleware d'authentification admin ────────────────────────────────────────
// Vérifie le JWT Supabase ET que le profil en base a role = 'admin'
const requireAdmin = async (c: Context, next: Next) => {
  const authHeader = c.req.header("Authorization");
  const token = authHeader?.replace("Bearer ", "").trim();

  if (!token) {
    return c.json({ error: "Unauthorized: missing token" }, 401);
  }

  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) {
      return c.json({ error: "Unauthorized: invalid token" }, 401);
    }

    // Double vérification côté base de données (role stocké dans kv_store)
    const profile = await kv.get(`profile:${user.id}`);
    if (!profile || profile.role !== 'admin') {
      return c.json({ error: "Forbidden: admin access required" }, 403);
    }

    await next();
  } catch (e) {
    return c.json({ error: "Authentication error" }, 401);
  }
};

// Autorise l'utilisateur à lire SES données (userId), ou un admin à tout lire
const isSelfOrAdmin = async (c: Context, userId?: string | null): Promise<boolean> => {
  const token = c.req.header("Authorization")?.replace("Bearer ", "").trim();
  if (!token) return false;
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return false;
  if (userId && user.id === userId) return true;
  const profile = await kv.get(`profile:${user.id}`);
  return profile?.role === 'admin';
};

const BUCKET_NAME = 'make-e62e42f7';

const normalizeString = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const buildSafeProfile = (
  userId: string,
  existing: any = {},
  updates: any = {},
  fallbackEmail?: string | null
) => {
  const firstName = normalizeString(updates.firstName) ?? normalizeString(existing.firstName);
  const lastName = normalizeString(updates.lastName) ?? normalizeString(existing.lastName);

  const fallbackName = [firstName, lastName].filter(Boolean).join(' ').trim();

  const computedName =
    normalizeString(updates.name) ??
    normalizeString(existing.name) ??
    (fallbackName || null);

  return {
    userId,
    email: normalizeString(existing.email) ?? normalizeString(updates.email) ?? fallbackEmail ?? null,
    firstName,
    lastName,
    name: computedName,
    phone: normalizeString(updates.phone) ?? normalizeString(existing.phone),
    street: normalizeString(updates.street) ?? normalizeString(existing.street),
    zipCode: normalizeString(updates.zipCode) ?? normalizeString(existing.zipCode),
    city: normalizeString(updates.city) ?? normalizeString(existing.city),
    country: normalizeString(updates.country) ?? normalizeString(existing.country) ?? 'France',
    avatar: updates.avatar ?? existing.avatar ?? null,
    addresses: Array.isArray(updates.addresses)
      ? updates.addresses
      : Array.isArray(existing.addresses)
      ? existing.addresses
      : [],
    balance: Number(existing.balance) || 0,
    role: normalizeString(updates.role) ?? normalizeString(existing.role) ?? 'user',
    createdAt: existing.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
};

// Route handlers
const setupRoutes = (router: Hono) => {
  // Health check
  router.get("/health", (c) => {
    return c.json({ 
      status: "ok", 
      timestamp: new Date().toISOString(),
      service: "SuperMalin API"
    });
  });

  // Config
  router.get("/config", (c) => {
    return c.json({
      stripePublicKey: Deno.env.get("STRIPE_PUBLIC_KEY") || "pk_test_placeholder"
    });
  });

  // Helper: map Supabase row to frontend Product shape.
  // `auction` (optionnel) est la ligne de la table auctions liée à ce produit,
  // utilisée pour reconstituer les champs legacy attendus par le front (auctionEnd, currentBid, bidCount).
  const toProduct = (row: any, auction?: any) => {
    const base = {
      ...row,
      name: row.title,
      originalPrice: row.original_price ?? undefined,
      image: row.image_url ?? undefined,
    };
    if (row.type === 'auction' && auction) {
      return {
        ...base,
        auctionId: auction.id,
        auctionEnd: auction.ends_at,
        currentBid: Number(auction.current_price),
        bidCount: auction.bid_count,
        auctionStatus: auction.status,
        minIncrement: Number(auction.min_increment),
        buyNowPrice: auction.buy_now_price !== null && auction.buy_now_price !== undefined ? Number(auction.buy_now_price) : null,
      };
    }
    return base;
  };

  // Helper: récupère les enchères liées à une liste de produits, indexées par product_id
  const fetchAuctionsByProduct = async (productIds: string[]): Promise<Record<string, any>> => {
    if (productIds.length === 0) return {};
    const { data, error } = await supabase.from('auctions').select('*').in('product_id', productIds);
    if (error || !data) return {};
    const map: Record<string, any> = {};
    for (const a of data) map[a.product_id] = a;
    return map;
  };

  // Products
  router.get("/products", async (c) => {
    try {
      await supabase.rpc('close_expired_auctions').then(null, () => {});
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      const auctionMap = await fetchAuctionsByProduct((data || []).map((p: any) => p.id));
      return c.json((data || []).map((p: any) => toProduct(p, auctionMap[p.id])));
    } catch (e) {
      console.error("Error fetching products:", e);
      return c.json([]);
    }
  });

  // Search products
  router.get("/products/search", async (c) => {
    try {
      const query = c.req.query('q') || '';
      if (!query) return c.json([]);
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .or(`title.ilike.%${query}%,description.ilike.%${query}%,category.ilike.%${query}%`)
        .eq('is_active', true);
      if (error) throw error;
      const auctionMap = await fetchAuctionsByProduct((data || []).map((p: any) => p.id));
      return c.json((data || []).map((p: any) => toProduct(p, auctionMap[p.id])));
    } catch (e) {
      console.error("Search error:", e);
      return c.json([]);
    }
  });

  router.post("/products", requireAdmin, async (c) => {
    try {
      const p = await c.req.json();
      const id = p.id || crypto.randomUUID();
      const slugify = (s: string) => s.toLowerCase()
        .replace(/[àáâãäå]/g,'a').replace(/[èéêë]/g,'e')
        .replace(/[ìíîï]/g,'i').replace(/[òóôõö]/g,'o')
        .replace(/[ùúûü]/g,'u').replace(/[ç]/g,'c')
        .replace(/[^a-z0-9]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,80);
      const row = {
        id,
        title:          p.title || p.name,
        slug:           p.slug  || slugify(p.title || p.name || id),
        description:    p.description   || '',
        category:       p.category,
        brand:          p.brand         || '',
        condition:      p.condition,
        price:          p.price,
        original_price: p.originalPrice ?? p.original_price ?? null,
        stock:          p.stock         ?? 0,
        type:           p.type === 'auction' ? 'auction' : 'direct',
        is_active:      p.is_active     ?? true,
        is_new_arrival: p.is_new_arrival ?? false,
        is_featured:    p.is_featured   ?? false,
        image_url:      p.image_url     || p.image || null,
        images:         p.images        || [],
        tags:           Array.isArray(p.tags) ? p.tags : [],
        sku:            p.sku           || null,
      };
      const { data, error } = await supabase.from('products').insert(row).select().single();
      if (error) throw error;
      return c.json(toProduct(data));
    } catch (e) {
      return c.json({ error: (e as any).message }, 400);
    }
  });

  router.put("/products/:id", requireAdmin, async (c) => {
    const id = c.req.param('id');
    const updates = await c.req.json();
    const patch: any = { updated_at: new Date().toISOString() };
    if (updates.title  || updates.name)       patch.title          = updates.title || updates.name;
    if (updates.description  !== undefined)   patch.description    = updates.description;
    if (updates.category)                     patch.category       = updates.category;
    if (updates.price        !== undefined)   patch.price          = updates.price;
    if (updates.original_price !== undefined) patch.original_price = updates.original_price;
    if (updates.originalPrice  !== undefined) patch.original_price = updates.originalPrice;
    if (updates.stock        !== undefined)   patch.stock          = updates.stock;
    if (updates.condition)                    patch.condition      = updates.condition;
    if (updates.type === 'direct' || updates.type === 'auction') patch.type = updates.type;
    if (updates.is_active    !== undefined)   patch.is_active      = updates.is_active;
    if (updates.is_featured  !== undefined)   patch.is_featured    = updates.is_featured;
    if (updates.is_new_arrival !== undefined) patch.is_new_arrival = updates.is_new_arrival;
    if (updates.image_url || updates.image)   patch.image_url      = updates.image_url || updates.image;
    if (updates.images)                       patch.images         = updates.images;
    if (updates.sku)                          patch.sku            = updates.sku;
    if (updates.tags !== undefined)           patch.tags           = Array.isArray(updates.tags) ? updates.tags : [];
    const { data, error } = await supabase.from('products').update(patch).eq('id', id).select().single();
    if (error) return c.json({ error: error.message }, 404);
    return c.json(toProduct(data));
  });

  router.delete("/products/:id", requireAdmin, async (c) => {
    const id = c.req.param('id');
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (error) return c.json({ error: error.message }, 500);
    return c.json({ success: true });
  });

  // Actions groupées sur le catalogue (admin) : suppression ou modification de plusieurs produits
  router.post("/admin/products/bulk", async (c) => {
    try {
      const { ids, action, changes = {} } = await c.req.json();
      const list: string[] = Array.isArray(ids) ? ids.filter((x: unknown) => typeof x === "string").slice(0, 1000) : [];
      if (list.length === 0) return c.json({ error: "Aucun produit sélectionné" }, 400);

      if (action === "delete") {
        const { error } = await supabase.from("products").delete().in("id", list);
        if (error) throw error;
        return c.json({ success: true, deleted: list.length });
      }
      if (action !== "update") return c.json({ error: "Action inconnue" }, 400);

      // Champs identiques pour tous les produits
      const common: any = { updated_at: new Date().toISOString() };
      if (typeof changes.category === "string" && changes.category) common.category = changes.category;
      if (typeof changes.condition === "string" && changes.condition) common.condition = changes.condition;
      if (typeof changes.is_new_arrival === "boolean") common.is_new_arrival = changes.is_new_arrival;
      if (typeof changes.is_featured === "boolean") common.is_featured = changes.is_featured;
      if (typeof changes.is_active === "boolean") common.is_active = changes.is_active;
      if (Number.isFinite(Number(changes.stock)) && changes.stock !== null && changes.stock !== "") {
        common.stock = Math.max(0, Math.round(Number(changes.stock)));
        if (changes.is_active === undefined) common.is_active = common.stock > 0;
      }

      const needsPerRow = changes.price || changes.addTag || changes.removeTag || changes.originalPriceFromCurrent;
      if (!needsPerRow) {
        const { error } = await supabase.from("products").update(common).in("id", list);
        if (error) throw error;
        return c.json({ success: true, updated: list.length });
      }

      // Champs calculés produit par produit (prix, tags)
      const { data: rows, error } = await supabase.from("products").select("id, price, tags, original_price").in("id", list);
      if (error) throw error;
      let updated = 0;
      for (const row of rows || []) {
        const patch: any = { ...common };
        const current = Number(row.price) || 0;
        if (changes.price) {
          const v = Number(changes.price.value);
          if (Number.isFinite(v)) {
            let next = current;
            if (changes.price.mode === "set") next = v;
            else if (changes.price.mode === "percent") next = current * (1 + v / 100);
            else if (changes.price.mode === "amount") next = current + v;
            next = Math.max(0.5, Math.round(next * 100) / 100);
            if (changes.originalPriceFromCurrent && next < current && !row.original_price) patch.original_price = current;
            patch.price = next;
          }
        }
        let tags: string[] = Array.isArray(row.tags) ? [...row.tags] : [];
        if (typeof changes.addTag === "string" && changes.addTag.trim() && !tags.includes(changes.addTag.trim())) tags.push(changes.addTag.trim().slice(0, 40));
        if (typeof changes.removeTag === "string" && changes.removeTag.trim()) tags = tags.filter((t) => t !== changes.removeTag.trim());
        if (changes.addTag || changes.removeTag) patch.tags = tags;
        const { error: upErr } = await supabase.from("products").update(patch).eq("id", row.id);
        if (!upErr) updated++;
      }
      return c.json({ success: true, updated });
    } catch (e: any) {
      console.error("Bulk products error:", e);
      return c.json({ error: e.message || "Action groupée impossible" }, 500);
    }
  });

  // ── Enchères ─────────────────────────────────────────────────────────────

  const toAuctionView = (a: any, product?: any) => ({
    id: a.id,
    productId: a.product_id,
    startPrice: Number(a.start_price),
    currentPrice: Number(a.current_price),
    minIncrement: Number(a.min_increment),
    reservePrice: a.reserve_price !== null && a.reserve_price !== undefined ? Number(a.reserve_price) : null,
    buyNowPrice: a.buy_now_price !== null && a.buy_now_price !== undefined ? Number(a.buy_now_price) : null,
    startsAt: a.starts_at,
    endsAt: a.ends_at,
    status: a.status,
    bidCount: a.bid_count,
    winnerId: a.winner_id ?? null,
    product: product ? toProduct(product, a) : undefined,
  });

  // Prévient par email l'ancien meneur d'une enchère qu'il vient d'être dépassé.
  const notifyOutbidUser = async (outbidUserId: string, auctionRow: any) => {
    const { data: userData } = await supabase.auth.admin.getUserById(outbidUserId);
    const email = userData?.user?.email;
    if (!email) return;

    const { data: productRow } = await supabase
      .from('products')
      .select('title')
      .eq('id', auctionRow.product_id)
      .single();
    const productTitle = productRow?.title || 'un article';

    await resend.emails.send({
      from: 'SuperMalin <noreply@supermalin.fr>',
      to: [email],
      subject: `Vous avez été surenchéri sur ${productTitle}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: linear-gradient(135deg, #f97316, #fb923c); padding: 24px; border-radius: 12px 12px 0 0;">
            <h2 style="color: white; margin: 0;">⏱️ Quelqu'un vient de surenchérir</h2>
          </div>
          <div style="background: #fff; padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
            <p>Vous n'êtes plus en tête sur <strong>${productTitle}</strong>.</p>
            <p>Nouveau prix actuel : <strong style="color: #f97316; font-size: 20px;">${Number(auctionRow.current_price).toFixed(2)}€</strong></p>
            <p style="color: #6b7280; font-size: 14px;">Reconnectez-vous vite pour reprendre l'avantage avant la fin de l'enchère.</p>
          </div>
        </div>
      `,
    });
  };

  // Liste des enchères (public) — clôture d'abord les enchères expirées
  router.get("/auctions", async (c) => {
    try {
      await supabase.rpc('close_expired_auctions').then(null, () => {});
      const status = c.req.query('status');
      let query = supabase.from('auctions').select('*, products(*)').order('ends_at', { ascending: true });
      if (status) query = query.eq('status', status);
      const { data, error } = await query;
      if (error) throw error;
      return c.json((data || []).map((a: any) => toAuctionView(a, a.products)));
    } catch (e) {
      console.error("Error fetching auctions:", e);
      return c.json([]);
    }
  });

  // Détail d'une enchère (public)
  router.get("/auctions/:id", async (c) => {
    try {
      await supabase.rpc('close_expired_auctions').then(null, () => {});
      const id = c.req.param('id');
      const { data, error } = await supabase.from('auctions').select('*, products(*)').eq('id', id).single();
      if (error || !data) return c.json({ error: "Enchère introuvable" }, 404);
      return c.json(toAuctionView(data, data.products));
    } catch (e) {
      return c.json({ error: (e as any).message }, 500);
    }
  });

  // Historique des offres (public, pseudonymisé)
  router.get("/auctions/:id/bids", async (c) => {
    try {
      const id = c.req.param('id');
      const { data, error } = await supabase
        .from('auction_bids')
        .select('id, amount, created_at, user_id')
        .eq('auction_id', id)
        .order('amount', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(20);
      if (error) throw error;
      const bids = (data || []).map((b: any, i: number) => ({
        id: b.id,
        amount: Number(b.amount),
        createdAt: b.created_at,
        bidder: `Enchérisseur ${String(b.user_id).slice(0, 4).toUpperCase()}***`,
        isLeader: i === 0,
      }));
      return c.json(bids);
    } catch (e) {
      console.error("Error fetching bids:", e);
      return c.json([]);
    }
  });

  // Poser une enchère — nécessite un utilisateur connecté (JWT dans Authorization)
  router.post("/auctions/:id/bids", async (c) => {
    const authHeader = c.req.header("Authorization");
    const token = authHeader?.replace("Bearer ", "").trim();
    if (!token) return c.json({ error: "Connectez-vous pour enchérir." }, 401);

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return c.json({ error: "Session invalide, reconnectez-vous." }, 401);

    try {
      const id = c.req.param('id');
      const { amount } = await c.req.json();
      const numericAmount = Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return c.json({ error: "Montant invalide." }, 400);
      }

      // On note qui était en tête AVANT cette mise, pour pouvoir le prévenir par email
      // s'il se fait doubler.
      const { data: previousLeadBid } = await supabase
        .from('auction_bids')
        .select('user_id, amount')
        .eq('auction_id', id)
        .order('amount', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const { data, error } = await supabase.rpc('place_bid', {
        p_auction_id: id,
        p_user_id: user.id,
        p_amount: numericAmount,
      });

      if (error) {
        const code = (error.message || '').match(/AUCTION_NOT_FOUND|AUCTION_NOT_ACTIVE|AUCTION_ENDED|BID_TOO_LOW/)?.[0];
        const messages: Record<string, string> = {
          AUCTION_NOT_FOUND: "Cette enchère n'existe pas.",
          AUCTION_NOT_ACTIVE: "Cette enchère n'est plus active.",
          AUCTION_ENDED: "Cette enchère est terminée.",
          BID_TOO_LOW: "Votre offre doit être supérieure au prix actuel + l'incrément minimum.",
        };
        return c.json({ error: code ? messages[code] : "Impossible de placer cette enchère." }, 400);
      }

      // Alerte de surenchère — best effort, ne doit jamais faire échouer la mise elle-même.
      if (previousLeadBid && previousLeadBid.user_id !== user.id && RESEND_API_KEY) {
        notifyOutbidUser(previousLeadBid.user_id, data).catch((e) =>
          console.error("Outbid email error:", e)
        );
      }

      return c.json(toAuctionView(data));
    } catch (e) {
      console.error("Error placing bid:", e);
      return c.json({ error: "Erreur serveur lors de la pose de l'enchère." }, 500);
    }
  });

  // ── Admin : gestion des enchères (protégé par requireAdmin sur /admin/*) ───

  router.post("/admin/auctions", async (c) => {
    try {
      const body = await c.req.json();
      const { productId, startPrice, minIncrement, reservePrice, endsAt, buyNowPrice } = body;
      if (!productId || !startPrice || !endsAt) {
        return c.json({ error: "productId, startPrice et endsAt sont obligatoires." }, 400);
      }

      // Le produit doit être marqué comme type "auction"
      await supabase.from('products').update({ type: 'auction' }).eq('id', productId);

      // Prix d'achat immédiat : entièrement optionnel, à la discrétion de l'admin.
      // Si non fourni, aucune valeur par défaut n'est calculée — l'achat immédiat
      // est simplement désactivé sur cette enchère (buy_now_price = null).
      const resolvedBuyNowPrice = buyNowPrice ? Number(buyNowPrice) : null;

      const { data, error } = await supabase
        .from('auctions')
        .insert({
          product_id: productId,
          start_price: startPrice,
          current_price: startPrice,
          min_increment: minIncrement || 1,
          reserve_price: reservePrice || null,
          buy_now_price: resolvedBuyNowPrice,
          ends_at: endsAt,
          status: 'active',
        })
        .select()
        .single();

      if (error) throw error;
      return c.json(toAuctionView(data));
    } catch (e) {
      return c.json({ error: (e as any).message }, 400);
    }
  });

  router.put("/admin/auctions/:id", async (c) => {
    try {
      const id = c.req.param('id');
      const updates = await c.req.json();
      const patch: any = { updated_at: new Date().toISOString() };
      if (updates.endsAt)                        patch.ends_at       = updates.endsAt;
      if (updates.status)                         patch.status        = updates.status;
      if (updates.minIncrement !== undefined)     patch.min_increment = updates.minIncrement;
      if (updates.reservePrice !== undefined)     patch.reserve_price = updates.reservePrice;
      if (updates.buyNowPrice !== undefined)      patch.buy_now_price = updates.buyNowPrice;

      const { data, error } = await supabase.from('auctions').update(patch).eq('id', id).select().single();
      if (error) return c.json({ error: error.message }, 404);
      return c.json(toAuctionView(data));
    } catch (e) {
      return c.json({ error: (e as any).message }, 400);
    }
  });

  // Profile
  router.get("/profile/:id", async (c) => {
  try {
    const id = c.req.param('id');
    if (!(await isSelfOrAdmin(c, id))) return c.json({ error: "Accès refusé" }, 403);
    const profile = await kv.get(`profile:${id}`);

    if (profile) {
      return c.json(profile);
    }

    return c.json({
      userId: id,
      email: null,
      firstName: null,
      lastName: null,
      name: null,
      phone: null,
      street: null,
      zipCode: null,
      city: null,
      country: 'France',
      avatar: null,
      addresses: [],
      balance: 0,
      role: 'user',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  } catch (e) {
    console.error("Error fetching profile:", e);
    return c.json({ error: e.message }, 500);
  }
});

  router.put("/profile/:id", async (c) => {
  try {
    const id = c.req.param('id');
    if (!(await isSelfOrAdmin(c, id))) return c.json({ error: "Accès refusé" }, 403);
    const updates = await c.req.json();
    const existing = (await kv.get(`profile:${id}`)) || {};

    // Le rôle ne peut être modifié que par un admin (jamais par l'utilisateur lui-même)
    const token = c.req.header("Authorization")?.replace("Bearer ", "").trim() || "";
    const { data: { user: caller } } = await supabase.auth.getUser(token);
    const callerProfile = caller ? await kv.get(`profile:${caller.id}`) : null;
    if (callerProfile?.role !== 'admin') delete updates.role;
    delete updates.balance;

    const safeProfile = buildSafeProfile(id, existing, updates);

    await kv.set(`profile:${id}`, safeProfile);
    return c.json(safeProfile);
  } catch (e) {
    console.error("Error updating profile:", e);
    return c.json({ error: e.message }, 400);
  }
});

  // Upload avatar
  router.post("/profile/:userId/avatar", async (c) => {
    try {
      const userId = c.req.param('userId');
      if (!(await isSelfOrAdmin(c, userId))) return c.json({ error: "Accès refusé" }, 403);
      const formData = await c.req.formData();
      const file = formData.get('file') as File;
      
      if (!file) {
        return c.json({ error: 'No file provided' }, 400);
      }

      // Ensure bucket exists
      const { data: buckets } = await supabase.storage.listBuckets();
      const bucketExists = buckets?.some(bucket => bucket.name === BUCKET_NAME);
      
      if (!bucketExists) {
        await supabase.storage.createBucket(BUCKET_NAME, {
          public: false,
          fileSizeLimit: 5242880 // 5MB
        });
      }

      // Generate unique filename
      const fileExt = file.name.split('.').pop();
      const fileName = `avatars/${userId}-${Date.now()}.${fileExt}`;
      
      // Convert File to ArrayBuffer
      const arrayBuffer = await file.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);

      // Upload to Supabase Storage
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from(BUCKET_NAME)
        .upload(fileName, uint8Array, {
          contentType: file.type,
          upsert: true
        });

      if (uploadError) {
        console.error('Upload error:', uploadError);
        return c.json({ error: uploadError.message }, 500);
      }

      // Create signed URL (valid for 1 year)
      const { data: urlData } = await supabase.storage
        .from(BUCKET_NAME)
        .createSignedUrl(fileName, 31536000); // 1 year in seconds

      if (!urlData?.signedUrl) {
        return c.json({ error: 'Failed to create signed URL' }, 500);
      }

      // Update profile with avatar URL
      const existing = await kv.get(`profile:${userId}`) || {};
      const updated = { ...existing, avatar: urlData.signedUrl, userId };
      await kv.set(`profile:${userId}`, updated);

      return c.json({ avatar: urlData.signedUrl, success: true });
    } catch (error) {
      console.error('Avatar upload error:', error);
      return c.json({ error: error.message }, 500);
    }
  });

  // Users (Admin only ideally, but for now we list all profiles)
  router.get("/users", requireAdmin, async (c) => {
    try {
      const users = await kv.getByPrefix("profile:");
      return c.json(users);
    } catch (e) {
      return c.json([]);
    }
  });

  // Admin: Update user profile (name, balance, role)
  router.put("/admin/users/:userId", async (c) => {
    try {
      const userId = c.req.param("userId");
      const data = await c.req.json();

      const existing = await kv.get(`profile:${userId}`);
      if (!existing) {
        return c.json({ error: "User not found" }, 404);
      }

      const updates: any = { ...existing, updatedAt: new Date().toISOString() };

      if (data.name !== undefined && data.name.trim() !== '') {
        updates.name = data.name.trim();
      }
      if (data.balance !== undefined) {
        const newBalance = Number(data.balance);
        if (isNaN(newBalance) || newBalance < 0) {
          return c.json({ error: "Le solde doit être un nombre positif ou nul" }, 400);
        }
        updates.balance = Math.round(newBalance * 100) / 100;
      }
      if (data.role !== undefined && ['user', 'admin'].includes(data.role)) {
        updates.role = data.role;
      }

      await kv.set(`profile:${userId}`, updates);
      return c.json({ success: true, profile: updates });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  // Promote user to admin
  router.post("/admin/promote", async (c) => {
    try {
      const { email } = await c.req.json();
      
      if (!email) {
        return c.json({ error: "Email required" }, 400);
      }

      console.log(`🔧 Promoting user with email: ${email} to admin`);
      
      // Get user by email from Supabase Auth
      const { data: { users }, error: listError } = await supabase.auth.admin.listUsers();
      
      if (listError) {
        console.error("Error listing users:", listError);
        return c.json({ error: "Failed to list users" }, 500);
      }

      const user = users?.find(u => u.email === email);
      
      if (!user) {
        return c.json({ error: "User not found" }, 404);
      }

      console.log(`✅ User found: ${user.id}`);

      // Update profile to admin role
      const existing = await kv.get(`profile:${user.id}`) || {};
      const updated = { 
        ...existing, 
        userId: user.id, 
        role: 'admin',
        email: user.email,
        updatedAt: new Date().toISOString()
      };
      
      await kv.set(`profile:${user.id}`, updated);
      
      console.log(`✅ User ${email} promoted to admin`);
      
      return c.json({ 
        success: true, 
        message: `User ${email} is now admin`,
        profile: updated
      });
      
    } catch (e) {
      console.error("Error promoting user:", e);
      return c.json({ error: e.message }, 500);
    }
  });

  // Transactions
  router.get("/transactions", async (c) => {
    const userId = c.req.query('userId');
    if (!(await isSelfOrAdmin(c, userId))) return c.json({ error: "Accès refusé" }, 403);
    const transactions = await kv.getByPrefix("transaction:");
    if (userId) return c.json(transactions.filter((t: any) => t.userId === userId));
    return c.json(transactions);
  });

  router.post("/transactions", requireAdmin, async (c) => {
    try {
      const data = await c.req.json();
      const id = `TR-${crypto.randomUUID().split('-')[0].toUpperCase()}`;
      const transaction = { ...data, id, date: new Date().toISOString(), status: 'Complété' };
      await kv.set(`transaction:${id}`, transaction);
      
      // Update balance if it's a credit/debit
      if (data.userId) {
        const profile = await kv.get(`profile:${data.userId}`) || { userId: data.userId, balance: 0 };
        if (data.type === 'credit') profile.balance += data.amount;
        else if (data.type === 'debit') profile.balance -= data.amount;
        await kv.set(`profile:${data.userId}`, profile);
      }
      
      return c.json(transaction);
    } catch (e) {
      return c.json({ error: e.message }, 400);
    }
  });

  // Orders
  router.get("/orders", async (c) => {
    const userId = c.req.query('userId');
    if (!(await isSelfOrAdmin(c, userId))) return c.json({ error: "Accès refusé" }, 403);
    const orders = await kv.getByPrefix("order:");
    if (userId) return c.json(orders.filter((o: any) => o.userId === userId));
    return c.json(orders.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
  });

  router.post("/orders", async (c) => {
    try {
      const user = await getUserFromRequest(c);
      if (!user) return c.json({ error: "Connectez-vous pour commander" }, 401);
      const body = await c.req.json();
      const useWallet = body.useWallet ?? (body.paymentMethod === "wallet" || Number(body.walletUsed) > 0);
      const quote = await quoteCart(user.id, { ...body, useWallet });

      // Paiement : vérifié auprès de Stripe dès qu'il reste un montant à payer
      let paymentIntentId: string | null = null;
      if (quote.amountDue > 0) {
        paymentIntentId = String(body.paymentIntentId || "");
        if (!paymentIntentId) return c.json({ error: "Paiement manquant" }, 402);
        if (await kv.get(`pi_used:${paymentIntentId}`)) return c.json({ error: "Ce paiement a déjà été utilisé" }, 409);
        const pi = await getStripe().paymentIntents.retrieve(paymentIntentId);
        if (pi.status !== "succeeded" || pi.metadata?.userId !== user.id || pi.metadata?.type !== "order") {
          return c.json({ error: "Paiement non confirmé" }, 402);
        }
        if (pi.amount_received < Math.round(quote.amountDue * 100)) {
          return c.json({ error: "Montant payé insuffisant — contactez-nous" }, 402);
        }
        await kv.set(`pi_used:${paymentIntentId}`, { at: new Date().toISOString() });
      }

      const data = {
        userId: user.id,
        items: quote.lines,
        subtotal: quote.subtotal,
        total: quote.amountDue,
        walletUsed: quote.walletUsed,
        shippingCost: quote.shippingCost,
        shippingMethod: quote.shippingMethod,
        discount: quote.discount,
        promoCode: quote.promoCode,
        paymentMethod: quote.amountDue > 0 ? "stripe" : "wallet",
        paymentIntentId,
        shippingInfo: {
          email: user.email,
          name: String(body.shippingInfo?.name || user.user_metadata?.name || "Client").slice(0, 120),
          address: body.shippingInfo?.address ? String(body.shippingInfo.address).slice(0, 200) : undefined,
          postalCode: body.shippingInfo?.postalCode ? String(body.shippingInfo.postalCode).slice(0, 10) : undefined,
          city: body.shippingInfo?.city ? String(body.shippingInfo.city).slice(0, 100) : undefined,
        },
      };
      const id = `ORD-${crypto.randomUUID().split('-')[0].toUpperCase()}`;
      const order = { ...data, id, createdAt: new Date().toISOString(), status: "paid" };

      // Stock
      for (const item of quote.lines) {
        const { data: prod } = await supabase.from('products').select('stock').eq('id', item.id).single();
        if (prod && prod.stock > 0) {
          const newStock = Math.max(0, prod.stock - 1);
          await supabase.from('products').update({
            stock: newStock,
            is_active: newStock > 0,
            updated_at: new Date().toISOString()
          }).eq('id', item.id);
        }
      }

      // Portefeuille
      if (quote.walletUsed > 0) {
        const profile = await kv.get(`profile:${user.id}`) || { userId: user.id, balance: 0 };
        const amountToDebit = Math.min(Number(profile.balance) || 0, quote.walletUsed);
        if (amountToDebit > 0) {
          profile.balance = money(profile.balance - amountToDebit);
          await kv.set(`profile:${user.id}`, profile);
          const transactionId = `TR-${crypto.randomUUID().split('-')[0].toUpperCase()}`;
          await kv.set(`transaction:${transactionId}`, {
            id: transactionId,
            userId: user.id,
            amount: amountToDebit,
            type: 'debit',
            label: `Paiement commande ${id}`,
            date: new Date().toISOString(),
            status: 'Complété'
          });
        }
      }

      // Utilisation du code promo
      if (quote.promoCode) {
        const promos: any[] = (await kv.get("promos:list")) || [];
        const promo = promos.find((p) => p.code === quote.promoCode);
        if (promo) {
          promo.uses = (Number(promo.uses) || 0) + 1;
          await kv.set("promos:list", promos);
        }
      }

      await kv.set(`order:${id}`, order);
      
      // Send confirmation email
      if (data.shippingInfo?.email && RESEND_API_KEY) {
        try {
          const itemsList = data.items?.map((item: any) => 
            `<li style="margin-bottom: 8px;"><strong>${escapeHtml(String(item.name))}</strong> - ${item.price}€</li>`
          ).join('') || '';
          
          await resend.emails.send({
            from: 'SuperMalin <contact@supermalin.fr>',
            to: [data.shippingInfo.email],
            subject: `Confirmation de commande ${id} - SuperMalin`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background: linear-gradient(135deg, #f97316 0%, #fb923c 100%); padding: 30px; text-align: center; border-radius: 12px 12px 0 0;">
                  <h1 style="color: white; margin: 0; font-size: 28px;">🎉 Commande Confirmée !</h1>
                </div>
                <div style="background: #ffffff; padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
                  <p style="font-size: 16px; color: #374151;">Bonjour <strong>${escapeHtml(data.shippingInfo.name)}</strong>,</p>
                  <p style="font-size: 16px; color: #374151;">Merci pour votre commande sur <strong style="color: #f97316;">SuperMalin</strong> ! 🚀</p>
                  
                  <div style="background: #f9fafb; padding: 20px; border-radius: 8px; margin: 20px 0;">
                    <p style="margin: 0 0 10px 0; color: #6b7280; font-size: 14px;">N° de commande</p>
                    <p style="margin: 0; font-size: 24px; font-weight: bold; color: #f97316;">${id}</p>
                  </div>
                  
                  <h3 style="color: #111827; margin-top: 30px;">📦 Récapitulatif</h3>
                  <ul style="list-style: none; padding: 0; color: #374151;">
                    ${itemsList}
                  </ul>
                  
                  <div style="border-top: 2px solid #e5e7eb; margin: 20px 0; padding-top: 20px;">
                    <p style="font-size: 18px; color: #111827; margin: 0;"><strong>Total :</strong> <span style="color: #f97316; font-size: 24px; font-weight: bold;">${data.total.toFixed(2)}€</span></p>
                    <p style="font-size: 14px; color: #6b7280; margin: 5px 0 0 0;">Paiement ${data.paymentMethod === 'wallet' ? 'par portefeuille' : 'par carte bancaire'}</p>
                  </div>
                  
                  <p style="font-size: 14px; color: #6b7280; margin-top: 30px;">Vous recevrez un email de confirmation d'expédition dès que votre colis sera envoyé.</p>
                  
                  <div style="text-align: center; margin-top: 30px;">
                    <p style="color: #9ca3af; font-size: 12px;">L'équipe SuperMalin vous remercie de votre confiance 🧡</p>
                    <p style="color: #9ca3af; font-size: 11px; margin-top: 10px;">MounAchatMalin SAS — SuperMalin • SIRET : 928 223 221 00013</p>
                  </div>
                </div>
              </div>
            `
          });
          console.log(`Confirmation email sent to ${data.shippingInfo.email} for order ${id}`);
        } catch (emailError) {
          console.error(`Failed to send email for order ${id}:`, emailError);
          // Don't fail the order if email fails
        }
      }
      
      return c.json(order);
    } catch (e) {
      console.error("Order creation error:", e);
      return c.json({ error: e.message }, 400);
    }
  });

  // Update order
  router.put("/orders/:id", requireAdmin, async (c) => {
    const id = c.req.param('id');
    const updates = await c.req.json();
    const existing = await kv.get(`order:${id}`);
    if (!existing) return c.json({ error: "Not found" }, 404);
    const updated = { ...existing, ...updates };
    await kv.set(`order:${id}`, updated);
    return c.json(updated);
  });

  // Ship order — met à jour le statut + envoie l'email d'expédition au client
  router.post("/orders/:id/ship", requireAdmin, async (c) => {
    try {
      const id = c.req.param('id');
      const { trackingNumber, carrier } = await c.req.json().catch(() => ({}));

      const order = await kv.get(`order:${id}`);
      if (!order) return c.json({ error: "Commande introuvable" }, 404);
      if (order.status === 'shipped') return c.json({ error: "Déjà expédiée" }, 400);

      // Mise à jour statut
      const updated = {
        ...order,
        status: 'shipped',
        shippedAt: new Date().toISOString(),
        trackingNumber: trackingNumber || null,
        carrier: carrier || null,
      };
      await kv.set(`order:${id}`, updated);

      // Email d'expédition au client
      const clientEmail = order.shippingInfo?.email || order.email;
      if (clientEmail && RESEND_API_KEY) {
        const clientName = order.shippingInfo?.name || order.customerName || 'Client';
        const itemsList = (order.items || []).map((item: any) =>
          `<li style="margin-bottom:6px;color:#374151;"><strong>${item.name}</strong> — ${item.price}€</li>`
        ).join('');

        const trackingBlock = trackingNumber ? `
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:20px;margin:20px 0;">
            <p style="margin:0 0 6px;font-size:13px;color:#166534;font-weight:bold;text-transform:uppercase;letter-spacing:0.05em;">📦 Numéro de suivi</p>
            <p style="margin:0;font-size:22px;font-weight:900;color:#15803d;letter-spacing:0.05em;">${trackingNumber}</p>
            ${carrier ? `<p style="margin:6px 0 0;font-size:13px;color:#166534;">Transporteur : <strong>${carrier}</strong></p>` : ''}
          </div>` : '';

        await resend.emails.send({
          from: 'SuperMalin <contact@supermalin.fr>',
          to: [clientEmail],
          subject: `🚚 Votre commande ${id} est en route !`,
          html: `
            <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
              <div style="background:linear-gradient(135deg,#f97316 0%,#fb923c 100%);padding:30px;text-align:center;border-radius:12px 12px 0 0;">
                <h1 style="color:white;margin:0;font-size:26px;">🚚 C'est parti !</h1>
                <p style="color:rgba(255,255,255,0.9);margin:8px 0 0;font-size:15px;">Votre commande est en cours d'acheminement</p>
              </div>
              <div style="background:#ffffff;padding:30px;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 12px 12px;">
                <p style="font-size:16px;color:#374151;">Bonjour <strong>${clientName}</strong>,</p>
                <p style="color:#6b7280;">Bonne nouvelle ! Votre commande <strong style="color:#f97316;">${id}</strong> vient d'être expédiée.</p>
                ${trackingBlock}
                <div style="background:#f9fafb;padding:16px;border-radius:8px;margin:20px 0;">
                  <h3 style="margin:0 0 10px;color:#111827;font-size:14px;">Articles expédiés</h3>
                  <ul style="list-style:none;padding:0;margin:0;">${itemsList}</ul>
                </div>
                <div style="background:#fff7ed;border-left:4px solid #f97316;padding:14px;border-radius:4px;margin:16px 0;">
                  <p style="margin:0;font-weight:bold;color:#9a3412;">Total payé : ${(order.total || 0).toFixed(2)}€</p>
                </div>
                <div style="margin-top:20px;">
                  <h3 style="color:#111827;font-size:14px;margin-bottom:8px;">Adresse de livraison</h3>
                  <p style="color:#6b7280;font-size:14px;line-height:1.6;margin:0;">
                    ${order.shippingInfo?.name || ''}<br>
                    ${order.shippingInfo?.address || ''}<br>
                    ${order.shippingInfo?.postalCode || ''} ${order.shippingInfo?.city || ''}
                  </p>
                </div>
                <p style="font-size:13px;color:#9ca3af;margin-top:24px;">Une question ? Contactez-nous à <a href="mailto:contact@supermalin.fr" style="color:#f97316;">contact@supermalin.fr</a></p>
              </div>
              <div style="text-align:center;padding:16px;">
                <p style="color:#9ca3af;font-size:11px;margin:0;">MounAchatMalin SAS — SuperMalin • SIRET : 928 223 221 00013</p>
              </div>
            </div>
          `,
        });
      }

      return c.json({ success: true, order: updated });
    } catch (e) {
      console.error("Ship order error:", e);
      return c.json({ error: e.message }, 500);
    }
  });

  // Requests (Buybacks/Consignment)
  router.get("/requests", requireAdmin, async (c) => {
    const requests = await kv.getByPrefix("request:");
    return c.json(requests);
  });

  router.post("/requests", async (c) => {
    try {
      const data = await c.req.json();
      const id = `REQ-${crypto.randomUUID().split('-')[0].toUpperCase()}`;
      const request = { ...data, id, createdAt: new Date().toISOString(), status: 'pending' };
      await kv.set(`request:${id}`, request);
      return c.json(request);
    } catch (e) {
      return c.json({ error: e.message }, 400);
    }
  });

  router.put("/requests/:id", requireAdmin, async (c) => {
    const id = c.req.param('id');
    const updates = await c.req.json();
    const existing = await kv.get(`request:${id}`);
    if (!existing) return c.json({ error: "Not found" }, 404);
    const updated = { ...existing, ...updates };
    await kv.set(`request:${id}`, updated);
    return c.json(updated);
  });

  // Stripe
  // ── Panier : le montant est TOUJOURS recalculé ici, jamais repris du navigateur ──
  const SHOP_FREE_SHIPPING_THRESHOLD = 50;
  const SHOP_SHIPPING: Record<string, number> = { colissimo: 5.90, chronopost: 9.90, retrait: 0 };
  const money = (n: number) => Math.round(n * 100) / 100;

  const quoteCart = async (userId: string, body: any) => {
    const ids: string[] = (Array.isArray(body.items) ? body.items : body.cart || [])
      .map((i: any) => (typeof i === "string" ? i : i?.id))
      .filter(Boolean);
    if (ids.length === 0) throw new Error("Panier vide");

    const unique = Array.from(new Set(ids));
    const { data: rows, error } = await supabase.from("products").select("*").in("id", unique);
    if (error) throw new Error("Catalogue indisponible");
    const auctionMap = await fetchAuctionsByProduct(unique);

    const lines = ids.map((id) => {
      const row = (rows || []).find((r: any) => r.id === id);
      if (!row || row.is_active === false || !(Number(row.stock) > 0)) {
        throw new Error(`« ${row?.title || "Un article"} » n'est plus disponible`);
      }
      let price = Number(row.price);
      if (row.type === "auction") {
        const a = auctionMap[id];
        if (a && a.status !== "active" && a.winner_id && a.winner_id === userId) {
          price = Number(a.current_price); // enchère remportée par ce client
        } else if (a && a.status === "active" && a.buy_now_price != null) {
          price = Number(a.buy_now_price); // achat immédiat
        } else {
          throw new Error(`« ${row.title} » est une enchère : achat immédiat indisponible`);
        }
      }
      if (!(price > 0)) throw new Error(`Prix invalide pour « ${row.title} »`);
      return { id, name: row.title, price: money(price), image: row.image_url ?? undefined };
    });
    // Un même article unique ne peut pas être commandé plus de fois que son stock
    for (const id of unique) {
      const qty = ids.filter((x) => x === id).length;
      const row = (rows || []).find((r: any) => r.id === id);
      if (qty > Number(row?.stock || 0)) throw new Error(`Stock insuffisant pour « ${row?.title} »`);
    }

    const subtotal = money(lines.reduce((s, l) => s + l.price, 0));
    const method = String(body.shippingMethod || "colissimo");
    if (!(method in SHOP_SHIPPING)) throw new Error("Mode de livraison indisponible");
    const shippingCost = method === "colissimo" && subtotal >= SHOP_FREE_SHIPPING_THRESHOLD ? 0 : SHOP_SHIPPING[method];

    // Code promo (mêmes règles que /promo/validate, calculé sur le sous-total)
    let discount = 0;
    let promoCode: string | null = null;
    if (body.promoCode) {
      const promos: any[] = (await kv.get("promos:list")) || [];
      const promo = promos.find((p) => p.code.toUpperCase() === String(body.promoCode).toUpperCase().trim());
      const valid = promo && promo.is_active
        && !(promo.expires_at && new Date(promo.expires_at) < new Date())
        && !(promo.max_uses !== null && promo.max_uses !== undefined && promo.uses >= promo.max_uses)
        && !(promo.min_order > 0 && subtotal < promo.min_order);
      if (!valid) throw new Error("Code promo invalide ou expiré");
      discount = promo.type === "percent" ? money(subtotal * promo.amount / 100) : Math.min(promo.amount, subtotal);
      promoCode = promo.code;
    }

    // Portefeuille
    let walletUsed = 0;
    if (body.useWallet) {
      const profile = (await kv.get(`profile:${userId}`)) || { balance: 0 };
      walletUsed = money(Math.min(Number(profile.balance) || 0, subtotal));
    }

    const amountDue = money(Math.max(0, subtotal - walletUsed + shippingCost - discount));
    return { lines, subtotal, shippingMethod: method, shippingCost, discount, promoCode, walletUsed, amountDue };
  };

  router.post("/checkout/create-payment-intent", async (c) => {
    try {
      const user = await getUserFromRequest(c);
      if (!user) return c.json({ error: "Connectez-vous pour payer" }, 401);
      const body = await c.req.json();
      const quote = await quoteCart(user.id, body);
      if (quote.amountDue <= 0) return c.json({ clientSecret: null, amount: 0, quote });
      const paymentIntent = await getStripe().paymentIntents.create({
        amount: Math.round(quote.amountDue * 100),
        currency: "eur",
        receipt_email: user.email || undefined,
        metadata: {
          type: "order",
          userId: user.id,
          items: quote.lines.map((l) => l.id).join(",").slice(0, 490),
          shippingMethod: quote.shippingMethod,
          walletUsed: String(quote.walletUsed),
          promoCode: quote.promoCode || "",
        },
      });
      return c.json({ clientSecret: paymentIntent.client_secret, paymentIntentId: paymentIntent.id, amount: quote.amountDue, quote });
    } catch (e: any) {
      return c.json({ error: e.message }, 400);
    }
  });

  // Stripe Webhook - Secure validation of payments
  router.post("/stripe-webhook", async (c) => {
    const signature = c.req.header('stripe-signature');
    
    if (!signature || !STRIPE_WEBHOOK_SECRET) {
      console.error('Missing webhook signature or secret');
      return c.json({ error: 'Webhook signature missing' }, 400);
    }

    try {
      const body = await c.req.text();
      // Deno : la vérification de signature doit être asynchrone (WebCrypto)
      const event = await getStripe().webhooks.constructEventAsync(
        body, signature, STRIPE_WEBHOOK_SECRET, undefined, Stripe.createSubtleCryptoProvider()
      );
      
      console.log(`Received Stripe webhook event: ${event.type}`);
      
      switch (event.type) {
        case 'payment_intent.succeeded':
          const paymentIntent = event.data.object;
          console.log(`Payment succeeded: ${paymentIntent.id}`, paymentIntent.metadata);
          if (paymentIntent.metadata?.type === "curated_lot" && paymentIntent.metadata.requestId) {
            const reqs: any[] = (await kv.get("curated_lot_requests")) || [];
            const r = reqs.find((x) => x.id === paymentIntent.metadata.requestId);
            if (r && markLotRequestPaid(r, paymentIntent)) { await kv.set("curated_lot_requests", reqs); await notifyLotPaid(r); }
          }
          
          // You can add additional order validation logic here
          // For example, mark order as paid, send notification, etc.
          
          break;
        
        case 'payment_intent.amount_capturable_updated': {
          // Carte réservée (pré-autorisation) : on enregistre même si le client a fermé la page
          const held = event.data.object;
          if (held.metadata?.type === "curated_lot" && held.metadata.requestId) {
            const reqs: any[] = (await kv.get("curated_lot_requests")) || [];
            const r = reqs.find((x) => x.id === held.metadata.requestId);
            if (r && markLotRequestPaid(r, held)) { await kv.set("curated_lot_requests", reqs); await notifyLotPaid(r); }
          }
          break;
        }

        case 'payment_intent.payment_failed':
          const failedPayment = event.data.object;
          console.error(`Payment failed: ${failedPayment.id}`);
          // Handle failed payment - notify user, log error, etc.
          break;
      }
      
      return c.json({ received: true });
    } catch (err) {
      console.error('Webhook error:', err.message);
      return c.json({ error: err.message }, 400);
    }
  });

  // Auth
router.post("/signup", async (c) => {
  try {
    const { email, password, firstName, lastName, name } = await c.req.json();

    const safeFirstName = normalizeString(firstName);
    const safeLastName = normalizeString(lastName);

    const signupFallbackName = [safeFirstName, safeLastName].filter(Boolean).join(' ').trim();

    const safeName =
      normalizeString(name) ??
      (signupFallbackName || null);
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      user_metadata: {
        name: safeName,
        firstName: safeFirstName,
        lastName: safeLastName,
      },
      email_confirm: true,
    });

    if (error) {
      return c.json({ error: error.message }, 400);
    }

    const profile = buildSafeProfile(
      data.user.id,
      {},
      {
        email,
        firstName: safeFirstName,
        lastName: safeLastName,
        name: safeName,
      },
      email
    );

    await kv.set(`profile:${data.user.id}`, profile);

    return c.json({ success: true, user: data.user });
  } catch (e) {
    console.error("Signup error:", e);
    return c.json({ error: e.message }, 500);
  }
});
  // Contact form
  router.post("/contact", async (c) => {
    try {
      const { name, email, subject, message } = await c.req.json();

      if (!name || !email || !message) {
        return c.json({ error: "Champs requis manquants" }, 400);
      }

      if (!RESEND_API_KEY) {
        console.error("RESEND_API_KEY is not configured");
        return c.json({ error: "Service email non configuré" }, 500);
      }

      // Send notification to admin
      const { data: adminData, error: adminError } = await resend.emails.send({
        from: 'SuperMalin <contact@supermalin.fr>',
        to: ['pierresimoneyou@gmail.com'],
        replyTo: email,
        subject: `[Contact] ${subject || 'Nouveau message'} - ${name}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: linear-gradient(135deg, #f97316, #fb923c); padding: 24px; border-radius: 12px 12px 0 0;">
              <h2 style="color: white; margin: 0;">💬 Nouveau message de contact</h2>
            </div>
            <div style="background: #fff; padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
              <p><strong>Nom :</strong> ${name}</p>
              <p><strong>Email :</strong> <a href="mailto:${email}">${email}</a></p>
              <p><strong>Sujet :</strong> ${subject || 'Non précisé'}</p>
              <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 16px 0;" />
              <p><strong>Message :</strong></p>
              <p style="white-space: pre-wrap; color: #374151;">${message}</p>
            </div>
          </div>
        `,
      });

      if (adminError) {
        console.error("Resend admin email error:", JSON.stringify(adminError));
        return c.json({ error: `Erreur envoi email: ${adminError.message}` }, 500);
      }

      console.log("Admin notification sent:", adminData?.id);

      // Confirmation to sender
      const { error: confirmError } = await resend.emails.send({
        from: 'SuperMalin <contact@supermalin.fr>',
        to: [email],
        subject: 'Nous avons bien reçu votre message - SuperMalin',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: linear-gradient(135deg, #f97316, #fb923c); padding: 24px; border-radius: 12px 12px 0 0;">
              <h2 style="color: white; margin: 0;">✅ Message bien reçu !</h2>
            </div>
            <div style="background: #fff; padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
              <p>Bonjour <strong>${name}</strong>,</p>
              <p>Nous avons bien reçu votre message et nous vous répondrons dans les <strong>24 heures</strong>.</p>
              <p style="color: #6b7280; font-size: 14px;">L'équipe SuperMalin 🧡</p>
            </div>
          </div>
        `,
      });

      if (confirmError) {
        console.warn("Confirmation email failed (non-blocking):", JSON.stringify(confirmError));
      }

      return c.json({ success: true });
    } catch (e) {
      console.error("Contact form error:", e);
      return c.json({ error: e.message }, 500);
    }
  });

  // ── Arrivages (lots management) ─────────────────────────────────────────────

  router.get("/arrivals", async (c) => {
    try {
      const arrivals = (await kv.get("arrivals:list")) || [];
      return c.json(arrivals);
    } catch (e) {
      console.error("Error fetching arrivals:", e);
      return c.json({ error: e.message }, 500);
    }
  });

  router.post("/arrivals", requireAdmin, async (c) => {
    try {
      const body = await c.req.json();
      const arrivals: any[] = (await kv.get("arrivals:list")) || [];
      const newArrival = {
        id: crypto.randomUUID(),
        name: body.name || "Nouveau lot",
        description: body.description || "",
        productCount: Number(body.productCount) || 0,
        date: new Date().toISOString(),
        isActive: false,
      };
      arrivals.unshift(newArrival);
      await kv.set("arrivals:list", arrivals);
      return c.json(newArrival, 201);
    } catch (e) {
      console.error("Error creating arrival:", e);
      return c.json({ error: e.message }, 500);
    }
  });

  router.put("/arrivals/:id/publish", requireAdmin, async (c) => {
    try {
      const id = c.req.param("id");
      const arrivals: any[] = (await kv.get("arrivals:list")) || [];
      const idx = arrivals.findIndex((a) => a.id === id);
      if (idx === -1) return c.json({ error: "Not found" }, 404);
      // Désactiver tous les lots puis activer celui-ci
      arrivals.forEach((a) => (a.isActive = false));
      arrivals[idx].isActive = true;
      arrivals[idx].publishedAt = new Date().toISOString();
      await kv.set("arrivals:list", arrivals);
      // Mettre à jour automatiquement les messages de la bannière
      const arrival = arrivals[idx];
      const config: any = (await kv.get("sections:config")) || {};
      config.bannerMessage1 = `Derniers arrivages : +${arrival.productCount} produits cette semaine`;
      config.bannerMessage2 = arrival.name;
      await kv.set("sections:config", config);
      return c.json({ success: true, arrival, bannerUpdated: true });
    } catch (e) {
      console.error("Error publishing arrival:", e);
      return c.json({ error: e.message }, 500);
    }
  });

  router.put("/arrivals/:id", requireAdmin, async (c) => {
    try {
      const id = c.req.param("id");
      const body = await c.req.json();
      const arrivals: any[] = (await kv.get("arrivals:list")) || [];
      const idx = arrivals.findIndex((a) => a.id === id);
      if (idx === -1) return c.json({ error: "Not found" }, 404);
      arrivals[idx] = { ...arrivals[idx], ...body };
      await kv.set("arrivals:list", arrivals);
      return c.json(arrivals[idx]);
    } catch (e) {
      console.error("Error updating arrival:", e);
      return c.json({ error: e.message }, 500);
    }
  });

  router.delete("/arrivals/:id", requireAdmin, async (c) => {
    try {
      const id = c.req.param("id");
      let arrivals: any[] = (await kv.get("arrivals:list")) || [];
      arrivals = arrivals.filter((a) => a.id !== id);
      await kv.set("arrivals:list", arrivals);
      return c.json({ success: true });
    } catch (e) {
      console.error("Error deleting arrival:", e);
      return c.json({ error: e.message }, 500);
    }
  });

  // ── Codes Promo ──────────────────────────────────────────────────────────────

  // Valider un code promo (public)
  router.post("/promo/validate", async (c) => {
    try {
      const { code, total } = await c.req.json();
      if (!code || typeof code !== 'string') {
        return c.json({ valid: false, message: "Code manquant" });
      }
      const promos: any[] = (await kv.get("promos:list")) || [];
      const promo = promos.find(
        (p) => p.code.toUpperCase() === code.toUpperCase().trim()
      );
      if (!promo) return c.json({ valid: false, message: "Code promo invalide" });
      if (!promo.is_active) return c.json({ valid: false, message: "Ce code n'est plus actif" });
      if (promo.expires_at && new Date(promo.expires_at) < new Date()) {
        return c.json({ valid: false, message: "Ce code a expiré" });
      }
      if (promo.max_uses !== null && promo.uses >= promo.max_uses) {
        return c.json({ valid: false, message: "Ce code a atteint sa limite d'utilisation" });
      }
      const orderTotal = Number(total) || 0;
      if (promo.min_order > 0 && orderTotal < promo.min_order) {
        return c.json({ valid: false, message: `Commande minimum de ${promo.min_order}€ requise pour ce code` });
      }
      const discount = promo.type === 'percent'
        ? Math.round(orderTotal * promo.amount / 100 * 100) / 100
        : Math.min(promo.amount, orderTotal);
      return c.json({
        valid: true,
        discount,
        type: promo.type,
        amount: promo.amount,
        code: promo.code,
        message: promo.type === 'percent'
          ? `-${promo.amount}% appliqué — tu économises ${discount.toFixed(2)}€ 🎉`
          : `-${promo.amount.toFixed(2)}€ appliqués sur ta commande 🎉`,
      });
    } catch (e) {
      console.error("Error validating promo:", e);
      return c.json({ valid: false, message: "Erreur de validation" }, 500);
    }
  });

  // Admin — lister tous les codes promo
  router.get("/admin/promos", async (c) => {
    try {
      const promos = (await kv.get("promos:list")) || [];
      return c.json(promos);
    } catch (e) {
      return c.json({ error: e.message }, 500);
    }
  });

  // Admin — créer un code promo
  router.post("/admin/promos", async (c) => {
    try {
      const body = await c.req.json();
      const promos: any[] = (await kv.get("promos:list")) || [];
      if (promos.find((p) => p.code.toUpperCase() === body.code?.toUpperCase()?.trim())) {
        return c.json({ error: "Ce code existe déjà" }, 400);
      }
      const newPromo = {
        id: crypto.randomUUID(),
        code: body.code.toUpperCase().trim(),
        type: body.type || 'fixed',
        amount: Number(body.amount) || 0,
        min_order: Number(body.min_order) || 0,
        max_uses: body.max_uses ? Number(body.max_uses) : null,
        uses: 0,
        expires_at: body.expires_at || null,
        is_active: true,
        created_at: new Date().toISOString(),
      };
      promos.push(newPromo);
      await kv.set("promos:list", promos);
      return c.json(newPromo);
    } catch (e) {
      return c.json({ error: e.message }, 500);
    }
  });

  // Admin — modifier un code promo
  router.put("/admin/promos/:id", async (c) => {
    try {
      const id = c.req.param("id");
      const updates = await c.req.json();
      let promos: any[] = (await kv.get("promos:list")) || [];
      promos = promos.map((p) => (p.id === id ? { ...p, ...updates } : p));
      await kv.set("promos:list", promos);
      return c.json({ success: true });
    } catch (e) {
      return c.json({ error: e.message }, 500);
    }
  });

  // Admin — supprimer un code promo
  router.delete("/admin/promos/:id", async (c) => {
    try {
      const id = c.req.param("id");
      let promos: any[] = (await kv.get("promos:list")) || [];
      promos = promos.filter((p) => p.id !== id);
      await kv.set("promos:list", promos);
      return c.json({ success: true });
    } catch (e) {
      return c.json({ error: e.message }, 500);
    }
  });

  // ── Dépôt-Vente ──────────────────────────────────────────────────────────────

  // Submit a depot-vente request (public)
  router.post("/depot-vente", async (c) => {
    try {
      const body = await c.req.json();
      const { deviceType, brand, model, condition, askingPrice, description, name, email, phone } = body;
      if (!deviceType || !brand || !model || !condition || !name || !email || !phone) {
        return c.json({ error: "Champs obligatoires manquants" }, 400);
      }
      const submission = {
        id: crypto.randomUUID(),
        deviceType,
        brand,
        model,
        condition,
        askingPrice: askingPrice ? Number(askingPrice) : null,
        description: description || "",
        name,
        email,
        phone,
        status: "pending",
        createdAt: new Date().toISOString(),
      };
      const existing: any[] = (await kv.get("depot_vente:submissions")) || [];
      await kv.set("depot_vente:submissions", [...existing, submission]);

      // Email notification to admin
      if (RESEND_API_KEY) {
        try {
          await resend.emails.send({
            from: "SuperMalin <noreply@supermalin.fr>",
            to: ["pierresimoneyou@gmail.com"],
            subject: `📦 Nouveau dépôt-vente — ${brand} ${model}`,
            html: `
              <h2>Nouvelle demande de dépôt-vente</h2>
              <p><strong>Appareil :</strong> ${deviceType} — ${brand} ${model}</p>
              <p><strong>État :</strong> ${condition}</p>
              <p><strong>Prix souhaité :</strong> ${askingPrice ? askingPrice + '€' : 'Non renseigné'}</p>
              <p><strong>Description :</strong> ${description || '—'}</p>
              <hr/>
              <p><strong>Contact :</strong> ${name} — ${email} — ${phone}</p>
              <p>Connectez-vous à l'admin pour gérer cette demande.</p>
            `,
          });
        } catch (emailErr) {
          console.error("Email error:", emailErr);
        }
      }

      return c.json({ success: true, id: submission.id });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  // List all depot-vente submissions (admin)
  router.get("/admin/depot-vente", async (c) => {
    try {
      const submissions: any[] = (await kv.get("depot_vente:submissions")) || [];
      return c.json(submissions.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  // Update depot-vente submission status (admin)
  router.put("/admin/depot-vente/:id", async (c) => {
    try {
      const id = c.req.param("id");
      const body = await c.req.json();
      const submissions: any[] = (await kv.get("depot_vente:submissions")) || [];
      const updated = submissions.map((s) => s.id === id ? { ...s, ...body } : s);
      await kv.set("depot_vente:submissions", updated);
      return c.json({ success: true });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  // Delete depot-vente submission (admin)
  router.delete("/admin/depot-vente/:id", async (c) => {
    try {
      const id = c.req.param("id");
      const submissions: any[] = (await kv.get("depot_vente:submissions")) || [];
      await kv.set("depot_vente:submissions", submissions.filter((s) => s.id !== id));
      return c.json({ success: true });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  // ── Alertes arrivages (newsletter) ───────────────────────────────────────────
  // Stockage : kv "alerts:subscribers" = [{ id, email, firstName, interests, token, createdAt, unsubscribedAt }]

  const ALERT_INTERESTS = ["arrivages", "encheres", "achat-assiste"];
  const escapeHtml = (v: string) =>
    v.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] as string));

  // Inscription publique
  router.post("/alerts/subscribe", async (c) => {
    try {
      const body = await c.req.json();
      // Champ piège : rempli uniquement par les robots → on répond OK sans rien enregistrer
      if (body.website) return c.json({ success: true });

      const email = String(body.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
        return c.json({ error: "Adresse e-mail invalide" }, 400);
      }
      const firstName = String(body.firstName || "").trim().slice(0, 60);
      const interests = (Array.isArray(body.interests) ? body.interests : [])
        .filter((i: unknown) => typeof i === "string" && ALERT_INTERESTS.includes(i as string));
      if (interests.length === 0) interests.push("arrivages");

      const list: any[] = (await kv.get("alerts:subscribers")) || [];
      const existing = list.find((s) => s.email === email);
      let token: string;
      if (existing) {
        existing.interests = Array.from(new Set([...(existing.interests || []), ...interests]));
        if (firstName) existing.firstName = firstName;
        existing.unsubscribedAt = null;
        existing.updatedAt = new Date().toISOString();
        token = existing.token;
      } else {
        token = crypto.randomUUID();
        list.push({
          id: crypto.randomUUID(),
          email,
          firstName,
          interests,
          source: String(body.source || "").slice(0, 80),
          token,
          createdAt: new Date().toISOString(),
          unsubscribedAt: null,
        });
      }
      await kv.set("alerts:subscribers", list);

      // E-mail de bienvenue (non bloquant)
      if (RESEND_API_KEY && !existing) {
        const unsubscribeUrl = `https://supermalin.fr/desinscription?token=${token}`;
        try {
          await resend.emails.send({
            from: "SuperMalin <contact@supermalin.fr>",
            to: [email],
            subject: "Vous êtes inscrit aux alertes SuperMalin 🔔",
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background: linear-gradient(135deg, #ea580c, #f59e0b); padding: 24px; border-radius: 12px 12px 0 0;">
                  <h2 style="color: white; margin: 0;">Bienvenue${firstName ? " " + escapeHtml(firstName) : ""} !</h2>
                </div>
                <div style="background: #fff; padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
                  <p>Vous serez prévenu en premier dès qu'un nouveau lot arrive sur SuperMalin, avant sa mise en vente ailleurs.</p>
                  <p><a href="https://supermalin.fr/nouveaux-arrivages" style="color:#ea580c;font-weight:bold;">Voir les derniers arrivages →</a></p>
                  <p style="color:#9ca3af;font-size:12px;margin-top:24px;">Vous ne souhaitez plus recevoir nos alertes ? <a href="${unsubscribeUrl}" style="color:#9ca3af;">Se désinscrire</a></p>
                </div>
              </div>`,
          });
        } catch (mailErr) {
          console.warn("Welcome email failed (non-blocking):", mailErr);
        }
      }

      return c.json({ success: true });
    } catch (e: any) {
      console.error("Alerts subscribe error:", e);
      return c.json({ error: "Inscription impossible pour le moment" }, 500);
    }
  });

  // Désinscription en un clic (lien dans les e-mails → page /desinscription du site)
  router.post("/alerts/unsubscribe", async (c) => {
    try {
      const { token } = await c.req.json();
      const list: any[] = (await kv.get("alerts:subscribers")) || [];
      const sub = typeof token === "string" ? list.find((s) => s.token === token) : null;
      if (!sub) return c.json({ error: "Lien de désinscription invalide" }, 404);
      if (!sub.unsubscribedAt) {
        sub.unsubscribedAt = new Date().toISOString();
        await kv.set("alerts:subscribers", list);
      }
      return c.json({ success: true });
    } catch (e: any) {
      return c.json({ error: "Désinscription impossible pour le moment" }, 500);
    }
  });

  // Envoi d'une alerte aux inscrits (admin)
  router.post("/admin/alerts/send", async (c) => {
    try {
      if (!RESEND_API_KEY) return c.json({ error: "Service e-mail non configuré" }, 500);
      const b = await c.req.json();
      const subject = String(b.subject || "").trim().slice(0, 150);
      const message = String(b.message || "").trim().slice(0, 5000);
      const interest = String(b.interest || "all");
      const ctaUrl = /^https:\/\/(www\.)?supermalin\.fr(\/|$)/.test(String(b.ctaUrl || "")) ? String(b.ctaUrl) : "https://supermalin.fr/nouveaux-arrivages";
      const ctaLabel = String(b.ctaLabel || "Voir les bonnes affaires").slice(0, 60);
      if (!subject || !message) return c.json({ error: "Objet et message requis" }, 400);

      const list: any[] = (await kv.get("alerts:subscribers")) || [];
      let recipients = list.filter((s) => !s.unsubscribedAt && (interest === "all" || (s.interests || []).includes(interest)));
      if (b.test) {
        const token = c.req.header("Authorization")?.replace("Bearer ", "").trim() || "";
        const { data: { user } } = await supabase.auth.getUser(token);
        recipients = [{ email: user?.email, firstName: "Test", token: "test" }];
      }
      if (recipients.length === 0) return c.json({ error: "Aucun inscrit ne correspond" }, 400);

      const body = escapeHtml(message).replace(/\n/g, "<br/>");
      const build = (r: any) => ({
        from: "SuperMalin <contact@supermalin.fr>",
        to: [r.email],
        subject,
        headers: { "List-Unsubscribe": `<https://supermalin.fr/desinscription?token=${r.token}>` },
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: linear-gradient(135deg, #ea580c, #f59e0b); padding: 24px; border-radius: 12px 12px 0 0;">
              <h2 style="color: white; margin: 0;">${escapeHtml(subject)}</h2>
            </div>
            <div style="background: #fff; padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px; color:#374151; line-height:1.6;">
              <p>Bonjour${r.firstName ? " " + escapeHtml(r.firstName) : ""},</p>
              <p>${body}</p>
              <p style="text-align:center;margin:28px 0;">
                <a href="${ctaUrl}" style="background:#ea580c;color:#fff;text-decoration:none;padding:14px 24px;border-radius:10px;font-weight:bold;">${escapeHtml(ctaLabel)}</a>
              </p>
              <p style="color:#9ca3af;font-size:12px;margin-top:24px;">Vous recevez cet e-mail car vous êtes inscrit aux alertes SuperMalin. <a href="https://supermalin.fr/desinscription?token=${r.token}" style="color:#9ca3af;">Se désinscrire</a></p>
            </div>
          </div>`,
      });

      let sent = 0;
      for (let i = 0; i < recipients.length; i += 100) {
        const chunk = recipients.slice(i, i + 100).map(build);
        const { error } = await resend.batch.send(chunk);
        if (error) throw new Error(error.message);
        sent += chunk.length;
      }
      if (!b.test) {
        const campaigns: any[] = (await kv.get("alerts:campaigns")) || [];
        campaigns.unshift({ id: crypto.randomUUID(), subject, interest, sent, sentAt: new Date().toISOString() });
        await kv.set("alerts:campaigns", campaigns.slice(0, 100));
      }
      return c.json({ success: true, sent });
    } catch (e: any) {
      console.error("Alert send error:", e);
      return c.json({ error: `Envoi impossible : ${e.message}` }, 500);
    }
  });

  router.get("/admin/alerts/campaigns", async (c) => {
    return c.json((await kv.get("alerts:campaigns")) || []);
  });

  // Liste des inscrits (admin)
  router.get("/admin/alerts", async (c) => {
    try {
      const list: any[] = (await kv.get("alerts:subscribers")) || [];
      return c.json(
        list
          .map(({ token, ...rest }) => rest)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      );
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  // ── Lots à saisir (lots repérés sur Troostwijk / Vavato / Auctim) ────────────
  // kv "curated_lots"          = lots publiés par l'admin
  // kv "curated_lot_requests"  = demandes d'enchère des clients
  const LOT_REQUEST_STATUSES = ["pending", "accepted", "counter", "refused", "won", "lost", "cancelled"];
  const LOT_REQUEST_LABELS: Record<string, string> = {
    pending: "en cours d'étude",
    accepted: "acceptée — nous enchérirons pour vous",
    counter: "contre-offre proposée",
    refused: "refusée",
    won: "lot remporté 🎉",
    lost: "lot non remporté",
    cancelled: "annulée",
  };

  // Tarifs du service — à garder identiques à SERVICE_PRICING dans src/app/services/curatedLots.ts
  // Commission dégressive : plus le lot est gros, plus le taux baisse (tranches marginales).
  const LOT_SERVICE = {
    tiers: [{ upTo: 500, pct: 12 }, { upTo: 2000, pct: 8 }, { upTo: Infinity, pct: 5 }],
    commissionMin: 39,
    minBid: 250,
    holdMaxDays: 5, // la carte est réservée (sans débit) si la vente se clôture dans ce délai
  };
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const commissionFor = (bid: number) => {
    if (!(bid > 0)) return 0;
    let total = 0, prev = 0;
    for (const t of LOT_SERVICE.tiers) {
      if (bid > prev) total += (Math.min(bid, t.upTo) - prev) * t.pct / 100;
      prev = t.upTo;
    }
    return Math.max(LOT_SERVICE.commissionMin, round2(total));
  };
  const lotTotal = (bid: number, lot: any) => {
    const premium = round2(bid * (lot?.buyerPremiumPct ?? 19) / 100);
    const logistics = Number(lot?.logisticsEstimate) || 0;
    return round2(bid + premium + commissionFor(bid) + logistics);
  };
  // Réservation de carte (pré-autorisation Stripe, valable 7 jours) possible seulement si la vente se clôture bientôt
  const canHoldLot = (lot: any) => {
    if (!lot?.closesAt) return false;
    const ms = new Date(lot.closesAt).getTime() - Date.now();
    return ms > 0 && ms <= LOT_SERVICE.holdMaxDays * 86400000;
  };
  const LOT_PAID_STATES = ["paid", "partially_refunded", "refunded", "released"];

  // Rembourse tout ou partie du paiement d'une demande (idempotent sur le montant déjà remboursé)
  const refundLotRequest = async (r: any, amountEuro: number) => {
    if (!r.paymentIntentId || r.paymentStatus !== "paid" && r.paymentStatus !== "partially_refunded") return 0;
    const alreadyRefunded = Number(r.refundedAmount) || 0;
    const refundable = round2((Number(r.amountPaid) || 0) - alreadyRefunded);
    const amount = round2(Math.min(Math.max(0, amountEuro), refundable));
    if (amount <= 0) return 0;
    await getStripe().refunds.create({
      payment_intent: r.paymentIntentId,
      amount: Math.round(amount * 100),
      metadata: { type: "curated_lot", requestId: r.id },
    });
    r.refundedAmount = round2(alreadyRefunded + amount);
    r.paymentStatus = r.refundedAmount >= (Number(r.amountPaid) || 0) ? "refunded" : "partially_refunded";
    return amount;
  };

  // Paiement direct (succeeded) ou réservation de carte (requires_capture). Le passage « réservé → prélevé »
  // ne se fait que par captureLotHold (action admin), jamais ici.
  const markLotRequestPaid = (r: any, pi: any) => {
    if (LOT_PAID_STATES.includes(r.paymentStatus) || r.paymentStatus === "authorized") return false;
    if (pi.status === "requires_capture") {
      r.paymentStatus = "authorized";
      r.amountPaid = round2((pi.amount_capturable ?? pi.amount) / 100);
      r.heldAmount = r.amountPaid;
    } else if (pi.status === "succeeded") {
      r.paymentStatus = "paid";
      r.amountPaid = round2(pi.amount_received / 100);
    } else {
      return false;
    }
    r.paymentIntentId = pi.id;
    r.paidAt = new Date().toISOString();
    r.updatedAt = r.paidAt;
    return true;
  };

  // Lot perdu / refusé / annulé avec carte réservée : on annule la réservation (aucun débit, aucun frais)
  const releaseLotHold = async (r: any) => {
    if (r.paymentStatus !== "authorized" || !r.paymentIntentId) return 0;
    const held = Number(r.amountPaid) || 0;
    const pi = await getStripe().paymentIntents.retrieve(r.paymentIntentId);
    if (pi.status === "requires_capture") {
      await getStripe().paymentIntents.cancel(r.paymentIntentId, { cancellation_reason: "requested_by_customer" });
    }
    r.paymentStatus = "released";
    r.releasedAmount = held;
    return held;
  };

  // Lot remporté avec carte réservée : on ne prélève que le total réel (le surplus réservé est libéré automatiquement)
  const captureLotHold = async (r: any, finalTotal: number) => {
    if (r.paymentStatus !== "authorized" || !r.paymentIntentId) return null;
    const held = Number(r.amountPaid) || 0;
    const pi = await getStripe().paymentIntents.retrieve(r.paymentIntentId);
    if (pi.status !== "requires_capture") {
      throw new Error("la réservation sur la carte n'est plus active (expirée ?). Demandez au client de régler à nouveau");
    }
    const amount = round2(Math.min(finalTotal, held));
    const done = await getStripe().paymentIntents.capture(r.paymentIntentId, { amount_to_capture: Math.round(amount * 100) });
    r.paymentStatus = "paid";
    r.heldAmount = held;
    r.amountPaid = round2(done.amount_received / 100);
    return { captured: r.amountPaid, held };
  };

  const notifyLotPaid = async (r: any) => {
    if (!RESEND_API_KEY) return;
    const held = r.paymentStatus === "authorized";
    try {
      await resend.emails.send({
        from: "SuperMalin <noreply@supermalin.fr>",
        to: ["pierresimoneyou@gmail.com"],
        subject: `${held ? "🔒 Carte réservée" : "💳 Payé"} — enchérir sur « ${r.lotTitle} » jusqu'à ${r.maxBid} €`,
        html: `<p>${escapeHtml(r.name)} ${held ? "a réservé" : "a réglé"} ${r.amountPaid} €${held ? " sur sa carte (rien n'est débité tant que le lot n'est pas gagné)" : ""}.</p><p>Enchère maximum à placer : <strong>${r.maxBid} €</strong> sur « ${escapeHtml(r.lotTitle)} ».</p>${held ? "<p>Pensez à renseigner le résultat sous 48 h après la clôture : la réservation expire 7 jours après le paiement.</p>" : ""}`,
      });
    } catch (err) { console.warn("Paid email failed:", err); }
  };

  // Le lien source n'est jamais exposé publiquement
  const publicLot = (lot: any) => {
    const { sourceUrl, adminNotes, ...rest } = lot;
    return rest;
  };

  const getUserFromRequest = async (c: Context) => {
    const token = c.req.header("Authorization")?.replace("Bearer ", "").trim();
    if (!token) return null;
    const { data: { user }, error } = await supabase.auth.getUser(token);
    return error ? null : user;
  };

  const sanitizeLotInput = (b: any) => ({
    title: String(b.title || "").trim().slice(0, 160),
    description: String(b.description || "").trim().slice(0, 4000),
    whyGoodDeal: String(b.whyGoodDeal || "").trim().slice(0, 1000),
    platform: String(b.platform || "Troostwijk").trim().slice(0, 40),
    sourceUrl: String(b.sourceUrl || "").trim().slice(0, 500),
    location: String(b.location || "").trim().slice(0, 120),
    category: String(b.category || "").trim().slice(0, 60),
    closesAt: b.closesAt ? new Date(b.closesAt).toISOString() : null,
    currentBid: b.currentBid === "" || b.currentBid == null ? null : Number(b.currentBid),
    estimatedValue: b.estimatedValue === "" || b.estimatedValue == null ? null : Number(b.estimatedValue),
    buyerPremiumPct: b.buyerPremiumPct === "" || b.buyerPremiumPct == null ? 19 : Number(b.buyerPremiumPct),
    logisticsEstimate: b.logisticsEstimate === "" || b.logisticsEstimate == null ? null : Number(b.logisticsEstimate),
    size: ["colis", "palette", "volumineux"].includes(b.size) ? b.size : "colis",
    images: Array.isArray(b.images) ? b.images.filter((u: unknown) => typeof u === "string").slice(0, 10) : [],
    status: b.status === "published" ? "published" : "draft",
    adminNotes: String(b.adminNotes || "").slice(0, 2000),
  });

  const sendLotRequestEmail = async (req: any, lot: any) => {
    if (!RESEND_API_KEY || !req.email) return;
    const label = LOT_REQUEST_LABELS[req.status] || req.status;
    const counter = req.status === "counter" && req.counterAmount
      ? `<p>Nous vous proposons une enchère maximum de <strong>${req.counterAmount} €</strong>. Vous pouvez l'accepter en un clic sur la page du lot.</p>`
      : "";
    const note = req.adminMessage ? `<p style="background:#fff7ed;padding:12px;border-radius:8px;">${escapeHtml(req.adminMessage)}</p>` : "";
    const settled = LOT_PAID_STATES.includes(req.paymentStatus) || req.paymentStatus === "authorized";
    const pay = req.status === "accepted" && !settled
      ? (canHoldLot(lot)
        ? `<p><strong>Dernière étape :</strong> confirmez votre carte sur la page du lot. Nous <strong>réservons</strong> le montant maximum (${lotTotal(req.maxBid, lot)} €) <strong>sans le débiter</strong> : il n'est prélevé que si nous remportons le lot, et uniquement au prix réel. Lot perdu : rien n'est débité.</p>`
        : `<p><strong>Dernière étape :</strong> réglez le montant maximum (${lotTotal(req.maxBid, lot)} €) sur la page du lot pour que nous puissions enchérir. Si nous ne remportons pas le lot, vous êtes intégralement remboursé ; si nous l'obtenons moins cher, nous vous remboursons la différence.</p>`)
      : "";
    const recent = (x: any) => x && x.at && Date.now() - new Date(x.at).getTime() < 60000;
    const release = recent(req.lastRelease)
      ? `<p>La réservation de <strong>${req.lastRelease.amount} €</strong> sur votre carte a été annulée : <strong>rien n'a été débité</strong>.</p>`
      : "";
    const capture = recent(req.lastCapture)
      ? `<p>Nous avons prélevé <strong>${req.lastCapture.amount} €</strong> sur votre carte (prix réel du lot, frais et livraison compris). Le reste de la réservation (${Math.max(0, Math.round((req.lastCapture.held - req.lastCapture.amount) * 100) / 100)} €) est libéré.</p>`
      : "";
    const refund = req.lastRefund && req.lastRefund.at && Date.now() - new Date(req.lastRefund.at).getTime() < 60000
      ? `<p>Un remboursement de <strong>${req.lastRefund.amount} €</strong> a été lancé sur votre carte (délai bancaire de 5 à 10 jours).</p>`
      : "";
    try {
      await resend.emails.send({
        from: "SuperMalin <contact@supermalin.fr>",
        to: [req.email],
        subject: `Votre demande d'enchère — ${lot?.title || "lot"} : ${label}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: linear-gradient(135deg, #ea580c, #f59e0b); padding: 24px; border-radius: 12px 12px 0 0;">
              <h2 style="color: white; margin: 0;">Demande ${escapeHtml(label)}</h2>
            </div>
            <div style="background: #fff; padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
              <p>Bonjour ${escapeHtml(req.name || "")},</p>
              <p>Votre demande pour le lot <strong>${escapeHtml(lot?.title || "")}</strong> (enchère maximum ${req.maxBid} €) est <strong>${escapeHtml(label)}</strong>.</p>
              ${counter}${pay}${refund}${release}${capture}${note}
              <p><a href="https://supermalin.fr/lots-a-saisir/${req.lotId}" style="color:#ea580c;font-weight:bold;">Voir le lot →</a></p>
              <p style="color:#6b7280;font-size:14px;">L'équipe SuperMalin</p>
            </div>
          </div>`,
      });
    } catch (err) {
      console.warn("Lot request email failed:", err);
    }
  };

  // Public : lots publiés
  router.get("/curated-lots", async (c) => {
    const lots: any[] = (await kv.get("curated_lots")) || [];
    const now = Date.now();
    const visible = lots
      .filter((l) => l.status === "published")
      .sort((a, b) => {
        const aOpen = !a.closesAt || new Date(a.closesAt).getTime() > now;
        const bOpen = !b.closesAt || new Date(b.closesAt).getTime() > now;
        if (aOpen !== bOpen) return aOpen ? -1 : 1;
        return new Date(a.closesAt || 0).getTime() - new Date(b.closesAt || 0).getTime();
      })
      .map(publicLot);
    return c.json(visible);
  });

  router.get("/curated-lots/:id", async (c) => {
    const lots: any[] = (await kv.get("curated_lots")) || [];
    const lot = lots.find((l) => l.id === c.req.param("id") && l.status === "published");
    if (!lot) return c.json({ error: "Lot introuvable" }, 404);
    return c.json(publicLot(lot));
  });

  // Client connecté : sa demande sur ce lot
  router.get("/curated-lots/:id/my-request", async (c) => {
    const user = await getUserFromRequest(c);
    if (!user) return c.json({ error: "Connexion requise" }, 401);
    const reqs: any[] = (await kv.get("curated_lot_requests")) || [];
    const mine = reqs
      .filter((r) => r.lotId === c.req.param("id") && r.userId === user.id && r.status !== "cancelled")
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    if (!mine) return c.json(null);
    const { adminNote, ...rest } = mine;
    return c.json(rest);
  });

  // Client connecté : déposer une enchère maximum
  router.post("/curated-lots/:id/requests", async (c) => {
    try {
      const user = await getUserFromRequest(c);
      if (!user) return c.json({ error: "Connectez-vous pour faire une demande" }, 401);
      const lotId = c.req.param("id");
      const lots: any[] = (await kv.get("curated_lots")) || [];
      const lot = lots.find((l) => l.id === lotId && l.status === "published");
      if (!lot) return c.json({ error: "Lot introuvable" }, 404);
      if (lot.closesAt && new Date(lot.closesAt).getTime() < Date.now()) {
        return c.json({ error: "Cette enchère est terminée" }, 400);
      }
      const b = await c.req.json();
      const maxBid = Math.round(Number(b.maxBid));
      if (Number.isFinite(maxBid) && maxBid > 0 && maxBid < LOT_SERVICE.minBid) {
        return c.json({ error: `Pour ce service, l'enchère maximum minimale est de ${LOT_SERVICE.minBid} €` }, 400);
      }
      if (!Number.isFinite(maxBid) || maxBid <= 0 || maxBid > 1000000) {
        return c.json({ error: "Enchère maximum invalide" }, 400);
      }
      const name = String(b.name || "").trim().slice(0, 100);
      const phone = String(b.phone || "").trim().slice(0, 30);
      const postalCode = String(b.postalCode || "").trim().slice(0, 10);
      if (!name || !phone || !postalCode) return c.json({ error: "Nom, téléphone et code postal requis" }, 400);

      const reqs: any[] = (await kv.get("curated_lot_requests")) || [];
      const open = reqs.find((r) => r.lotId === lotId && r.userId === user.id && ["pending", "counter", "accepted"].includes(r.status));
      const now = new Date().toISOString();
      let saved: any;
      if (open && ["paid", "partially_refunded"].includes(open.paymentStatus)) {
        return c.json({ error: "Votre enchère est déjà réglée. Contactez-nous pour la modifier." }, 400);
      }
      if (open) {
        Object.assign(open, { maxBid, name, phone, postalCode, message: String(b.message || "").slice(0, 1000), status: "pending", counterAmount: null, updatedAt: now });
        saved = open;
      } else {
        saved = {
          id: crypto.randomUUID(),
          lotId,
          lotTitle: lot.title,
          userId: user.id,
          email: user.email,
          name,
          phone,
          postalCode,
          maxBid,
          source: String(b.source || "").slice(0, 80),
          message: String(b.message || "").slice(0, 1000),
          status: "pending",
          counterAmount: null,
          adminMessage: "",
          adminNote: "",
          createdAt: now,
          updatedAt: now,
        };
        reqs.push(saved);
      }
      await kv.set("curated_lot_requests", reqs);

      if (RESEND_API_KEY) {
        try {
          await resend.emails.send({
            from: "SuperMalin <noreply@supermalin.fr>",
            to: ["pierresimoneyou@gmail.com"],
            subject: `🔨 Demande d'enchère — ${lot.title} — max ${maxBid} €`,
            html: `<p><strong>${escapeHtml(name)}</strong> (${escapeHtml(user.email || "")}, ${escapeHtml(phone)}, CP ${escapeHtml(postalCode)})</p>
                   <p>Lot : ${escapeHtml(lot.title)} — ${escapeHtml(lot.platform)} — clôture ${lot.closesAt || "?"}</p>
                   <p>Enchère maximum : <strong>${maxBid} €</strong></p>
                   <p>${escapeHtml(String(b.message || ""))}</p>
                   <p>À traiter dans l'admin, onglet « Lots à saisir ».</p>`,
          });
        } catch (err) { console.warn("Admin lot email failed:", err); }
      }
      const { adminNote, ...rest } = saved;
      return c.json(rest);
    } catch (e: any) {
      return c.json({ error: "Demande impossible pour le moment" }, 500);
    }
  });

  // Client connecté : accepter la contre-offre
  router.post("/curated-lot-requests/:id/accept-counter", async (c) => {
    const user = await getUserFromRequest(c);
    if (!user) return c.json({ error: "Connexion requise" }, 401);
    const reqs: any[] = (await kv.get("curated_lot_requests")) || [];
    const r = reqs.find((x) => x.id === c.req.param("id") && x.userId === user.id);
    if (!r || r.status !== "counter" || !r.counterAmount) return c.json({ error: "Aucune contre-offre à accepter" }, 400);
    r.maxBid = r.counterAmount;
    r.status = "accepted";
    r.updatedAt = new Date().toISOString();
    await kv.set("curated_lot_requests", reqs);
    const { adminNote, ...rest } = r;
    return c.json(rest);
  });

  // Client connecté : créer le paiement d'une demande acceptée
  router.post("/curated-lot-requests/:id/payment-intent", async (c) => {
    try {
      const user = await getUserFromRequest(c);
      if (!user) return c.json({ error: "Connexion requise" }, 401);
      const reqs: any[] = (await kv.get("curated_lot_requests")) || [];
      const r = reqs.find((x) => x.id === c.req.param("id") && x.userId === user.id);
      if (!r) return c.json({ error: "Demande introuvable" }, 404);
      if (r.status !== "accepted") return c.json({ error: "Cette demande n'est pas en attente de paiement" }, 400);
      if (LOT_PAID_STATES.includes(r.paymentStatus) || r.paymentStatus === "authorized") return c.json({ error: "Déjà réglé" }, 400);
      const lots: any[] = (await kv.get("curated_lots")) || [];
      const lot = lots.find((l) => l.id === r.lotId);
      if (!lot) return c.json({ error: "Lot introuvable" }, 404);
      if (lot.closesAt && new Date(lot.closesAt).getTime() < Date.now()) return c.json({ error: "Cette enchère est terminée" }, 400);

      const amount = lotTotal(r.maxBid, lot); // calculé côté serveur uniquement
      const hold = canHoldLot(lot);
      const pi = await getStripe().paymentIntents.create({
        amount: Math.round(amount * 100),
        currency: "eur",
        ...(hold ? { capture_method: "manual" as const, payment_method_types: ["card"] } : {}),
        receipt_email: r.email || undefined,
        description: `SuperMalin — enchère max ${r.maxBid} € — ${lot.title}`.slice(0, 250),
        metadata: { type: "curated_lot", requestId: r.id, lotId: r.lotId, userId: user.id, maxBid: String(r.maxBid) },
      });
      r.paymentIntentId = pi.id;
      r.amountDue = amount;
      r.hold = hold;
      r.paymentStatus = "unpaid";
      r.updatedAt = new Date().toISOString();
      await kv.set("curated_lot_requests", reqs);
      return c.json({ clientSecret: pi.client_secret, amount, hold });
    } catch (e: any) {
      console.error("Lot payment intent error:", e);
      return c.json({ error: "Paiement indisponible pour le moment" }, 500);
    }
  });

  // Client connecté : confirmer après paiement (vérifié auprès de Stripe)
  router.post("/curated-lot-requests/:id/confirm-payment", async (c) => {
    try {
      const user = await getUserFromRequest(c);
      if (!user) return c.json({ error: "Connexion requise" }, 401);
      const reqs: any[] = (await kv.get("curated_lot_requests")) || [];
      const r = reqs.find((x) => x.id === c.req.param("id") && x.userId === user.id);
      if (!r || !r.paymentIntentId) return c.json({ error: "Demande introuvable" }, 404);
      const pi = await getStripe().paymentIntents.retrieve(r.paymentIntentId);
      if (!["succeeded", "requires_capture"].includes(pi.status) || pi.metadata?.requestId !== r.id) {
        return c.json({ error: "Paiement non confirmé par Stripe" }, 400);
      }
      if (markLotRequestPaid(r, pi)) {
        await kv.set("curated_lot_requests", reqs);
        await notifyLotPaid(r);
      }
      const { adminNote, ...rest } = r;
      return c.json(rest);
    } catch (e: any) {
      console.error("Lot confirm payment error:", e);
      return c.json({ error: "Vérification du paiement impossible" }, 500);
    }
  });

  // Admin : lots
  router.get("/admin/curated-lots", async (c) => {
    const lots: any[] = (await kv.get("curated_lots")) || [];
    return c.json(lots.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
  });

  router.post("/admin/curated-lots", async (c) => {
    const data = sanitizeLotInput(await c.req.json());
    if (!data.title) return c.json({ error: "Titre requis" }, 400);
    const lot = { id: crypto.randomUUID(), ...data, createdAt: new Date().toISOString() };
    const lots: any[] = (await kv.get("curated_lots")) || [];
    await kv.set("curated_lots", [...lots, lot]);
    return c.json(lot);
  });

  router.put("/admin/curated-lots/:id", async (c) => {
    const id = c.req.param("id");
    const data = sanitizeLotInput(await c.req.json());
    const lots: any[] = (await kv.get("curated_lots")) || [];
    const idx = lots.findIndex((l) => l.id === id);
    if (idx === -1) return c.json({ error: "Lot introuvable" }, 404);
    lots[idx] = { ...lots[idx], ...data, updatedAt: new Date().toISOString() };
    await kv.set("curated_lots", lots);
    return c.json(lots[idx]);
  });

  router.delete("/admin/curated-lots/:id", async (c) => {
    const lots: any[] = (await kv.get("curated_lots")) || [];
    await kv.set("curated_lots", lots.filter((l) => l.id !== c.req.param("id")));
    return c.json({ success: true });
  });

  // Admin : demandes
  router.get("/admin/curated-lot-requests", async (c) => {
    const reqs: any[] = (await kv.get("curated_lot_requests")) || [];
    return c.json(reqs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
  });

  router.put("/admin/curated-lot-requests/:id", async (c) => {
    const b = await c.req.json();
    const reqs: any[] = (await kv.get("curated_lot_requests")) || [];
    const r = reqs.find((x) => x.id === c.req.param("id"));
    if (!r) return c.json({ error: "Demande introuvable" }, 404);
    const previousStatus = r.status;
    if (b.status && LOT_REQUEST_STATUSES.includes(b.status)) r.status = b.status;
    if (b.counterAmount !== undefined) r.counterAmount = b.counterAmount ? Math.round(Number(b.counterAmount)) : null;
    if (b.adminMessage !== undefined) r.adminMessage = String(b.adminMessage).slice(0, 1000);
    if (b.adminNote !== undefined) r.adminNote = String(b.adminNote).slice(0, 2000);
    if (b.finalPrice !== undefined) r.finalPrice = b.finalPrice ? Number(b.finalPrice) : null;
    const lots: any[] = (await kv.get("curated_lots")) || [];
    const lot = lots.find((l) => l.id === r.lotId);

    // Remboursements automatiques
    let refunded = 0;
    try {
      if (r.status !== previousStatus && ["lost", "refused", "cancelled"].includes(r.status)) {
        if (r.paymentStatus === "authorized") {
          const released = await releaseLotHold(r); // carte réservée : on annule, rien n'est débité
          if (released > 0) r.lastRelease = { amount: released, at: new Date().toISOString() };
        } else {
          refunded = await refundLotRequest(r, Number(r.amountPaid) || 0); // tout
        }
      } else if (r.status === "won" && r.finalPrice && previousStatus !== "won") {
        r.finalTotal = lotTotal(Number(r.finalPrice), lot);
        if (r.paymentStatus === "authorized") {
          const cap = await captureLotHold(r, r.finalTotal); // on ne prélève que le total réel
          if (cap) r.lastCapture = { amount: cap.captured, held: cap.held, at: new Date().toISOString() };
        } else {
          refunded = await refundLotRequest(r, (Number(r.amountPaid) || 0) - r.finalTotal); // la différence
        }
      }
    } catch (err: any) {
      console.error("Refund error:", err);
      return c.json({ error: `Opération Stripe impossible : ${err.message}. Statut non modifié.` }, 502);
    }
    if (refunded > 0) r.lastRefund = { amount: refunded, at: new Date().toISOString() };

    r.updatedAt = new Date().toISOString();
    await kv.set("curated_lot_requests", reqs);
    if (b.notify !== false && r.status !== previousStatus) {
      await sendLotRequestEmail(r, lot);
    }
    return c.json(r);
  });

  // ── Sections Configuration ───────────────────────────────────────────────────

  // Sections Configuration
  router.get("/sections", async (c) => {
    try {
      const config = await kv.get("sections:config");
      if (!config) {
        // Default configuration
        return c.json({
          newLotsTitle: 'Nouveaux Lots',
          newLotsDescription: 'Découvrez nos derniers arrivages',
          newArrivalsTitle: 'Derniers Arrivages',
          newArrivalsDescription: 'Produits fraîchement ajoutés au catalogue',
          featuredProductIds: [],
          badges: {
            nouveau: true,
            arrivage: true,
            stockLimite: false
          },
          bannerMessage1: 'Nouveaux lots chaque semaine',
          bannerMessage2: ''
        });
      }
      return c.json(config);
    } catch (e) {
      console.error("Error fetching sections config:", e);
      return c.json({ error: e.message }, 500);
    }
  });

  router.post("/sections", requireAdmin, async (c) => {
    try {
      const config = await c.req.json();
      await kv.set("sections:config", config);
      console.log("Sections config saved:", config);
      return c.json({ success: true, config });
    } catch (e) {
      console.error("Error saving sections config:", e);
      return c.json({ error: e.message }, 500);
    }
  });

};


const FUNCTION_NAME = "make-server-e62e42f7";
const prefixed = new Hono();

// Protection de tous les endpoints /admin/* — doit être avant setupRoutes
prefixed.use('/admin/*', requireAdmin);

setupRoutes(prefixed);
app.route(`/${FUNCTION_NAME}`, prefixed);

Deno.serve(app.fetch);
