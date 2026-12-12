"""Trendyol listesini fiziksel ürünlere grupla: renk ayıkla, ad sadeleştir, aynı ürünleri birleştir."""
import json, re, sys, os
from collections import defaultdict, OrderedDict
sp = sys.argv[1]
rows = json.load(open(os.path.join(sp, "ty_rows.json"), encoding="utf-8"))
meta = json.load(open(os.path.join(sp, "ty_meta.json"), encoding="utf-8"))

def up(s): return s.replace("i", "İ").replace("ı", "I").upper()
def low(s): return s.replace("I", "ı").replace("İ", "i").lower()

COLORS = ["SİYAH MERMER", "ATLANTİK ÇAM", "ATLANTİKÇAM", "SAFİR MEŞE", "SAFİRMEŞE", "ARNO MEŞE", "ARO DESENLİ", "ARNO DESENLİ",
          "ÇOK RENKLİ", "METAL GÖVDE BEYAZ", "KORDOBA RENK", "BEYAZ", "ANTRASİT", "ANTARSİT", "MEŞE", "CEVİZ", "CORDOBA", "KORDOBA",
          "ÇAM", "ARNO", "ARO", "SAFİR", "SİYAH", "KIRMIZI", "MAVİ", "PEMBE", "SARI", "YEŞİL", "RENKLİ", "GOLD", "METALBEYAZ", "MDF"]
SEP = r"[\s\-/,|–()]*"
COLOR_RE = re.compile(r"(?:" + SEP + r"(?:" + "|".join(re.escape(c) for c in COLORS) + r"|[A-ZÇĞİÖŞÜ]+ GÖVDE [A-ZÇĞİÖŞÜ]+ KAPAK|RMTY\d+)" + r")+" + SEP + r"$")

def split_color(name):
    n = re.sub(r"\s+", " ", name).strip()
    U = up(n)
    m = COLOR_RE.search(U)
    if not m or m.start() == 0: return n.strip(" -|"), ""
    base, tail = n[:m.start()], n[m.start():]
    tail = re.sub(r"RMTY\d+", "", tail, flags=re.I).strip(" -/,|–()")
    return base.strip(" -|,"), tail

for r in rows:
    pid = re.search(r"-p-(\d+)", r[2]).group(1)
    r.append(pid)
print(len(rows))

GENERIC = set(low(w) for w in """mutfak banyo çok metal dekoratif modern kahve çamaşır ayaklı tekerlekli vestiyer çocuk dolap beyaz mavi sarı pembe
unisex siyah plastik portmanto bilgisayar makina ikili yuvarlak kare üçgen new petek aynalı dolabı dolap raf kitaplık -vestiyer
pratik basic süper tek""".split())
FAMILY = [("tv", r"\bTV\b|TELEVİZYON"), ("komodin", r"KOMODİN"), ("sehpa", r"SEHPA|ZİGON"), ("masa", r"MASASI|MASA\b"),
          ("aski", r"PORTMANTO|VESTİYER|ASKI|ASKILIK|ELBİSE DOLABI"), ("raf", r"KİTAPLIK|RAF|DOLAB|DOLAP|DÜZENLEYİCİ|ORGANİZER|SAKSILIK|ÇİÇEKLİK|STAND|BANGO|AYAKKABILIK|KÖŞESİ")]
def family(U):
    best = None
    for f, rx in FAMILY:
        m = re.search(rx, U)
        if m and (best is None or m.start() < best[0]): best = (m.start(), f)
    return best[1] if best else "diger"
SPEC = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:'?\s*)(RAFLI|RAF|KATLI|SEPETLİ|SEPET|KAPAKLI|KAPAK|BÖLMELİ|CM|LÜ|LI|Lİ|'LÜ|'Lİ|'LI)\b")
UNIT = {"RAFLI": "raf", "RAF": "raf", "KATLI": "kat", "SEPETLİ": "sepet", "SEPET": "sepet", "KAPAKLI": "kapak", "KAPAK": "kapak",
        "BÖLMELİ": "bolme", "CM": "cm", "LÜ": "li", "LI": "li", "Lİ": "li", "'LÜ": "li", "'Lİ": "li", "'LI": "li"}
QUAL = ["ÜST", "ÜÇGEN", "YUVARLAK", "SET ALTI", "ERZAK", "DAR", "LARGE", "GENİŞ", "XXL", "XL", "SMALL", "KÖŞE", "METAL AYAKLI", "AYNALI", "TEKERLEKLİ", "ÇOK RAFLI"]
def specs(U):
    out = {}
    for n, u in SPEC.findall(U):
        out.setdefault(UNIT[u], n.replace(",", "."))
    for a, b in re.findall(r"\b(\d+)X(\d+)\b", U): out["olcu"] = f"{a}x{b}"
    return out
def quals(U): return tuple(q for q in QUAL if re.search(r"(?<![A-ZÇĞİÖŞÜ])" + q + r"(?![A-ZÇĞİÖŞÜ])", U))
def model_of(base):
    w = base.split()[0] if base.split() else ""
    w = w.strip("-'")
    if not w or re.match(r"^\d", w) or low(w) in GENERIC: return ""
    U = up(base)
    for city in ["İSTANBUL", "ISTANBUL", "LONDRA", "PARİS", "ROMA"]:
        if re.match(r"^ELİT\s+" + city, U): return "elit " + low(city).replace("ıstanbul", "istanbul")
    if low(w) in ("ıstanbul", "istanbul"): return "istanbul"
    return low(w).replace("solévo", "solevo")

items = []
for cat, name, url, pid in rows:
    base, color = split_color(name)
    U = up(base)
    items.append(dict(cat=cat, name=name, url=url.split("?")[0], pid=pid, base=base, color=color, U=U,
                      model=model_of(base), fam=family(U), spec=specs(U), qual=quals(U), meta=meta.get(pid, {})))
json.dump([{k: v for k, v in it.items() if k != "U"} for it in items], open(os.path.join(sp, "ty_items.json"), "w", encoding="utf-8"), ensure_ascii=False)

INNER_COLOR = re.compile(r"(?<![A-ZÇĞİÖŞÜ])(?:ATLANTİK ÇAM|BEYAZ|ANTRASİT|MEŞE|CEVİZ|CORDOBA|KORDOBA|SİYAH|MAVİ|PEMBE|SARI)(?![A-ZÇĞİÖŞÜ])")
MODEL_QUALS = {"aski": ["ÜST"], "raf": ["ÜST", "SET ALTI", "ERZAK", "DAR", "LARGE", "XXL", "XL", "KÖŞE"], "sehpa": ["ÜÇGEN", "YUVARLAK", "METAL AYAKLI"],
               "tv": ["ÇOK RAFLI"], "masa": [], "komodin": [], "diger": []}
buckets = OrderedDict()
for it in items:
    U = INNER_COLOR.sub("", it["U"])
    it["U2"] = re.sub(r"\s+", " ", U).strip()
    if it["model"]:
        q = tuple(x for x in it["qual"] if x in MODEL_QUALS[it["fam"]])
        bk = ("M", it["model"], it["fam"], q)
    else:
        bk = ("G", it["fam"], tuple(sorted(it["spec"].items())), it["qual"]) if it["spec"] else ("N", re.sub(r"[^A-ZÇĞİÖŞÜ0-9]", "", it["U2"].split("|")[0]))
    buckets.setdefault(bk, []).append(it)

def compat(a, b): return all(a[k] == b[k] for k in a.keys() & b.keys())
groups = []
for bk, its in buckets.items():
    gs = []  # [specs-union, items]
    for it in sorted(its, key=lambda x: -len(x["spec"])):
        ok = [g for g in gs if compat(g[0], it["spec"])]
        if len(ok) == 1 or (ok and it["spec"]):
            ok[0][0].update(it["spec"]); ok[0][1].append(it)
        else:
            gs.append([dict(it["spec"]), [it]])
    groups += [g[1] for g in gs]

NOUN = re.compile(r"(?<![A-ZÇĞİÖŞÜ])(KİTAPLIK|DOLABI|DOLAP|RAFI|RAF|SEHPASI|SEHPA|MASASI|PORTMANTO|VESTİYER|SAKSILIK|ASKILIK|ASKISI|ASKI|AYAKKABILIK|KOMODİN|ÜNİTESİ|DÜZENLEYİCİ|STANDI|ORGANİZER|BANGOSU|ZİGON)(?![A-ZÇĞİÖŞÜ])(\s+(?:TAKIMI|SETİ|ÜNİTESİ|SEHPA|SEHPASI))?")
KEEP_UP = {"TV", "XL", "XXL", "PC", "MDF", "C"}
def tcase(s):
    out = []
    for w in s.split(" "):
        if up(w) in KEEP_UP: out.append(up(w)); continue
        if w.isupper() or w.islower() or (w[:1].islower()):
            lw = low(w); out.append(lw[:1].replace("i", "İ").upper() + lw[1:] if lw else lw)
        else: out.append(w)
    return " ".join(out)
def nice_name(g):
    cands = sorted(g, key=lambda it: len(it["base"].split("|")[0]))
    b = cands[0]["base"].split("|")[0].strip()
    U = up(b)
    U2 = INNER_COLOR.sub("§" * 1, U)
    m = NOUN.search(U)
    if m: b = b[:m.end()]
    b = re.sub(r"\s+", " ", b).strip(" -,")
    b = re.sub(r"(?i)\s+(?:beyaz|antrasit|meşe|ceviz|cordoba|kordoba|atlantik çam)(?=\s)", "", " " + b + " ").strip()
    return tcase(b)

# ---------- elle düzeltmeler (ty_rules.py) ----------
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ty_rules import SPLIT, MERGE, RENAME

def find(rx):
    return [g for g in groups if any(re.search(rx, it["name"]) for it in g)]
forced = {}
for rx, nm in SPLIT:
    taken = []
    for g in groups:
        taken += [it for it in g if re.search(rx, it["name"])]
        g[:] = [it for it in g if not re.search(rx, it["name"])]
    if not taken: print("SPLIT eşleşmedi:", rx)
    tgt = next((g for g in groups if forced.get(id(g)) == nm), None)
    if tgt is None:
        groups.append(taken); forced[id(taken)] = nm
    else:
        tgt += taken
groups = [g for g in groups if g]
for rxs in MERGE:
    gs = []
    for rx in rxs:
        f = find(rx)
        if not f: print("MERGE eşleşmedi:", rx)
        gs += [g for g in f if all(g is not x for x in gs)]
    for g in gs[1:]:
        gs[0] += g; g.clear()
    groups = [g for g in groups if g]
names = {}
for rx, nm in RENAME:
    f = find(rx)
    if not f: print("RENAME eşleşmedi:", rx)
    for g in f:
        if id(g) not in forced: names[id(g)] = nm

def post(n):
    n = re.sub(r"(\d+) ?Cm\b", r"\1 cm", n)
    SUF = {"1": "li", "2": "li", "3": "lü", "4": "lü", "5": "li", "6": "lı", "7": "li", "8": "li", "9": "lu", "0": "lu"}
    n = re.sub(r"(\d)\s*'?\s*[Ll][ÜüIıİiUu]\b", lambda m: m.group(1) + "'" + SUF[m.group(1)], n)
    n = re.sub(r"^(\S+) Katlı Basamak", r"\1 Çok Katlı Basamak", n)
    return n.replace("Lılly", "Lilly")

out = []
for g in groups:
    out.append({"name": post(forced.get(id(g)) or names.get(id(g)) or nice_name(g)), "category": max(sorted(set(i["cat"] for i in g)), key=lambda c: (sum(1 for i in g if i["cat"] == c), c == "Kitaplık")),
                "rows": [rows.index([i["cat"], i["name"], i["url"] if False else r[2], i["pid"]]) if False else i["pid"] for i in g],
                "items": [{"ad": i["name"], "renk": tcase(i["color"]), "link": i["url"], "kategori": i["cat"]} for i in g]})
json.dump(out, open(os.path.join(sp, "ty_groups.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
with open(os.path.join(sp, "ty_groups.txt"), "w", encoding="utf-8") as f:
    for i, g in enumerate(out):
        f.write(f"#{i} {g['name']}  [{g['category']}] ({len(g['items'])})\n")
        for it in g["items"]: f.write(f"      - {it['ad']}\n")
print("groups", len(out))
