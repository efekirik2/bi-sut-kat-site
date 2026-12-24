const fs = require("node:fs");
const path = require("node:path");

// Yalnızca tarayıcıya gönderilecek dosyaları yayınla.
const output = path.join(__dirname, "dist");
fs.mkdirSync(output, {recursive:true});
for (const file of [
  "index.html", "login.html", "signup.html", "onboarding.html", "personel.html",
  "menu.html", "admin/masalar.html", "content/menu.json", "robots.txt", "sitemap.xml",
  "assets", "image"
]) {
  fs.cpSync(path.join(__dirname, file), path.join(output,file), {
    recursive:true, filter: src => !path.basename(src).startsWith(".")
  });
}
