// Generate directly linkable category pages with a readable first gallery before JS runs.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from "node:fs";
const read = path => readFileSync(path, "utf8");
const template = read("index.html");
const pages = JSON.parse(template.match(/id="catalog"[^>]*>([^<]+)/)[1]);
const base = template.match(/rel="canonical" href="([^"]+)"/)[1];
const manifest = JSON.parse(read("data/manifest.json"));
const names = new Map(JSON.parse(read("data/itemid2/itemData.json")).map(i => [i.itemID, i.description]));
const escape = str => str.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const urls = [];
mkdirSync("_site", {recursive:true});
for (const dir of ["app","chars","prime","fonts","data","LICENSE","README.md"]) {
  cpSync(dir, "_site/" + dir, {recursive:true});
}
for (const [key, page] of Object.entries(pages)) {
  const url = new URL(page.path, base).href;
  const privatePage = key === "favorites";
  if (!privatePage) urls.push(url);
  const ids = page.ids.length ? page.ids : (["chars","primes"].includes(key) ? manifest[key].slice(0,9) : []);
  const images = ids.map(id => {
    const src = key === "chars" ? "chars/" + id + ".png" :
      key === "primes" ? "prime/" + id :
      key === "profiles" ? "app/badges/" + id + ".png" : "app/featured/" + id + ".webp";
    if (!existsSync(src)) throw new Error("Missing gallery image: " + src);
    const name = key === "primes" ? "Prime " + id.match(/\d+/)[0] : names.get(id) || id;
    return {name,src};
  });
  const gallery = images.map(({src,name}) =>
    `<article class="card" data-kind="${({chars:"char",primes:"prime",profiles:"profile",pngs:"png"})[key] || "item"}"><a class="card-open" href="./${src}"><span class="card-thumb"><img src="./${src}" alt="Free Fire ${escape(name)}"></span><span class="card-title">${escape(name)}</span><span class="card-sub">View image</span></a></article>`
  ).join("\n");
  const schema = {
    "@context":"https://schema.org", "@type":"CollectionPage", name:page.title,
    description:page.description, url, isPartOf:{"@type":"WebSite",name:"FFICONS",url:base},
    image:images.map(i=>new URL(i.src,base).href)
  };
  let html = template.replaceAll(pages.items.title,page.title)
    .replaceAll(pages.items.description,page.description)
    .replaceAll('"' + base + '"','"' + url + '"')
    .replace(/(<script id="catalog"[^>]*>)[^<]+/, (_,tag)=>tag + JSON.stringify(pages))
    .replace('data-section="items"',`data-section="${key}"`)
    .replace('class="tab active"', 'class="tab"')
    .replace(`class="tab" data-tab="${key}"`,`class="tab active" data-tab="${key}" aria-current="page"`)
    .replace('aria-label="Gallery"></section>',`aria-label="Gallery">${gallery}</section>`)
    .replace('ld+json">{}</script>', 'ld+json">' + JSON.stringify(schema).replaceAll("<","\\u003c") + '</script>');
  if (privatePage) html = html.replace("index,follow,max-image-preview:large", "noindex,follow");
  writeFileSync("_site/" + (key === "items" ? "index.html" : page.path), html);
}
writeFileSync("_site/sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url=>`  <url><loc>${url}</loc></url>`).join("\n")}
</urlset>\n`);
