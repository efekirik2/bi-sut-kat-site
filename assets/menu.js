"use strict";
const byId = id => document.getElementById(id);
const slug = location.pathname.match(/^\/r\/([a-z0-9-]+)\/?$/)?.[1];
const statusLine = byId("status");
const search = byId("search");
const nav = document.querySelector("nav");
let groups = [], selected = -1;

function element(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

function photo(img, value) {
  if (typeof value !== "string" || !value.trim()) return;
  const url = value.trim();
  if (!/^(https:\/\/|\/?image\/|data:image\/(jpeg|png|webp|gif);base64,)/i.test(url)) return;
  img.onerror = () => { img.hidden = true; };
  img.src = url.startsWith("image/") ? "/" + url : url;
  img.hidden = false;
}

function normalize(text) {
  return text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}/gu,"").replaceAll("ı","i");
}

function render() {
  const term = normalize(search.value.trim());
  const host = byId("groups");
  host.replaceChildren();
  Array.from(nav.children).forEach((button,i) => button.setAttribute("aria-pressed", i-1 === selected));
  groups.forEach((group,index) => {
    if (selected !== -1 && selected !== index) return;
    const list = element("div");
    for (const item of group.items) {
      if (!normalize([group.title,item.name,item.desc].join(" ")).includes(term)) continue;
      const row = element("article");
      const img = element("img");
      img.alt = "";
      img.loading = "lazy";
      photo(img,item.image);
      if (img.src) row.append(img);
      const info = element("div");
      info.append(element("h3",item.name));
      if (item.desc) info.append(element("p",item.desc));
      const price = String(item.price ?? "").trim();
      row.append(info,element("strong", /^\d+([.,]\d+)?$/.test(price) ? price+" ₺" : price));
      list.append(row);
    }
    if (!list.childElementCount) return;
    const section = element("section");
    section.append(element("h2",group.title),list);
    host.append(section);
  });
  statusLine.textContent = host.childElementCount ? "" : "Eşleşen ürün bulunamadı.";
}

async function load() {
  if (!slug) { statusLine.textContent = "Menü adresi geçersiz."; return; }
  const endpoint = name => "/.netlify/functions/" + name + "?r=" + encodeURIComponent(slug);
  try {
    const response = await fetch(endpoint("menu"),{cache:"no-store"});
    if (response.status === 404) { statusLine.textContent = "Restoran bulunamadı. Menü adresini kontrol edin."; return; }
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data.restaurant.slug !== slug) throw new Error();
    document.title = data.restaurant.name + " · Menü";
    document.querySelector("h1").textContent = data.restaurant.name;
    fetch(endpoint("settings"),{cache:"no-store"}).then(r => r.ok ? r.json() : {}).then(settings => {
      photo(byId("cover"),settings.hero_bg);
      photo(byId("logo"),settings.logo || data.restaurant.branding?.logo);
    }).catch(() => {});
    groups = [{title:"Öne çıkanlar",items:data.featured}, ...data.categories].filter(g => g.items?.length);
    if (!groups.length) { statusLine.textContent = "Menü henüz yayınlanmadı."; return; }
    ["Tümü", ...groups.map(g => g.title)].forEach((label,i) => {
      const button = element("button",label);
      button.onclick = () => {
        selected = i-1;
        render();
        byId("tools").scrollIntoView();
      };
      nav.append(button);
    });
    byId("tools").hidden = false;
    search.oninput = render;
    render();
  } catch {
    statusLine.textContent = "Menü yüklenemedi.";
    byId("retry").hidden = false;
    byId("retry").onclick = () => location.reload();
  }
}
load();
