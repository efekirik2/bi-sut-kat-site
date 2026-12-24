const { sb, requireAuth, getUserRestaurant, json } = require("./lib/supabase");

const slugify = require("../../assets/slug");

async function uniqueSlug(base, explicit) {
  let slug = base || "restoran";
  let n = 1;
  // En fazla ~50 deneme; sonra zaman damgası ekle.
  while (true) {
    const taken = await sb("/restaurants?slug=eq." + encodeURIComponent(slug) + "&select=id&limit=1");
    if (!taken || !taken.length) return slug;
    if (explicit) return null;
    n += 1;
    slug = slugify(base || "restoran", "-" + n);
    if (n > 50) return slugify(base || "restoran", "-" + Date.now().toString(36));
  }
}

// GET    -> kullanıcının restoranı (yoksa null → onboarding'e yönlendir)
// POST   -> yeni restoran oluştur (kayıt sonrası; owner üyeliği ekler)
// PATCH  -> restoranın adı/slug'ı/branding'ini güncelle (sadece owner)
exports.handler = async (event, context) => {
  const user = await requireAuth(event);
  if (!user) return json(401, { error: "Giriş yapmanız gerekiyor." });

  if (event.httpMethod === "GET") {
    const membership = await getUserRestaurant(user.id);
    if (!membership) return json(200, { restaurant: null });
    const r = await sb(
      "/restaurants?id=eq." + membership.restaurant_id + "&select=id,slug,name,branding,plan&limit=1"
    );
    return json(200, { restaurant: (r && r[0]) || null, role: membership.role });
  }

  if (event.httpMethod === "POST") {
    const existing = await getUserRestaurant(user.id);
    if (existing) return json(409, { error: "Zaten bir restorana bağlısınız." });
    const body = JSON.parse(event.body || "{}");
    const name = (body.name || "").trim();
    if (!name) return json(400, { error: "Restoran adı gerekli." });
    const requested = String(body.slug ?? "").trim();
    const base = slugify(requested || name);
    if (requested && !base) return json(400, { error: "Adres harf veya rakam içermeli." });
    const slug = await uniqueSlug(base, !!requested);
    if (!slug) return json(409, { error: "Bu menü adresi kullanımda. Başka bir adres seçin." });
    const [created] = await sb("/restaurants", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify([
        { slug, name, owner_user_id: user.id, branding: body.branding || {} },
      ]),
    });
    await sb("/restaurant_members", {
      method: "POST",
      body: JSON.stringify([{ restaurant_id: created.id, user_id: user.id, role: "owner" }]),
    });
    return json(201, { restaurant: created });
  }

  if (event.httpMethod === "PATCH") {
    const membership = await getUserRestaurant(user.id);
    if (!membership || membership.role !== "owner") return json(403, { error: "Yetki yok." });
    const body = JSON.parse(event.body || "{}");
    const patch = {};
    if (body.name != null) patch.name = String(body.name);
    if (body.branding != null) patch.branding = body.branding;
    if (body.slug != null) {
      const s = slugify(body.slug);
      if (!s) return json(400, { error: "Geçersiz adres (slug)." });
      const taken = await sb(
        "/restaurants?slug=eq." + encodeURIComponent(s) +
          "&id=neq." + membership.restaurant_id + "&select=id&limit=1"
      );
      if (taken && taken.length) return json(409, { error: "Bu adres (slug) kullanımda." });
      patch.slug = s;
    }
    if (!Object.keys(patch).length) return json(400, { error: "Güncellenecek alan yok." });
    await sb("/restaurants?id=eq." + membership.restaurant_id, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return json(200, { ok: true });
  }

  return json(405, { error: "Yöntem desteklenmiyor." });
};
