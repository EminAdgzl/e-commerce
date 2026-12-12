"""Kargo tarifelerini (PDF/TXT) tek bir JSON'a çevirir: tools/out/kargo.json

Yapı: { pazaryeri: { "kaynak", "kdv_dahil", "firmalar": { firma: { desi(str): fiyat } },
                     "desi_ustu": { firma: ek_fiyat_per_desi } } }
Sadece satırdaki sütun sayısı başlıktaki firma sayısına eşit olan satırlar tüm firmalar için alınır;
eksik sütunlu satırlarda yalnızca güvenilir olan ilk sütunlar (sol taraf) alınır.

Çalıştırma: python -I tools/kargo_parse.py
"""
import os, re, json
import pdfplumber

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
K = os.path.join(ROOT, "Kargo Fiyatları")
OUT = os.path.join(ROOT, "tools", "out", "kargo.json")


def num(s):
    s = s.replace("₺", "").strip()
    if re.match(r"^\d{1,3}(\.\d{3})*,\d+$", s):  # 1.234,56
        return float(s.replace(".", "").replace(",", "."))
    if re.match(r"^\d{1,3}(,\d{3})+\.\d+$", s):  # 1,234.56
        return float(s.replace(",", ""))
    if re.match(r"^\d+,\d+$", s):
        return float(s.replace(",", "."))
    return float(s)


def pdf_lines(path):
    with pdfplumber.open(path) as pdf:
        for pg in pdf.pages:
            for line in (pg.extract_text() or "").splitlines():
                yield line


def parse_table(lines, carriers, left_reliable):
    """left_reliable: eksik sütunlu satırlarda soldan kaç sütun güvenilir."""
    out = {c: {} for c in carriers}
    for line in lines:
        parts = line.split()
        if not parts or not parts[0].isdigit():
            continue
        try:
            vals = [num(p) for p in parts[1:]]
        except ValueError:
            continue
        desi = parts[0]
        if len(vals) == len(carriers):
            for c, v in zip(carriers, vals):
                out[c][desi] = v
        elif len(vals) >= left_reliable:
            for c, v in zip(carriers[:left_reliable], vals[:left_reliable]):
                out[c][desi] = v
    return {c: v for c, v in out.items() if v}


def check_monotonic(tab, name):
    for c, m in tab.items():
        ks = sorted(m, key=int)
        bad = [k for a, k in zip(ks, ks[1:]) if m[k] + 0.01 < m[a] * 0.98]
        if bad:
            print(f"  ! {name}/{c}: azalan değer desi {bad[:5]}")


data = {}

# --- Trendyol (KDV hariç) ---
tr_car = ["Aras", "DHL eCommerce", "Kolay Gelsin", "PTT", "Sürat", "TEX", "Yurtiçi", "CEVA", "Horoz"]
data["trendyol"] = {"kaynak": "trendyol.pdf · 5 Ekim 2026", "kdv_dahil": False,
                    "firmalar": parse_table(pdf_lines(os.path.join(K, "trendyol.pdf")), tr_car, 1),
                    "desi_ustu": {}}

# --- Hepsiburada (KDV hariç) ---
hb_car = ["Aras", "DHL", "hepsiJET", "Kolay Gelsin", "PTT", "Sürat", "Yurtiçi", "Ceva Tedarik", "Ceva Lojistik",
          "hepsiJET XL", "Horoz"]
data["hepsiburada"] = {"kaynak": "hepsiburada.pdf · 5 Ekim 2026", "kdv_dahil": False,
                       "firmalar": parse_table(pdf_lines(os.path.join(K, "hepsiburada.pdf")), hb_car, 1),
                       "desi_ustu": {}}

# --- idefix (KDV hariç, posta bedeli dahil) ---
id_car = ["Yurtiçi", "Sürat", "DHL eCommerce", "Aras", "PTT", "Hepsijet", "Horoz", "Ceva Lojistik", "Hepsijet XL",
          "Ceva Tedarik"]
data["idefix"] = {"kaynak": "idefix.pdf · 9 Kasım 2026", "kdv_dahil": False,
                  "firmalar": parse_table(pdf_lines(os.path.join(K, "idefix.pdf")), id_car, 4),
                  "desi_ustu": {}, "lojistik_min_desi": 30}

# --- N11 (txt, sekme ayraçlı) ---
n11 = {"kaynak": "n11.txt", "kdv_dahil": False, "firmalar": {}, "desi_ustu": {}}
with open(os.path.join(K, "n11.txt"), encoding="utf-8") as f:
    rows = [l.rstrip("\n").split("\t") for l in f if l.strip()]
hdr = rows[0][1:]
for c in hdr:
    n11["firmalar"][c.replace(" Kargo", "").replace(" e-Commerce", " eCommerce")] = {}
names = list(n11["firmalar"].keys())
for r in rows[1:]:
    key = r[0].strip()
    vals = [num(x) for x in r[1:]]
    if key == "+":
        n11["desi_ustu"] = dict(zip(names, vals))
        continue
    desi = "0" if key.lower() == "dosya" else key
    for c, v in zip(names, vals):
        n11["firmalar"][c][desi] = v
data["n11"] = n11

# --- PttAVM (KDV DAHİL; resimden elle aktarıldı, sayfa 1: 0-95 desi) ---
ptt_vals = [77.50, 78.75, 81.25, 82.50, 85.00, 86.25, 90.00, 103.75, 125.00, 131.25, 138.75, 143.75, 153.75, 158.75,
            165.00, 153.75, 156.25, 157.50, 168.75, 168.75, 168.75, 169.90, 169.90, 169.90, 169.90, 169.90, 194.90,
            194.90, 194.90, 194.90, 194.90, 199.90, 209.90, 207.90, 219.90, 229.90, 239.90, 287.50, 291.25, 301.25,
            303.75, 337.50, 343.75, 348.75, 353.75, 360.00, 365.00, 373.75, 378.75, 380.00, 390.00, 398.75, 410.00,
            421.25, 430.00, 442.50, 460.00, 467.50, 476.25, 492.50, 501.25, 512.50, 521.25, 532.50, 543.75, 557.50,
            568.75, 582.50, 590.00, 603.75, 615.00, 623.75, 635.00, 646.25, 656.25, 667.50, 681.25, 687.50, 706.25,
            712.50, 728.75, 737.50, 746.25, 758.75, 770.00, 778.75, 795.00, 803.75, 820.00, 828.75, 835.00, 851.25,
            860.00, 870.00, 885.00, 892.50]
# 0-0,5 desi → "0"; 0,5-1 → "1"; x,01-(x+1) → ceil
ptt = {"0": ptt_vals[0]}
for i, v in enumerate(ptt_vals[1:], start=1):
    ptt[str(i)] = v
data["pttavm"] = {"kaynak": "pttavm.pdf sayfa 1 (resimden aktarıldı, 0-95 desi)", "kdv_dahil": True,
                  "firmalar": {"PTT": ptt}, "desi_ustu": {}}

for mp, t in data.items():
    check_monotonic(t["firmalar"], mp)
    print(f"{mp:12} " + ", ".join(f"{c}:{len(v)}" for c, v in t["firmalar"].items()))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(data, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("→", OUT)
