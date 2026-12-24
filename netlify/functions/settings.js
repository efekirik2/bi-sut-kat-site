const {
  sb,
  withRestaurant,
  resolvePublicRestaurant,
  json,
} = require("./lib/supabase");

// GET  -> herkese açık: ?r=<slug> ya da özel alan adı ile restoranın site görselleri
// PUT  -> girişli: kullanıcının restoranının { key: value } ayarlarını kaydeder (upsert)
async function read(restaurant) {
    if (!restaurant) return json(404, { error: "Restoran bulunamadı." });
    const rows = await sb(
      "/site_settings?restaurant_id=eq." + restaurant.id + "&select=key,value"
    );
    const out = {};
    (rows || []).forEach((r) => { out[r.key] = r.value; });
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      body: JSON.stringify(out),
    };
}

exports.handler = async (event, context) => {
  if (event.httpMethod === "GET" && event.queryStringParameters?.panel !== "1")
    return read(await resolvePublicRestaurant(event));
  return panel(event, context);
};

const panel = withRestaurant(async (event, rid) => {
  if (event.httpMethod === "GET") {
    const rows = await sb("/restaurants?id=eq." + rid + "&select=id,slug,name,branding&limit=1");
    return read(rows[0]);
  }
  if (event.httpMethod === "PUT") {
    const body = JSON.parse(event.body || "{}");
    const rows = Object.keys(body).map((k) => ({ restaurant_id: rid, key: k, value: body[k] }));
    if (rows.length) {
      await sb("/site_settings?on_conflict=restaurant_id,key", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(rows),
      });
    }
    return json(200, { ok: true });
  }

  return json(405, { error: "Yöntem desteklenmiyor." });
});
