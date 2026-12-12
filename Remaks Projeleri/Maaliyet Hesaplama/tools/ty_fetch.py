import json, re, sys, time, urllib.request, concurrent.futures as cf, os
sp = sys.argv[1]
rows = json.load(open(os.path.join(sp, "ty_rows.json"), encoding="utf-8"))
out_path = os.path.join(sp, "ty_meta.json")
meta = json.load(open(out_path, encoding="utf-8")) if os.path.exists(out_path) else {}
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
def get(url):
    pid = re.search(r"-p-(\d+)", url).group(1)
    if pid in meta and meta[pid].get("img"): return pid, meta[pid]
    err = ""
    for attempt in range(6):
        try:
            time.sleep(1.6)
            req = urllib.request.Request(url.split("?")[0], headers={"User-Agent": UA, "Accept-Language": "tr-TR,tr"})
            html = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
            og = re.search(r'og:image" content="([^"]+)', html)
            g = re.search(r'"productGroupId":(\d+)', html)
            pc = re.search(r'"productCode":"([^"]*)"', html)
            bc = re.search(r'"barcode":"([^"]*)"', html)
            nm = re.search(r'<h1[^>]*>(.*?)</h1>', html, re.S)
            return pid, {"img": og.group(1) if og else None, "group": g.group(1) if g else None,
                         "code": pc.group(1) if pc else None, "barcode": bc.group(1) if bc else None}
        except Exception as e:
            err = str(e)
            time.sleep(90 if "429" in err else 5)
    return pid, {"img": None, "err": err}
with cf.ThreadPoolExecutor(1) as ex:
    for i, (pid, m) in enumerate(ex.map(lambda r: get(r[2]), rows)):
        meta[pid] = m
        if i % 20 == 0:
            json.dump(meta, open(out_path, "w", encoding="utf-8"), ensure_ascii=False); print(i, flush=True)
json.dump(meta, open(out_path, "w", encoding="utf-8"), ensure_ascii=False)
print("done", len(meta), sum(1 for v in meta.values() if v.get("img")))
