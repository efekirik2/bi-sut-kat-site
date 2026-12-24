"use strict";

function drawMenuCode(canvas, url) {
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const count = qr.getModuleCount();
  const scale = Math.ceil(1024 / (count + 8));
  canvas.width = canvas.height = (count + 8) * scale;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = "black";
  for (let y=0; y<count; y++) {
    for (let x=0; x<count; x++) {
      if (qr.isDark(y,x)) ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
    }
  }
}

function openMenuCode() {
  const picker=document.getElementById("code-table");
  picker.replaceChildren(new Option("Genel menü · sipariş kapalı",""));
  for(const t of lastTables) if(t.qr_key) picker.add(new Option("Masa · "+t.name,t.id));
  picker.onchange=()=>updateMenuCode(lastTables.find(t=>t.id===picker.value));
  updateMenuCode();
  document.getElementById("menu-code").showModal();
}
function updateMenuCode(table) {
  const dialog = document.getElementById("menu-code");
  const url = new URL("/r/" + encodeURIComponent(restaurant.slug), location.origin).href + (table ? "#masa="+table.qr_key : "");
  const canvas = dialog.querySelector("canvas");
  const field = dialog.querySelector("input");
  const message = dialog.querySelector("[role=status]");
  const local = ["localhost","127.0.0.1","[::1]"].includes(location.hostname);
  field.value = url;
  dialog.querySelector("h2").textContent = restaurant.name + (table ? " · "+table.name : "");
  dialog.querySelector("a").href = url;
  dialog.querySelector("small").hidden = !local;
  message.textContent = "";
  drawMenuCode(canvas,url);
  dialog.querySelector("[data-copy]").onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      message.textContent = "Bağlantı kopyalandı.";
    } catch {
      field.select();
      message.textContent = "Bağlantıyı seçip kopyalayabilirsiniz.";
    }
  };
  dialog.querySelector("[data-download]").onclick = () => {
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = restaurant.slug + (table ? "-"+table.name : "") + "-menu.png";
    link.click();
  };
  dialog.querySelector("[data-print]").onclick = () => window.print();

}
