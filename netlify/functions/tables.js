const { sb, withRestaurant, json } = require("./lib/supabase");

exports.handler = withRestaurant(async (event, rid, role) => {
  if(event.queryStringParameters?.plan==="1"){
    if(role!=="owner")return json(403,{error:"İşletme sahibi yetkisi gerekiyor."});
    if(event.httpMethod==="GET"){
      const rows=await sb("/tables?restaurant_id=eq."+rid+"&select=id,name,floor_slot,floor_width,floor_version,seats,in_service&order=floor_slot.asc,id");
      return json(200,{width:rows[0]?.floor_width||4,version:rows[0]?.floor_version||0,
        rows:rows.map(t=>({id:t.id,name:t.name,slot:t.floor_slot,seats:t.seats,active:t.in_service}))});
    }
    if(event.httpMethod==="PUT"){
      const {width,version,rows}=JSON.parse(event.body||"{}");
      const int=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
      const names=new Set(),ids=new Set(),slots=new Set();
      const bad=()=>json(400,{error:"Masa adı, konum ve kapasiteyi kontrol edin. Aktif masa adları farklı olmalı."});
      if(!int(width,2,12)||!int(version,0,2147483646)||!Array.isArray(rows)||!int(rows.length,1,1000))return bad();
      for(const r of rows){
        if(!r||typeof r.name!=="string"||!r.name.trim()||r.name.length>60||!int(r.seats,1,50)||!int(r.slot,0,999)||typeof r.active!=="boolean")return bad();
        r.name=r.name.trim();
        if(r.id!==null){
          if(typeof r.id!=="string"||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(r.id)||ids.has(r.id))return bad();
          ids.add(r.id);
        }else if(!r.active)return bad();
        if(r.active){
          const key=r.name.toLocaleLowerCase("tr");
          if(names.has(key)||slots.has(r.slot))return bad();
          names.add(key);slots.add(r.slot);
        }
      }
      const result=await sb("/rpc/save_floor",{method:"POST",body:JSON.stringify({p_rid:rid,p_rows:rows,p_width:width,p_version:version})});
      if(result!=="ok")return json(409,{error:result==="busy"?"Açık hesap veya bekleyen talep bulunan masa arşivlenemez.":"Plan değişti. Yeniden yükleyip tekrar deneyin."});
      return json(200,{ok:true});
    }
    return json(405,{error:"Geçersiz işlem."});
  }

  if (event.httpMethod === "GET") {
    const sel = "restaurant_id=eq." + rid + "&in_service=eq.true&orders.restaurant_id=eq." + rid + "&orders.order_items.restaurant_id=eq." + rid + "&select=id,qr_key,floor_width,floor_slot,seats,name,created_at,orders(id,opened_at,order_items(id,name,price,quantity,note))&orders.status=eq.open";
    let rows;
    try {
      // position kolonu varsa ona göre sırala
      rows = await sb("/tables?" + sel + "&order=position.asc,created_at.asc");
    } catch (e) {
      // kolon henüz yoksa eski sıralamaya düş (bozulmadan çalışır)
      rows = await sb("/tables?" + sel + "&order=created_at.asc");
    }
    const withTotals = (rows || []).map((t) => {
      const order = (t.orders || [])[0] || null;
      const items = order ? order.order_items || [] : [];
      const total = items.reduce((sum, i) => sum + Number(i.price) * i.quantity, 0);
      return {
        id: t.id,
        qr_key: t.qr_key,
        name: t.name,
        slot:t.floor_slot,width:t.floor_width,seats:t.seats,
        opened_at: order?.opened_at || null,
        order_id: order ? order.id : null,
        items,
        total,
      };
    });
    return json(200, withTotals);
  }

  return json(405, { error: "Yöntem desteklenmiyor." });
});
