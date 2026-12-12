"""Her ürün grubu için tek görsel çeker — yavaş ve nazik (4 sn arayla; 429 gelirse 5 dk bekler)."""
import json, os, re, sys, time, urllib.request, urllib.error
sp = sys.argv[1]
groups = json.load(open(os.path.join(sp, "ty_groups.json"), encoding="utf-8"))
mp = os.path.join(sp, "ty_meta.json")
meta = json.load(open(mp, encoding="utf-8")) if os.path.exists(mp) else {}
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "tr-TR,tr"})
    html = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
    og = re.search(r'og:image" content="([^"]+)', html)
    pc = re.search(r'"productCode":"([^"]*)"', html)
    return {"img": og.group(1) if og else None, "code": pc.group(1) if pc else None}

todo = [g for g in groups if not any(meta.get(pid, {}).get("img") for pid in g["rows"])]
print("görseli eksik grup:", len(todo), flush=True)
backoff = 0
for n, g in enumerate(todo):
    for pid, it in zip(g["rows"], g["items"]):
        while True:
            time.sleep(4)
            try:
                meta[pid] = fetch(it["link"]); break
            except urllib.error.HTTPError as e:
                if e.code == 429:
                    backoff += 1
                    if backoff > 6: print("sınır kalkmadı, duruyorum", flush=True); json.dump(meta, open(mp, "w", encoding="utf-8"), ensure_ascii=False); sys.exit(2)
                    print("429 — 5 dk bekleniyor", flush=True); time.sleep(300); continue
                meta[pid] = {"img": None, "err": str(e)}; break
            except Exception as e:
                meta[pid] = {"img": None, "err": str(e)}; break
        if meta[pid].get("img"): break
    if n % 10 == 0:
        json.dump(meta, open(mp, "w", encoding="utf-8"), ensure_ascii=False); print(n, g["name"], flush=True)
json.dump(meta, open(mp, "w", encoding="utf-8"), ensure_ascii=False)
left = [g["name"] for g in groups if not any(meta.get(pid, {}).get("img") for pid in g["rows"])]
print("bitti; görselsiz kalan:", len(left), left[:20], flush=True)
