"""Gruplar + görseller → tools/out/trendyol_urunler.json (sisteme aktarılacak ürün listesi)."""
import json, os, sys
sp, out = sys.argv[1], sys.argv[2]
groups = json.load(open(os.path.join(sp, "ty_groups.json"), encoding="utf-8"))
meta = json.load(open(os.path.join(sp, "ty_meta.json"), encoding="utf-8"))
res = []
for g in groups:
    variants = []
    for pid, it in zip(g["rows"], g["items"]):
        variants.append({"ad": it["ad"], "renk": it["renk"], "link": it["link"], "gorsel": meta.get(pid, {}).get("img"), "kategori": it["kategori"]})
    img = next((v["gorsel"] for v in variants if v["gorsel"]), None)
    res.append({"name": g["name"], "category": g["category"], "image_url": img, "variants": variants})
res.sort(key=lambda p: (p["category"], p["name"]))
json.dump(res, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(res), "ürün;", sum(1 for p in res if p["image_url"]), "görselli;", sum(len(p["variants"]) for p in res), "ilan")
