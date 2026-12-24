function slugify(value, suffix = "") {
  const base = String(value || "").normalize("NFKD").toLowerCase()
    .replace(/\p{M}/gu, "").replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-/, "")
    .slice(0, 40 - suffix.length).replace(/-$/, "");
  return base ? base + suffix : "";
}

if (typeof module !== "undefined") module.exports = slugify;
