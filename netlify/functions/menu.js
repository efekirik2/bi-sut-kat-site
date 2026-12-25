const {
  sb,
  withRestaurant,
  resolvePublicRestaurant,
  json,
} = require("./lib/supabase");

// GET  -> herkese açık: ?r=<slug> ya da özel alan adı (Host) ile restoranın menüsü
// PUT  -> girişli: kullanıcının (üye olduğu) restoranının menüsünü değiştirir
async function read(restaurant) {
    if (!restaurant) return json(404, { error: "Restoran bulunamadı." });
    const rid = restaurant.id;
    const [featured, cats, items] = await Promise.all([
      sb("/featured_dishes?restaurant_id=eq." + rid + "&select=id,name,description,price,image&order=position.asc"),
      sb("/menu_categories?restaurant_id=eq." + rid + "&select=id,title&order=position.asc"),
      sb("/menu_items?restaurant_id=eq." + rid + "&select=id,category_id,name,description,price,image&order=position.asc"),
    ]);
    const categories = (cats || []).map((c) => ({
      title: c.title,
      items: (items || [])
        .filter((i) => i.category_id === c.id)
        .map((i) => ({ id: i.id, name: i.name, desc: i.description || "", price: i.price, image: i.image || "" })),
    }));
    const featuredOut = (featured || []).map((f) => ({
      id: f.id, name: f.name,
      desc: f.description || "",
      price: f.price,
      image: f.image || "",
    }));
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      body: JSON.stringify({
        restaurant: { slug: restaurant.slug, name: restaurant.name, branding: restaurant.branding || {} },
        featured: featuredOut,
        categories,
      }),
    };
}

exports.handler = async (event, context) => {
  if (event.httpMethod === "GET" && event.queryStringParameters?.panel !== "1")
    return read(await resolvePublicRestaurant(event));
  return panel(event, context);
};

const panel = withRestaurant(async (event, rid, role) => {
  if (event.httpMethod === "GET") {
    const rows = await sb("/restaurants?id=eq." + rid + "&select=id,slug,name,branding&limit=1");
    return read(rows[0]);
  }
  if (event.httpMethod === "PUT") {
    if(role!=="owner")return json(403,{error:"Ürünleri yalnızca işletme sahibi yönetebilir."});
    const body = JSON.parse(event.body || "{}");
    const data = {
      featured: Array.isArray(body.featured) ? body.featured : [],
      categories: Array.isArray(body.categories) ? body.categories : [],
    };
    await sb("/rpc/replace_menu", {
      method: "POST",
      body: JSON.stringify({ p_restaurant_id: rid, data: data }),
    });
    return json(200, { ok: true });
  }

  return json(405, { error: "Yöntem desteklenmiyor." });
});
