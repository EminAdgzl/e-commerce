"""Faz 1 - Mükerrer ayıklama, ilan eşleştirme ve rapor.

Girdi : tools/out/faz1_data.json (faz1_parse.py çıktısı)
        ürünler-trendyoldan aktif ürünler çekildi.xlsx
Çıktı : Faz1_Veri_Temizleme_Raporu.xlsx  (proje kök klasörü)
        tools/out/faz1_clean.json          (sonraki fazlar için)

Çalıştırma: python -I tools/faz1_build.py
"""
import os, re, json, math, collections, unicodedata
import pandas as pd
from rapidfuzz import fuzz
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "tools", "out")
LISTING_FILE = os.path.join(ROOT, "ürünler-trendyoldan aktif ürünler çekildi.xlsx")
REPORT = os.path.join(ROOT, "Faz1_Veri_Temizleme_Raporu.xlsx")

d = json.load(open(os.path.join(OUT, "faz1_data.json"), encoding="utf-8"))
blocks = d["blocks"]


def fold(s):
    s = str(s).replace("i", "İ").replace("ı", "I").upper().replace("İ", "I")
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if not unicodedata.combining(c))


def tokens(s):
    s = re.sub(r"[^A-Z0-9 ]", " ", fold(s))
    return [t for t in s.split() if len(t) > 1 or t.isdigit()]


KATEGORI_MAP = [("ÇAMAŞIR", "Çamaşır Makinesi Dolabı"), ("KİTAPLIK", "Kitaplık"), ("ÇOK AMAÇLI", "Çok Amaçlı Dolap"),
                 ("SEPETLİ", "Sepetli Dolap"), ("ZİGON", "Zigon & Yan Sehpa"), ("ORTA SEHPA", "Orta Sehpa"),
                 ("ZAMBAK", "Zambak Seri"), ("ASKILIK", "Askılık & Ayakkabılık"), ("AYAKKABI", "Askılık & Ayakkabılık"),
                 ("PORTMANTO", "Portmanto"), ("ÇALIŞMA", "Çalışma Masası"), ("YEMEK", "Yemek Masası"),
                 ("TV", "TV Sehpası"), ("KOMODİN", "Komodin"), ("BANYO", "Banyo Dolabı"), ("ÇOCUK", "Çocuk Aktivite")]


def kategori(b):
    s = b["sayfa"].upper()
    for key, name in KATEGORI_MAP:
        if key in s:
            return name
    return b["sayfa"]


# ---------- 1) maliyet ayrıştırma: kârsız maliyet / kâr ----------
def cost_parts(b):
    kalem = sum(x["tutar"] or 0 for x in b["kalemler"] if x["tip"] != "isletme_kari")
    kar = sum(x["tutar"] or 0 for x in b["kalemler"] if x["tip"] == "isletme_kari")
    pak = sum(x["tutar"] or 0 for x in b["kalemler"] if x["tip"] == "iscilik")
    iade = sum(x["tutar"] or 0 for x in b["kalemler"] if x["tip"] == "iade")
    for o in b["ek_oranlar"]:
        t = o["tutar"] if isinstance(o["tutar"], (int, float)) else 0
        if abs(o["oran"] - 0.25) < 0.02:
            kar += t
        elif abs(o["oran"] - 0.20) < 0.03:
            pak += t
            kalem += t
        elif abs(o["oran"] - 0.05) < 0.01:
            iade += t
            kalem += t
        else:
            kalem += t
    malzeme = sum(x["tutar"] or 0 for x in b["kalemler"] if x["tip"] in ("parca", "metal", "hirdavat", "koli"))
    return {"malzeme": round(malzeme, 2), "paketleme": round(pak, 2), "iade": round(iade, 2),
            "kar": round(kar, 2), "maliyet_karsiz": round(kalem, 2)}


def uyarilar(b, cp):
    u = []
    if b["excel_toplam"] is None:
        u.append("Excel toplamı hesaplanmamış")
    if not b["hirdavat_var"]:
        u.append("Hırdavat kalemi yok")
    elif not b["hirdavat_tutar"]:
        u.append("Hırdavat 0 TL (kırık bağlantı?)")
    if not any(x["tip"] == "koli" and x["tutar"] for x in b["kalemler"]):
        u.append("Koli fiyatı yok/0")
    if cp["paketleme"] == 0:
        u.append("Paketleme işçiliği yok")
    if any(x["tutar"] is None and x["tip"] in ("parca", "metal") for x in b["kalemler"]):
        u.append("Tutarı boş parça var")
    return u


# ---------- 2) mükerrer ayıklama: en yeni dosya kazanır ----------
def recency(b):
    return (b["dosya_tarihi"], b["sayfa_tarihi"] or "", b["blok_tarihi"] or "", -b["grup_sutun"])


groups = collections.defaultdict(list)
for b in blocks:
    groups[b["anahtar"]].append(b)

models, conflicts = [], []
for key, lst in groups.items():
    lst.sort(key=recency, reverse=True)
    complete = [x for x in lst if x["excel_toplam"] is not None]
    win = complete[0] if complete else lst[0]
    note = ""
    if win is not lst[0]:
        note = "En yeni kayıt eksik hesaplanmış; en yeni TAM kayıt alındı"
    cp = cost_parts(win)
    m = dict(win)
    m.update(cp)
    m["kategori"] = kategori(win)
    m["uyarilar"] = uyarilar(win, cp)
    m["kopya_sayisi"] = len(lst) - 1
    m["secim_notu"] = note
    models.append(m)
    for other in lst:
        if other is win:
            continue
        a, o = win["excel_toplam"], other["excel_toplam"]
        diff = round((a - o) / o * 100, 1) if (a and o) else None
        conflicts.append({"model": win["ad"], "kazanan": f'{win["dosya"]} › {win["sayfa"]} › {win["hucre"]}',
                          "kazanan_tutar": a, "elenen": f'{other["dosya"]} › {other["sayfa"]} › {other["hucre"]}',
                          "elenen_tutar": o, "fark_yuzde": diff,
                          "elenen_tarih": other["dosya_tarihi"], "kazanan_tarih": win["dosya_tarihi"],
                          "not": note})

models.sort(key=lambda m: (m["kategori"], m["ad"]))
for i, m in enumerate(models, 1):
    m["model_id"] = f"M{i:04d}"

# ---------- 3) Trendyol ilanlarını modellere eşleştir ----------
df = pd.read_excel(LISTING_FILE, sheet_name="Ürünler")
df["Tedarikçi Stok Kodu"] = df["Tedarikçi Stok Kodu"].fillna("").map(str)

GENERIC_EXTRA = {"VE", "ILE", "ICIN", "CM", "LU", "LI", "LUK", "LIK", "REMAKS", "VESTIYER", "MODERN", "SIK",
                 "FONKSIYONEL", "DEKORATIF", "TUM", "RENKLER", "ADET", "SET", "SETI"}
model_toks = {m["model_id"]: [t for t in tokens(m["ad"]) if t not in GENERIC_EXTRA] for m in models}
docs = list(model_toks.values()) + [tokens(n) for n in df["Ürün Adı"].fillna("")]
dfreq = collections.Counter(t for doc in docs for t in set(doc))
N = len(docs)
idf = {t: math.log((N + 1) / (c + 0.5)) for t, c in dfreq.items()}


def tok_match(t, pool):
    if t in pool:
        return True
    if len(t) >= 4 and not t.isdigit():
        return any(len(p) >= 4 and fuzz.ratio(t, p) >= 88 for p in pool)
    return False


def score(mtoks, ltoks):
    if not mtoks:
        return 0, 0
    pool = set(ltoks)
    tot = sum(idf.get(t, 1) for t in mtoks)
    hit = sum(idf.get(t, 1) for t in mtoks if tok_match(t, pool))
    # model adındaki sayı listede farklı bir sayıyla çelişiyorsa ceza
    mnums = {t for t in mtoks if t.isdigit()}
    lnums = {t for t in ltoks if t.isdigit()}
    if mnums and lnums and not (mnums & lnums):
        hit *= 0.5
    return hit / tot, hit


matches = []
for _, r in df.iterrows():
    lt = tokens(r["Ürün Adı"] if isinstance(r["Ürün Adı"], str) else "")
    cands = []
    for m in models:
        cov, mass = score(model_toks[m["model_id"]], lt)
        if cov > 0:
            cands.append((cov, mass, m))
    cands.sort(key=lambda x: (round(x[0], 2), x[1]), reverse=True)
    best = cands[0] if cands else None
    second = cands[1] if len(cands) > 1 else None
    if best and best[0] >= 0.99 and best[1] >= 4 and not (second and round(second[0], 2) >= 0.99
                                                            and abs(second[1] - best[1]) < 0.5):
        durum = "Güçlü öneri"
    elif best and best[0] >= 0.6:
        durum = "Zayıf öneri"
    else:
        durum = "Eşleşmedi"
    sk = r["Tedarikçi Stok Kodu"]
    mp = re.search(r"-(\d)P-", sk)
    matches.append({
        "barkod": str(r["Barkod"]), "stok_kodu": sk, "model_kodu": r["Model Kodu"], "ad": r["Ürün Adı"],
        "kategori": r["Kategori İsmi"], "marka": r["Marka"], "renk": r["Ürün Rengi"],
        "fiyat": r["Trendyolda Satılacak Fiyat (KDV Dahil)"], "komisyon": r["Komisyon Oranı"],
        "desi": r["Desi"] if pd.notna(r["Desi"]) and r["Desi"] > 0 else None,
        "paket": int(mp.group(1)) if mp else None,
        "tip": "Fason" if sk.startswith("RMKFSN") else "Kendi üretim",
        "oneri": best[2]["model_id"] if best and durum != "Eşleşmedi" else None,
        "oneri_ad": best[2]["ad"] if best and durum != "Eşleşmedi" else None,
        "skor": round(best[0] * 100) if best else 0,
        "oneri2": f'{second[2]["model_id"]} · {second[2]["ad"]}' if second and second[0] >= 0.6 else None,
        "durum": durum if not sk.startswith("RMKFSN") else "Fason (alış fiyatı bekleniyor)",
    })

# ---------- 4) Excel raporu ----------
HDR = PatternFill("solid", fgColor="1F3A5F")
WARN = PatternFill("solid", fgColor="FFF4CE")
BAD = PatternFill("solid", fgColor="FDE2E1")
OK = PatternFill("solid", fgColor="E3F4E8")
TL = '#,##0.00 "₺"'


def sheet(wb, title, headers, rows, widths=None, money=(), pct=()):
    ws = wb.create_sheet(title)
    ws.append(headers)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = HDR
        c.alignment = Alignment(vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 32
    for r in rows:
        ws.append(r)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    for i, h in enumerate(headers, 1):
        col = get_column_letter(i)
        ws.column_dimensions[col].width = (widths or {}).get(h, max(10, min(45, len(h) + 4)))
        if h in money:
            for c in ws[col][1:]:
                c.number_format = TL
        if h in pct:
            for c in ws[col][1:]:
                c.number_format = '0.0"%"'
    return ws


wb = Workbook()
ozet = wb.active
ozet.title = "Özet"
n_auto = sum(1 for x in matches if x["durum"] == "Güçlü öneri")
n_chk = sum(1 for x in matches if x["durum"] == "Zayıf öneri")
n_none = sum(1 for x in matches if x["durum"] == "Eşleşmedi")
n_fsn = sum(1 for x in matches if x["tip"] == "Fason")
warn_cnt = collections.Counter(u for m in models for u in m["uyarilar"])
lines = [
    ("REMAKS MOBİLYA · FAZ 1 VERİ TEMİZLEME RAPORU", None),
    (f"Oluşturma: {d['olusturma']}", None),
    ("", None),
    ("ESKİ EXCEL'LER", None),
    ("Okunan maliyet bloğu", len(blocks)),
    ("Benzersiz model (mükerrerler ayıklandı)", len(models)),
    ("Elenen kopya kayıt", len(conflicts)),
    ("Kural", "Aynı isimli kayıtlarda en yeni dosya kazanır (en yeni kayıt hesaplanmamışsa en yeni TAM kayıt)"),
    ("", None),
    ("UYARILAR (model sayısı)", None),
] + [(k, v) for k, v in warn_cnt.most_common()] + [
    ("", None),
    ("%20 / %25 / %5 ÇÖZÜMLEMESİ", None),
    ("%20", "Paketleme işçiliği (8 üründe etiketli; %20 satırı olan ürünlerde ayrı paketleme kalemi yok)"),
    ("%25", "KÂR (HOOK bloğunda 'KAAR' etiketli). Excel 'genel toplam'ı kâr içeriyor!"),
    ("%5", "İade payı (HOOK bloğunda 'İADE' etiketli)"),
    ("Sonuç", "Yeni sistemde maliyet = malzeme + paketleme + iade. Kâr, hedef marjdan gelecek (çift sayılmaması için)."),
    ("", None),
    ("TRENDYOL İLAN EŞLEŞTİRME", None),
    ("Toplam aktif ilan", len(matches)),
    ("Güçlü öneri (yine de kontrol edin)", n_auto),
    ("Zayıf öneri (mutlaka kontrol)", n_chk),
    ("Eşleşmedi (eski Excel'lerde reçetesi yok)", n_none),
    ("Fason (alış fiyatı bekleniyor)", n_fsn),
    ("", None),
    ("SEKMELER", None),
    ("Modeller", "Temiz model listesi; kârsız maliyet ve uyarılar"),
    ("Reçete Kalemleri", "Her modelin parça/hırdavat/koli kalemleri"),
    ("Çakışmalar", "Elenen kopyalar ve tutar farkları"),
    ("İlan Eşleştirme", "Trendyol ilanı → önerilen model. 'Onay' sütununu doldurun"),
    ("Koli Listesi", f"Kutsal koli listesi ({d['koli_kaynak']}); ölçüden hesaplanan desi"),
    ("Hammadde Fiyatları", "Dosya bazında hammadde fiyat sayfaları"),
    ("Hırdavat Setleri", "HIRDAVAT GRUBU.xlsx › ÖZET; 0 ve #REF! olanlar işaretli"),
]
for a, b in lines:
    ozet.append([a, b])
ozet["A1"].font = Font(bold=True, size=14, color="1F3A5F")
for row in ozet.iter_rows():
    if row[0].value and row[1].value is None and row[0].row > 2:
        row[0].font = Font(bold=True, color="1F3A5F")
ozet.column_dimensions["A"].width = 44
ozet.column_dimensions["B"].width = 110

ws = sheet(wb, "Modeller",
           ["Model ID", "Model adı", "Kategori", "Malzeme + koli", "Paketleme", "İade", "Maliyet (kârsız)",
            "Excel'deki kâr", "Excel genel toplam", "Uyarılar", "Kalem", "Kopya", "Kaynak dosya", "Sayfa",
            "Hücre", "Dosya tarihi", "Format", "Seçim notu"],
           [[m["model_id"], m["ad"], m["kategori"], m["malzeme"], m["paketleme"], m["iade"], m["maliyet_karsiz"],
             m["kar"], m["excel_toplam"], " · ".join(m["uyarilar"]), len(m["kalemler"]), m["kopya_sayisi"],
             m["dosya"], m["sayfa"], m["hucre"], m["dosya_tarihi"], m["format"], m["secim_notu"]] for m in models],
           widths={"Model adı": 42, "Uyarılar": 50, "Kaynak dosya": 40, "Sayfa": 24, "Kategori": 22},
           money=("Malzeme + koli", "Paketleme", "İade", "Maliyet (kârsız)", "Excel'deki kâr", "Excel genel toplam"))
for row in ws.iter_rows(min_row=2):
    if row[9].value:
        row[9].fill = BAD if ("hesaplanmamış" in row[9].value or "kırık" in row[9].value) else WARN

rows = []
for m in models:
    for it in m["kalemler"]:
        rows.append([m["model_id"], m["ad"], it["ad"], it["tip"], it["olcu"], it["miktar"], it["adet"], it["bant_m"],
                     it["birim_fiyat"], it["bant_fiyat"], it["tutar"], it.get("koli_kod"), it["hucre"]])
sheet(wb, "Reçete Kalemleri",
      ["Model ID", "Model adı", "Kalem", "Tip", "Ölçü", "Miktar (m²/m)", "Adet", "Bant (m)", "Birim fiyat",
       "Bant fiyatı", "Tutar", "Koli kodu", "Hücre"], rows,
      widths={"Model adı": 36, "Kalem": 32}, money=("Birim fiyat", "Bant fiyatı", "Tutar"))

ws = sheet(wb, "Çakışmalar",
           ["Model", "Kazanan kaynak", "Kazanan tutar", "Kazanan tarih", "Elenen kaynak", "Elenen tutar",
            "Elenen tarih", "Fark %", "Not"],
           [[c["model"], c["kazanan"], c["kazanan_tutar"], c["kazanan_tarih"], c["elenen"], c["elenen_tutar"],
             c["elenen_tarih"], c["fark_yuzde"], c["not"]] for c in conflicts],
           widths={"Model": 38, "Kazanan kaynak": 55, "Elenen kaynak": 55, "Not": 40},
           money=("Kazanan tutar", "Elenen tutar"), pct=("Fark %",))
for row in ws.iter_rows(min_row=2):
    v = row[7].value
    if v is not None and abs(v) >= 20:
        row[7].fill = BAD

ws = sheet(wb, "İlan Eşleştirme",
           ["Durum", "Onay (E/H veya Model ID)", "Barkod", "Tedarikçi stok kodu", "Ürün adı (Trendyol)", "Kategori",
            "Marka", "Renk", "Satış fiyatı", "Komisyon %", "Desi", "Paket", "Tip", "Önerilen model", "Önerilen model adı",
            "Skor", "2. öneri"],
           [[x["durum"], None, x["barkod"], x["stok_kodu"], x["ad"], x["kategori"], x["marka"], x["renk"], x["fiyat"],
             x["komisyon"], x["desi"], x["paket"], x["tip"], x["oneri"], x["oneri_ad"], x["skor"], x["oneri2"]]
            for x in sorted(matches, key=lambda x: (x["durum"], x["kategori"] or "", x["ad"] or ""))],
           widths={"Ürün adı (Trendyol)": 55, "Önerilen model adı": 38, "2. öneri": 40, "Durum": 16,
                   "Onay (E/H veya Model ID)": 14, "Tedarikçi stok kodu": 22},
           money=("Satış fiyatı",))
for row in ws.iter_rows(min_row=2):
    row[0].fill = {"Güçlü öneri": OK, "Zayıf öneri": WARN}.get(row[0].value, BAD)

sheet(wb, "Koli Listesi", ["Kod", "Tür", "Ad", "Ölçü (mm)", "Desi (hesaplanan)", "Son fiyat"],
      [[k["kod"], k["tur"], k["ad"], k["olcu_mm"], k["desi"], k["son_fiyat"]] for k in d["koli"].values()],
      widths={"Ad": 40, "Ölçü (mm)": 24}, money=("Son fiyat",))

rows = [[f, h["ad"], h["fiyat"], h["satir"]] for f, lst in d["hammadde"].items() for h in lst]
sheet(wb, "Hammadde Fiyatları", ["Dosya", "Hammadde", "Fiyat", "Satır"], rows,
      widths={"Dosya": 42, "Hammadde": 36}, money=("Fiyat",))

ws = sheet(wb, "Hırdavat Setleri", ["Ürün", "Tutar", "Hata", "Hücre"],
           [[h["ad"], h["tutar"], h["hata"], h["hucre"]] for h in d["hirdavat"]],
           widths={"Ürün": 40}, money=("Tutar",))
for row in ws.iter_rows(min_row=2):
    if row[2].value or not row[1].value:
        row[1].fill = BAD

wb.save(REPORT)
json.dump({"models": models, "conflicts": conflicts, "matches": matches, "koli": d["koli"],
           "hammadde": d["hammadde"], "hirdavat": d["hirdavat"]},
          open(os.path.join(OUT, "faz1_clean.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1, default=str)

print(f"Blok {len(blocks)} → model {len(models)} (elenen {len(conflicts)})")
print(f"İlan {len(matches)}: otomatik {n_auto}, kontrol {n_chk}, eşleşmedi {n_none}, fason {n_fsn}")
print("Uyarılar:", dict(warn_cnt))
print("Rapor:", REPORT)
