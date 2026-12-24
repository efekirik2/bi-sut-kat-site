// Ortak Supabase yardımcıları — çok-kiracılı (multi-tenant) sürüm.
// - sb(): service_role ile REST (RLS'i bypass eder; sunucu tarafı).
// - requireAuth(): Supabase Auth JWT'sini doğrular (Netlify Identity yerine).
// - Kiracı çözümleme: üyelikten (yazma) ya da slug/host'tan (public okuma).

const SUPABASE_URL = (process.env.SUPABASE_URL || "")
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/rest\/v1$/, "");
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

// --- REST (service_role) — veritabanı işlemleri ---
async function sb(path, options = {}) {
  const res = await fetch(SUPABASE_URL + "/rest/v1" + path, {
    ...options,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: "Bearer " + SERVICE_KEY,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error("Supabase " + (options.method || "GET") + " " + path + " failed: " + res.status + " " + body);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// --- Auth: Bearer JWT'yi Supabase'de doğrula ---
function bearerToken(event) {
  const h =
    (event && event.headers && (event.headers.authorization || event.headers.Authorization)) || "";
  const m = /^Bearer\s+(.+)$/i.exec(String(h).trim());
  return m ? m[1] : null;
}

async function getUserFromToken(token) {
  if (!token) return null;
  try {
    const res = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { apikey: SERVICE_KEY, Authorization: "Bearer " + token },
    });
    if (!res.ok) return null;
    const user = await res.json();
    return user && user.id ? user : null;
  } catch (e) {
    return null;
  }
}

async function requireAuth(event) {
  return await getUserFromToken(bearerToken(event));
}

// --- Üyelik: kullanıcının restoranı (v1: kullanıcı başına tek restoran) ---
async function getUserRestaurant(userId) {
  if (!userId) return null;
  const rows = await sb(
    "/restaurant_members?user_id=eq." + encodeURIComponent(userId) +
      "&select=restaurant_id,role&order=created_at.asc&limit=1"
  );
  return (rows && rows[0]) || null; // { restaurant_id, role }
}

// --- Genel (public) restoran çözümleme ---
async function restaurantBySlug(slug) {
  if (!slug) return null;
  const rows = await sb(
    "/restaurants?slug=eq." + encodeURIComponent(slug) + "&select=id,slug,name,branding&limit=1"
  );
  return (rows && rows[0]) || null;
}

async function restaurantByHost(host) {
  if (!host) return null;
  const rows = await sb(
    "/restaurant_domains?host=eq." + encodeURIComponent(host) +
      "&verified=eq.true&select=restaurant_id&limit=1"
  );
  if (!rows || !rows[0]) return null;
  const r = await sb(
    "/restaurants?id=eq." + rows[0].restaurant_id + "&select=id,slug,name,branding&limit=1"
  );
  return (r && r[0]) || null;
}

// Public bir istek için restoranı çöz: önce ?r=<slug>, sonra özel alan adı (Host).
async function resolvePublicRestaurant(event) {
  const qs = (event && event.queryStringParameters) || {};
  if (qs.r) return await restaurantBySlug(qs.r);
  const rawHost =
    (event && event.headers && (event.headers.host || event.headers.Host)) || "";
  const host = String(rawHost).split(":")[0].toLowerCase();
  if (host && !/(^|\.)localhost$/.test(host) && host !== "127.0.0.1" && !/\.netlify\.app$/.test(host)) {
    const byHost = await restaurantByHost(host);
    if (byHost) return byHost;
  }
  return null;
}

function json(statusCode, data) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify(data),
  };
}

function checkEnv() {
  if (!SUPABASE_URL) return "SUPABASE_URL ortam değişkeni tanımlı değil.";
  if (!SERVICE_KEY) return "SUPABASE_SERVICE_ROLE_KEY ortam değişkeni tanımlı değil.";
  return null;
}

function wrap(handler) {
  return async (event, context) => {
    const envError = checkEnv();
    if (envError) return json(500, { error: envError });
    try {
      return await handler(event, context);
    } catch (err) {
      if (String(err.message).includes("low_stock")) return json(409,{error:"Stok yetersiz. Sipariş kaydedilmedi."});
      return json(500, { error: "Sunucu işlemi tamamlanamadı." });
    }
  };
}

// Paneldeki restoran kimliği sadece tutarlılık kontrolü içindir.
function withRestaurant(handler) {
  return wrap(async (event, context) => {
    const user = await requireAuth(event);
    if (!user) return json(401, { error: "Giriş yapmanız gerekiyor." });
    const member = await getUserRestaurant(user.id);
    if (!member?.restaurant_id) return json(403, { error: "Restoran üyeliği bulunamadı." });
    const expected = event.headers?.["x-restaurant-id"] || event.headers?.["X-Restaurant-Id"];
    if (expected && expected !== member.restaurant_id)
      return json(403, { error: "Restoran değişti. Paneli yenileyin." });
    return handler(event, member.restaurant_id, member.role);
  });
}

module.exports = {
  withRestaurant,
  sb,
  json,
  wrap,
  checkEnv,
  bearerToken,
  getUserFromToken,
  requireAuth,
  getUserRestaurant,
  restaurantBySlug,
  restaurantByHost,
  resolvePublicRestaurant,
};
