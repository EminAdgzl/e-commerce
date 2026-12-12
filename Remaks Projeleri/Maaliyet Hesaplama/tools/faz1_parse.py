"""Faz 1 - Eski maliyet Excel'lerini ayrıştırır.

Çıktı: tools/out/faz1_data.json
  - blocks: her maliyet bloğu (ürün) + kalemleri
  - koli:   Kutsal koli listesi (kod, ad, ölçü, desi, son fiyat)
  - hammadde: en yeni HAMMADDE FİYAT sayfası
  - hirdavat: HIRDAVAT GRUBU / ÖZET

Çalıştırma:  python -I tools/faz1_parse.py
"""
import os, re, json, glob, datetime, unicodedata
import openpyxl
from openpyxl.utils import get_column_letter as L

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "Maaliyet Eski Veri Karmaşası")
OUT = os.path.join(ROOT, "tools", "out")
os.makedirs(OUT, exist_ok=True)

SKIP_SHEET_PREFIX = ("HAMMADDE", "KOLİ", "ÖZET", "HIRDAVAT", "VİDA", "Sayfa", "YENİ ÜRN FİYAT",
                     "ÇOCUK AKTİVİTE HIRDAVAT", "YENİ ZİGON HIRDAVAT", "AKSESUARLAR")
SKIP_FILES = ("HIRDAVAT GRUBU", "MALİYET SON")


def up(s):
    return str(s).replace("i", "İ").replace("ı", "I").upper().strip()


def norm(s):
    """Karşılaştırma anahtarı: büyük harf, Türkçe karakter sadeleştirme, gürültü kelimeleri atılır."""
    s = up(s).replace("İ", "I")
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^A-Z0-9 ]", " ", s)
    s = re.sub(r"\b(REMAKS|VESTIYER|TEREK|TUM RENKLER|TAKIMI|TAKIM|MOBILYA)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


DATE_RE = re.compile(r"^\s*(\d{1,2})[.,/](\d{1,2})[.,/](\d{4})\s*$")


def as_date(v):
    if isinstance(v, datetime.datetime):
        return v.date().isoformat()
    if isinstance(v, str):
        m = DATE_RE.match(v)
        if m:
            d, mo, y = map(int, m.groups())
            try:
                return datetime.date(y, mo, d).isoformat()
            except ValueError:
                return None
    return None


def sheet_date(title):
    m = re.search(r"(\d{2})[ .](\d{2})[ .](\d{4})", title)
    if m:
        d, mo, y = map(int, m.groups())
        return datetime.date(y, mo, d).isoformat()
    m = re.search(r"(20\d\d)", title)
    return f"{m.group(1)}-01-01" if m else None


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def classify(name):
    n = up(name)
    if "KOLİ" in n or "KOLI" in n or re.match(r"^\d{4}\s*-?\s*KOL", n):
        return "koli"
    if "HIRDAVAT" in n:
        return "hirdavat"
    if "İADE" in n or "IADE" in n:
        return "iade"
    if "PAKETLEME" in n or "İŞÇİLİK" in n:
        return "iscilik"
    if "İŞLETME" in n or "KAAR" in n or "KARI" in n:
        return "isletme_kari"
    if "PROFİL" in n or "TEL" == n.split()[-1] or "ÇAPRAZ" in n or "BORU" in n:
        return "metal"
    return "parca"


def header_groups(row):
    """Başlık satırındaki her 'ölçü1' sütunu bir blok grubu başlatır."""
    starts = [j for j, v in enumerate(row) if isinstance(v, str) and up(v).replace(" ", "") in ("ÖLÇÜ1",)]
    groups = []
    for k, s in enumerate(starts):
        end = (starts[k + 1] - 1) if k + 1 < len(starts) else len(row)
        cols = {}
        for j in range(s, end):
            v = row[j]
            if not isinstance(v, str):
                continue
            u = up(v).replace(" ", "")
            if u == "TOPLAM":
                cols.setdefault("toplam", j)
            elif u == "BANTTOPLAM":
                cols["bant_toplam"] = j
            elif u in ("BANTFİYATI", "BANTFIYATI"):
                cols["bant_fiyat"] = j
            elif "FİYAT" in u or "FIYAT" in u or "FİAT" in u:
                cols.setdefault("birim_fiyat", j)
            elif u == "ADET":
                cols["adet"] = j
            elif u == "BANT":
                cols["bant_m"] = j
            elif u in ("M2", "SUNTA"):
                cols["miktar"] = j
            elif u == "ÖLÇÜ2":
                cols["olcu2"] = j
            elif "KESİM" in u:
                cols["kesim"] = j
        if "toplam" in cols:
            cols["olcu1"] = s
            groups.append(cols)
    return groups


DIM_RE = re.compile(r"^[\d\s.,*xX]+$")


def find_name_col(rows, i, s):
    """Ürün/kalem adının bulunduğu sütun: ölçü1 başlığının solundaki, ölçü olmayan metin sütunu."""
    best = None
    for c in range(s - 1, max(s - 3, -1), -1):
        for k in range(i + 1, min(i + 4, len(rows))):
            v = rows[k][c]
            if isinstance(v, str) and v.strip() and not DIM_RE.match(v.strip()):
                best = c
                break
    return best if best is not None else s - 1


def parse_workbook(path):
    fn = os.path.basename(path)
    fmtime = datetime.datetime.fromtimestamp(os.path.getmtime(path)).date().isoformat()
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    blocks = []
    for ws in wb.worksheets:
        if not hasattr(ws, "iter_rows") or ws.title.startswith(SKIP_SHEET_PREFIX):
            continue
        rows = [list(r) for r in ws.iter_rows(min_row=1, max_row=min(ws.max_row or 0, 3000),
                                                max_col=min(ws.max_column or 1, 300), values_only=True)]
        width = max((len(r) for r in rows), default=0)
        rows = [r + [None] * (width - len(r)) for r in rows]
        # başlık satırlarını ve grupları bul
        heads = []  # (row_idx, group)
        for i, r in enumerate(rows):
            for g in header_groups(r):
                heads.append((i, g))
        # 1. geçiş: her başlık için ad sütunu, ürün adı satırı ve tarih
        metas = []
        for i, g in heads:
            g["ad"] = find_name_col(rows, i, g["olcu1"])
            a, b = g["ad"], g["toplam"] + 1
            name_c = g["ad"]
            title, bdate, title_row = None, None, None
            for j in range(i - 1, max(i - 4, -1), -1):
                v = rows[j][name_c] if name_c >= 0 else None
                d = as_date(v)
                if d:
                    bdate = bdate or d
                    continue
                for c in range(a, b):
                    if as_date(rows[j][c]) and c != name_c:
                        bdate = bdate or as_date(rows[j][c])
                if isinstance(v, str) and len(v.strip()) > 1:
                    title, title_row = re.sub(r"\s+", " ", v).strip(), j
                    break
            metas.append((i, g, title, title_row, bdate))
        # aynı sütun grubundaki bir sonraki bloğun başlangıcı = bu bloğun sonu
        ends = {}
        by_col = {}
        for idx, (i, g, title, title_row, _) in enumerate(metas):
            by_col.setdefault(g["olcu1"], []).append((i, title_row if title_row is not None else i, idx))
        for col, lst in by_col.items():
            lst.sort()
            for n, (i, start, idx) in enumerate(lst):
                ends[idx] = lst[n + 1][1] if n + 1 < len(lst) else len(rows)
        for idx, (i, g, title, title_row, bdate) in enumerate(metas):
            if not title:
                continue
            a, b = g["ad"], g["toplam"] + 1
            name_c, tot_c = g["ad"], g["toplam"]
            end_row = ends[idx]
            # başlık satırındaki son sayı = blok toplamı (Excel'in hesapladığı)
            nums = [rows[title_row][c] for c in range(a, b) if is_num(rows[title_row][c])]
            excel_total = nums[-1] if nums else None
            # kalemler: bir sonraki başlık bloğuna kadar
            items, ek_oranlar, ara_toplam, genel_toplam = [], [], None, None
            k = i + 1
            blank_run = 0
            while k < end_row:
                r = rows[k]
                seg = r[a:b]
                # sonraki blok başladı mı? (aynı gruptaki ölçü1 başlığı)
                if any(isinstance(v, str) and up(v).replace(" ", "") == "ÖLÇÜ1" for v in seg):
                    break
                if all(v is None for v in seg):
                    blank_run += 1
                    if blank_run >= 2:
                        # 2 boş satırdan sonra bir başlık+tarih gelirse dur
                        nxt = rows[k + 1][a:b] if k + 1 < len(rows) else []
                        if any(isinstance(v, str) for v in nxt):
                            break
                    k += 1
                    continue
                blank_run = 0
                nm = r[name_c] if name_c >= 0 else None
                label = r[tot_c - 1] if tot_c - 1 >= 0 else None
                total = r[tot_c]
                lab = up(label) if isinstance(label, str) else ""
                if lab == "TOPLAM":
                    ara_toplam = total
                elif lab == "GENEL TOPLAM":
                    genel_toplam = total
                    k += 1
                    break
                elif is_num(label) and 0 < label < 1 and not isinstance(nm, str):
                    ek_oranlar.append({"oran": round(label, 4), "tutar": total})
                elif ara_toplam and is_num(total) and not isinstance(nm, str) and label is None:
                    # etiketsiz ek oran satırı: oranı tutardan çıkar
                    ek_oranlar.append({"oran": round(total / ara_toplam, 4), "tutar": total, "etiketsiz": True})
                elif isinstance(nm, str) and nm.strip():
                    def gv(key):
                        c = g.get(key)
                        return r[c] if c is not None else None
                    olcu_txt = r[name_c + 1] if isinstance(r[name_c + 1], str) else (
                        r[name_c + 1] if is_num(r[name_c + 1]) and g.get("miktar") != name_c + 1 else None)
                    it = {
                        "ad": re.sub(r"\s+", " ", nm).strip(),
                        "tip": classify(nm),
                        "olcu": olcu_txt,
                        "miktar": gv("miktar"),
                        "olcu2": gv("olcu2"),
                        "adet": gv("adet"),
                        "bant_m": gv("bant_m"),
                        "birim_fiyat": gv("birim_fiyat"),
                        "bant_fiyat": gv("bant_fiyat"),
                        "kesim": gv("kesim"),
                        "tutar": total if is_num(total) else None,
                        "hucre": f"{L(name_c + 1)}{k + 1}",
                    }
                    m = re.match(r"^\s*(\d{4})", it["ad"])
                    if it["tip"] == "koli" and m:
                        it["koli_kod"] = m.group(1)
                    items.append(it)
                k += 1
            if not items:
                continue
            kalem_toplam = round(sum(x["tutar"] or 0 for x in items), 2)
            final = genel_toplam if is_num(genel_toplam) else excel_total
            blocks.append({
                "id": f"{fn}|{ws.title}|{L(name_c + 1)}{title_row + 1}",
                "dosya": fn, "sayfa": ws.title, "hucre": f"{L(name_c + 1)}{title_row + 1}",
                "grup_sutun": name_c,
                "ad": title, "anahtar": norm(title),
                "blok_tarihi": bdate, "sayfa_tarihi": sheet_date(ws.title), "dosya_tarihi": fmtime,
                "format": "yeni" if ek_oranlar else "eski",
                "kalemler": items,
                "kalem_toplam": kalem_toplam,
                "ara_toplam": ara_toplam if is_num(ara_toplam) else None,
                "ek_oranlar": ek_oranlar,
                "excel_toplam": final if is_num(final) else None,
                "koli_kodlari": sorted({x["koli_kod"] for x in items if x.get("koli_kod")}),
                "hirdavat_tutar": round(sum((x["tutar"] or 0) for x in items if x["tip"] == "hirdavat"), 2),
                "hirdavat_var": any(x["tip"] == "hirdavat" for x in items),
            })
    wb.close()
    return blocks


def parse_koli(path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb["KOLİ FİYATLARI KUTSAL"]
    out = {}
    for r in ws.iter_rows(min_row=2, max_row=ws.max_row, max_col=94, values_only=True):
        kod = r[2]
        if kod is None or not str(kod).strip().isdigit():
            continue
        kod = str(kod).strip()
        prices = [v for v in r[8:] if is_num(v) and 0 < v < 100000]
        olcu = str(r[5]).strip() if r[5] else None
        desi = None
        if olcu:
            dims = [float(x.replace(",", ".")) for x in re.findall(r"\d+(?:[.,]\d+)?", olcu)]
            if len(dims) == 3:
                desi = round(dims[0] * dims[1] * dims[2] / 1000 / 3000, 2)  # mm -> cm3 / 3000
        out[kod] = {"kod": kod, "tur": r[1], "ad": (str(r[3]).strip() if r[3] else None), "olcu_mm": olcu,
                    "desi": desi, "son_fiyat": round(prices[-1], 2) if prices else None,
                    "fiyat_gecmisi_adet": len(prices)}
    wb.close()
    return out


def parse_hammadde(path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb["HAMMADDE FİYAT"]
    out = []
    for i, r in enumerate(ws.iter_rows(min_row=1, max_row=ws.max_row, max_col=10, values_only=True), start=1):
        name = next((v for v in r if isinstance(v, str) and v.strip()), None)
        val = next((v for v in r if is_num(v)), None)
        if name and val is not None and "HIRDAVAT" not in up(name):
            out.append({"ad": name.strip(), "fiyat": round(val, 4), "satir": i})
    wb.close()
    return out


def parse_hirdavat(path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb["ÖZET"]
    out = []
    for i, r in enumerate(ws.iter_rows(min_row=1, max_row=ws.max_row, max_col=14, values_only=True), start=1):
        for c in range(0, 13):
            if isinstance(r[c], str) and r[c].strip() and c + 1 < len(r):
                v = r[c + 1]
                if is_num(v) or (isinstance(v, str) and v.startswith("#")):
                    out.append({"ad": r[c].strip(), "anahtar": norm(r[c]), "tutar": v if is_num(v) else None,
                                "hata": v if isinstance(v, str) else None, "hucre": f"{L(c + 1)}{i}"})
    wb.close()
    return out


def main():
    files = sorted(glob.glob(os.path.join(SRC, "*.xlsx")))
    blocks = []
    for p in files:
        if os.path.basename(p).startswith(SKIP_FILES):
            continue
        b = parse_workbook(p)
        print(f"{len(b):4d} blok  {os.path.basename(p)}")
        blocks += b
    newest = max((p for p in files if os.path.basename(p).startswith("Maliyet ")), key=os.path.getmtime)
    koli = parse_koli(newest)
    hammadde = {}
    for p in sorted((p for p in files if os.path.basename(p).startswith("Maliyet ")), key=os.path.getmtime):
        try:
            hammadde[os.path.basename(p)] = parse_hammadde(p)
        except KeyError:
            pass
    hird = parse_hirdavat(os.path.join(SRC, "HIRDAVAT GRUBU.xlsx"))
    data = {"olusturma": datetime.datetime.now().isoformat(timespec="seconds"),
            "koli_kaynak": os.path.basename(newest),
            "blocks": blocks, "koli": koli, "hammadde": hammadde, "hirdavat": hird}
    with open(os.path.join(OUT, "faz1_data.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1, default=str)
    print(f"TOPLAM blok: {len(blocks)} | koli: {len(koli)} | hırdavat: {len(hird)}")


if __name__ == "__main__":
    main()
