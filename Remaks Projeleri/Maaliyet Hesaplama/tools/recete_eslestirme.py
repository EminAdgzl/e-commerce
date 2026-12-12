"""Sistemdeki ürün kartlarını eski maliyet Excel'lerindeki reçete bloklarıyla eşleştirir.

Girdi : tools/out/faz1_data.json (faz1_parse.py çıktısı) — faz1_build.py'nin tekilleştirme kısmı burada çalıştırılır
Çıktı : tools/out/recete_eslesme.json  (ürün adı → seçilen Excel bloğu ve kalemleri)
        RECETE_ESLESME_RAPORU.txt      (kontrol için okunur liste)

Eşleştirme elle yazıldı (ESLESME). Birden fazla aday varsa: en yeni dosya, sonra en yüksek maliyet
(eksik bloklar düşük çıkar). Maliyeti 0 / kalemsiz bloklar kullanılmaz.
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "tools", "out")

# ürün adı → Excel blok adı desenleri (büyük/küçük harf duyarsız, baştan eşleşir)
ESLESME = {
    # ayakkabılık
    "2 Kapaklı 3 Bölmeli Ayakkabılık": [r"3 BÖLMELİ AYAKKABILIK"],
    "2 Kapaklı 4 Raflı Ayakkabılık": [r"4 BÖLMELİ AYAKKABILIK"],
    "3 Raflı Metal Ayakkabılık": [r"3 RAFLI METAL AYAKKABILIK"],
    "5 Raflı Metal Ayakkabılık": [r"5 RAFLI METAL AYAKKABILIK"],
    "Basic 2 Kapaklı 2 Bölmeli Ayakkabılık": [r"Basics$", r"Basics renkli"],
    # banyo / çamaşır
    "90 cm Tek Çekmece 2 Kapaklı Banyo Dolabı": [r"Remaks Tek Çekmece 2 Kapaklı"],
    "Aynalı Banyo Dolabı": [r"AYNALI BANYO DOLABI"],
    "Esila Makina Üstü Banyo Dolabı": [r"ESİLA MAKİNE ÜSTÜ", r"Remaks Esiia"],
    "Life Aynalı Banyo Dolabı": [r"LİFE$"],
    "Makina Üstü Kapaklı Banyo Dolabı": [r"MAKİNE ÜSTÜ DOLAP$", r"Remaks Makina Üstü Dolap"],
    "Balneo Aynalı Banyo Dolabı": [r"BALNEO$"],
    "Solvo Çamaşır Makinesi Dolabı": [r"SOLVO KURUTMALIK"],
    "Sundra Çamaşır Makinesi Dolabı": [r"SUNDRA METAL KURUTMALIK"],
    "Terek Dekoratif Duvar Rafı": [r"Terek Remaks Dekoratif Duvar Rafı"],
    "3'lü Duvar Rafı": [r"Terek Remaks 3Lü Duvar Rafı"],
    # elbise / askı / portmanto
    "Pratik 3 Raflı Elbise Dolabı": [r"GÜLSE$", r"Remaks Pratik 3 Raflı Elbise"],
    "Moda Açık Elbise Dolabı": [r"MODA PORTMANTO"],
    "Tarz Açık Elbise Dolabı": [r"TARZ PORTMANTO"],
    "Still Ayaklı Elbise Askısı": [r"STİLL PORTMANTO"],
    "Jüpiter Raflı Konfeksiyon Askısı": [r"JÜPİTER$"],
    "Plastik Ayaklı Metal Konfeksiyon Askısı": [r"EŞEK$"],
    "Vega Portmanto": [r"VEGA$"],
    "Hook Aynalı Vestiyer Portmanto": [r"HOOK BEYAZ"],
    "Plus Aynalı Vestiyer Ayakkabılık": [r"PLUS BEYAZ", r"PLUS RENKLİ"],
    "Royal Vestiyer Ayakkabılık Portmanto": [r"ROYAL 90"],
    "Rose Vestiyer Duvar Askısı": [r"ROSE$", r"ROSE RENKLİ"],
    "Queen Aynalı Vestiyer Ayakkabılık": [r"Vestiyer Remaks QUEEN"],
    "Crown Vestiyer Ayakkabılık Portmanto": [r"Vestiyer Remaks CROWN"],
    "Ada Portmanto": [r"Vestiyer Remaks Ada Portmanto"],
    "Alaçatı Portmanto": [r"Vestiyer Remaks Alaçatı"],
    "Foça Portmanto": [r"Vestiyer Remaks Foça"],
    "Selçuk Portmanto": [r"Vestiyer Remaks Selçuk"],
    "Urla Portmanto": [r"Vestiyer Remaks Urla"],
    "Yalı Portmanto": [r"Vestiyer Remaks Yalı"],
    "Çeşme Portmanto": [r"Vestiyer Remaks Çeşme"],
    "Şirince Portmanto": [r"Vestiyer Remaks Şirince"],
    "Akasya Portmanto Takımı": [r"Remaks Akasya Vestiyer"],
    "Defne Portmanto Takımı": [r"Remaks Defne Vestiyer"],
    "Manolya Portmanto Takımı": [r"Remaks Manolya Vestiyer"],
    "Menekşe Portmanto Takımı": [r"Remaks Menekşe Vestiyer"],
    "Nilüfer Portmanto Takımı": [r"Remaks Nilüfer Vestiyer Portmanto Takımı - Beyaz"],
    "Orkide Vestiyer Portmanto Takımı": [r"Remaks Orkide Vestiyer"],
    "Papatya Portmanto Takımı": [r"Remaks Papatya Vestiyer"],
    "Yonca Portmanto Takımı": [r"Remaks Yonca Vestiyer"],
    # kitaplık
    "10 Raflı Kitaplık": [r"10 RAFLI KİTAPLIK$"],
    "3 Raflı Metal Kitaplık": [r"3 RAFLI METAL KİTAPLIK"],
    "4 Raflı Metal Kitaplık": [r"4 RAFLI METAL KİTAPLIK"],
    "5 Raflı Metal Kitaplık 160 cm": [r"5 RAFLI METAL KİTAPLIK"],
    "5 Raflı Metal Kitaplık": [r"5 RAFLI METAL KİTAPLIK"],
    "5 Raflı Metal Dar Kitaplık": [r"METAL DAR KİTAPLIK"],
    "5 Raflı Metal Large Kitaplık": [r"LARGE METAL KİTAPLIK"],
    "Lilly 6 Raflı Kitaplık": [r"LİLY 6 RAFLI"],
    "XL 6 Raflı Kitaplık": [r"XL 6 RAFLI"],
    "Sirena 2 Raflı Asimetrik Kitaplık": [r"ASİMETRİK 2 RAFLI"],
    "Mano 3 Raflı Asimetrik Kitaplık": [r"ASİMETRİK 3 RAFLI"],
    "Kadu 4 Raflı Asimetrik Kitaplık": [r"ASİMETRİK 4 RAFLI"],
    "Lione 5 Raflı Asimetrik Kitaplık": [r"ASİMETRİK 5 RAFLI"],
    "Datça 3 Raflı Metal Köşe Raf": [r"DATÇA 3 RAFLI"],
    "Datça 4 Raflı Metal Köşe Raf": [r"DATÇA 4 RAFLI"],
    "Datça 5 Raflı Metal Köşe Raf": [r"DATÇA 5 RAFLI"],
    "Datça 6 Raflı Metal Köşe Raf (180 cm)": [r"DATÇA 6 RAFLI"],
    "Deniz 5 Raf 2 Kapaklı Kitaplık": [r"DENİZ KİTAPLIK"],
    "Lina 5 Raf 2 Kapaklı Kitaplık": [r"LİNA KİTAPLIK"],
    "Moli 5 Raf 4 Kapaklı Kitaplık": [r"MOLİ KİTAPLIK"],
    "Segara 5 Raf 3 Kapaklı Kitaplık": [r"SEGARE KİTAPLIK"],
    "Dilek Kitaplık": [r"DİLEK KİTAPLIK"],
    "Hibrit 12 Raflı Metal Kitaplık": [r"HİBRİT KİTAPLIK"],
    "Voya 8 Raflı Zikzak Kitaplık": [r"ZİKZAK KİTAPLIK$"],
    # çalışma masası
    "Arzu Çalışma Masası": [r"ARZU ÇALIŞMA MASASI"],
    "Ram Bilgisayar Masası": [r"RAM ÇALIŞMA MASASI"],
    "Tower Bilgisayar Masası": [r"TOWER ÇALIŞMA MASASI"],
    "Small Çalışma Masası": [r"SMALL ÇALIŞMA MASASI$"],
    "Bilgisayar Laptop Masası": [r"PC ÇALIŞMA MASASI"],
    # komodin
    "Elit Metal Ayaklı Komodin": [r"Remaks Elit Metal Ayaklı Komodin"],
    "Komot Trend Komodin": [r"Komot Remaks Trend Komodin"],
    "Retro Komodin": [r"Remaks Retro Komodin"],
    # mutfak / kahve köşesi
    "Akyaka Kahve Köşesi Mutfak Bangosu": [r"AKYAKA METAL KAHVE"],
    "Selimiye Kahve Köşesi Mutfak Standı": [r"SELİMİYE METAL KAHVE"],
    "Heybeli Kahve Köşesi Mutfak Standı": [r"HEYBELİ METAL KAHVE"],
    "90 cm Kahve Köşesi Dolabı": [r"90 lık kahve köşesi"],
    # orta sehpa
    "Elit Londra Orta Sehpa": [r"Remaks Elit Londra Orta Sehpa"],
    "Elit Orta Sehpa": [r"Remaks Elit Orta Sehpa"],
    "Elit Paris Orta Sehpa": [r"Remaks Elit Paris Orta Sehpa"],
    "Elit Roma Orta Sehpa": [r"Remaks Elit Roma Orta Sehpa"],
    "Elit İstanbul Orta Sehpa": [r"Remaks Elit İstanbul Orta Sehpa"],
    "Londra Orta Sehpa": [r"Remaks Londra Orta Sehpa"],
    "Paris Orta Sehpa": [r"Remaks Paris Orta Sehpa"],
    "Roma Orta Sehpa": [r"Remaks Roma Orta Sehpa"],
    "İstanbul Orta Sehpa": [r"Remaks İstanbul Orta Sehpa"],
    "Londra Metal Ayaklı Orta Sehpa": [r"Londra Metal Ayaklı Orta Sehpa"],
    "İstanbul Metal Ayaklı Orta Sehpa": [r"İstanbul Metal Ayaklı Orta Sehpa"],
    "Yakamoz Metal Ayaklı Orta Sehpa": [r"YAKAMOZ ORTA SEHPA"],
    # yan sehpa / zigon
    "Barcelona Fiskos Yan Sehpa": [r"Remaks Barcelona Fiskos"],
    "Bayrak 3'lü Zigon Sehpa": [r"Remaks Bayrak 3'lü Zigon"],
    "Bayrak Metal Ayaklı 3'lü Zigon Sehpa": [r"BAYRAK METAL AYAK"],
    "Elit 3'lü Yuvarlak Zigon Sehpa": [r"Remaks Elit 3'lü Yuvarlak Zigon Sehpa - (Beyaz|Renkli)"],
    "Elit 3'lü Üçgen Zigon Sehpa": [r"Remaks Elit 3'lü Üçgen"],
    "Kare Metal Ayaklı 3'lü Zigon Sehpa": [r"KARE METAL AYAK"],
    "Moon 3'lü Zigon Sehpa": [r"Remaks Moon 3'lü"],
    "Moon Metal Ayaklı 3'lü Zigon Sehpa": [r"MOON METAL AYAK"],
    "Retro 3'lü Zigon Sehpa": [r"Remaks Retro 3'lü Zigon Sehpa Yan Sehpa"],
    "Retro 3'lü Üçgen Zigon Sehpa": [r"Remaks Retro 3'lü Üçgen"],
    "Yuvarlak Metal Ayaklı 3'lü Zigon Sehpa": [r"YUVARLAK METAL AYAK"],
    "Üçgen Metal Ayaklı 3'lü Zigon Sehpa": [r"ÜÇGEN METAL AYAK"],
    # tv
    "Elit TV Sehpası": [r"ELİT TV SEHPASI", r"Remaks Elit Tv Sehpası"],
    "Jattebo 160 cm TV Ünitesi Seti": [r"JATTEBO TV"],
    "Jolie 120 cm Metal TV Sehpası": [r"JOLİE TV"],
    "Meryem TV Sehpası": [r"MERYEM TV SEHPASI", r"Remaks Meryem Tv"],
    "Retro TV Sehpası": [r"RETRO TV SEHPASI", r"Remaks Retro Tv Sehpası"],
    # çocuk
    "Bambi Çocuk Aktivite Masası (2 Sandalyeli)": [r"BAMBİ ÇİFT SANDALYE"],
    "Buğlem Çocuk Aktivite Masası (1 Sandalyeli)": [r"BUĞLEM TEK SANDALYE"],
    "Panda Çocuk Aktivite Masası (1 Sandalyeli)": [r"PANDA$"],
    "Yuvarlak Çocuk Aktivite Masası (3 Sandalyeli)": [r"YUVARLAK BEYAZ SANDALYE"],
    # oyuncak / çok amaçlı dolap
    "4 Sepetli Oyuncak Dolabı": [r"4 sepetli dolap", r"Remaks 4 Sepetli Oyuncak"],
    "6 Sepetli Oyuncak Dolabı": [r"6 sepetli dolap", r"Remaks 6 Sepetli Oyuncak"],
    "8 Sepetli Oyuncak Dolabı": [r"8 sepetli dolap", r"Remaks 8 Sepetli Oyuncak"],
    "9 Sepetli Oyuncak Dolabı": [r"9 sepetli dolap", r"Remaks 9 Sepetli Oyuncak"],
    "Feline 10 Sepetli Oyuncak Dolabı": [r"FELİNE 10 SEPETLİ"],
    "Feline 5 Sepetli Oyuncak Dolabı": [r"FELİNE 5 SEPETLİ"],
    "Sinous 9 Sepetli Oyuncak Dolabı": [r"SİNOUS 9 SEPETLİ"],
    "110 cm 2 Kapaklı Çok Amaçlı Dolap": [r"110 Cm 2 Kapaklı Çok Amaçlı Dolap", r"Remaks 110 Cm 2 Kapaklı"],
    "8 Raflı Çok Amaçlı Dolap": [r"Remaks 8 Raflı Çok Amaçlı Dolap"],
    "Efes 8 Raflı 2 Kapaklı Çok Amaçlı Dolap": [r"Remaks Efes 8 Raflı"],
    "Konak 6 Raflı Tek Kapaklı Çok Amaçlı Dolap": [r"Remaks Konak 6 Raflı"],
    "Çok Amaçlı Set Altı Dolap": [r"Çok Amaçlı Set Altı Dolap-Beyaz", r"Remaks Çok Amaçlı Set Altı Dolap"],
    # 2. tur (19.11.2026): adı birebir tutan ama ilk turda kaçan bloklar
    "Crown Vestiyer Ayakkabılık Portmanto": [r"Vestiyer Remaks CROWN Portmanto RENKLİ"],
    "Large 5 Raflı Kitaplık": [r"LARGE METAL KİTAPLIK"],
    "15 Raflı Kitaplık": [r"Remaks 15 Raflı Kitaplık"],
    "Elit Yan Sehpa": [r"Remaks Elit Yan Sehpa - Beyaz"],
    "Retro Yan Sehpa": [r"Remaks Retro Yan Sehpa - Beyaz"],
}

# 2. tur: ürün adı Excel'de farklı yazılmış / en yakın Excel bloğu — TAHMİNİ eşleşme, ürün kartında ⚠ uyarısıyla işaretlenir
TAHMINI_ESLESME = {
    "Neptün Retro Komodin": [r"A- AYAK NEPTÜN BEYAZ \(BEYAZ"],
    "Deniz Plus Kitaplık": [r"Remaks Deniz Kitaplık Model 1 ANT GÖVDE/ ARNO"],
    "Lilly Plus Kitaplık": [r"Remaks Deniz Kitaplık Model 2 ANT GÖVDE/ ARNO"],
    "Zen Kitaplık": [r"Remaks Deniz Kitaplık Model 3 ANT GÖVDE"],
    "Belek 2 Raflı Asimetrik Kitaplık": [r"ASİMETRİK 2 RAFLI"],
    "Gizmo 5 Raflı Geniş Metalli Kitaplık": [r"LARGE METAL KİTAPLIK"],
    "4 Raflı Kitaplık": [r"LİLY 4 RAFLI"],
    "Lilly 12 Raflı Kitaplık": [r"Remaks Lilly Kitaplık 60 cm Beyaz"],
    "Lilly 18 Raflı Kitaplık": [r"Remaks XL Kitaplık 90 cm Beyaz"],
    "XXL 12 Raflı 180 cm Kitaplık": [r"Remaks XL Kitaplık 90 cm Beyaz"],
    "Aynalı Kapaklı Çamaşır Makinesi Dolabı": [r"BALNEO MAKİNE ÜSTÜ"],
    "Çamaşır Makinesi Üstü Banyo Dolabı": [r"LİFE MAKİNE ÜSTÜ"],
    "Çamaşır Makinesi Üstü 2 Raflı Düzenleyici": [r"65LİK RAFLI ÇAMAŞIR"],
    "Helena 2 Raflı Çamaşır Makinesi Dolabı": [r"65LİK RAFLI ÇAMAŞIR"],
    "Çamaşır Makinesi Üstü Rafsız Düzenleyici": [r"65LİK RAFSIZ ÇAMAŞIR"],
    "Çamaşır Makinesi Üstü Düzenleyici ve Koruyucu": [r"65LİK RAFSIZ ÇAMAŞIR"],
    "Saroz Çamaşır Makinesi Üstü Raf": [r"65LİK RAFSIZ ÇAMAŞIR"],
    "Sophia Çamaşır Makinesi Üstü Raf": [r"65LİK RAFSIZ ÇAMAŞIR"],
    "Çok Amaçlı Rafsız Çamaşır Makinesi Dolabı": [r"90LIK RAFSIZ ÇAMAŞIR"],
    "Selena Rafsız Çamaşır Makinesi Dolabı": [r"90LIK RAFSIZ ÇAMAŞIR"],
    "Iboda 3 Raflı Çamaşır Makinesi Dolabı": [r"90LIK RAFLI ÇAMAŞIR"],
    "Çamaşır Makinesi Üstü Çok Raflı Metal Dolap": [r"90LIK RAFLI ÇAMAŞIR"],
    "Demre Kahve Köşesi Dolabı": [r"120 lik Kahve Köşesi"],
    "Barista Kahve Köşesi Dolabı": [r"120LİK KAHVE KÖŞESİ \+ DUVAR"],
    "Mocha Kahve Köşesi Dolabı": [r"90LIK KAHVE KÖŞESİ \+DUVAR"],
    "Loya 120 cm Banyo Dolabı Üst Modülü": [r"120LİK KAHVE KÖŞESİ ÜST"],
    "Santa 90 cm Banyo Dolabı Üst Modülü": [r"90LIK KAHVE KÖŞESİ ÜST"],
    "Bole 90 cm Ofis Evrak Üst Modülü": [r"90LIK KAHVE KÖŞESİ ÜST"],
    "Nora Ofis Evrak Üst Modülü": [r"90LIK KAHVE KÖŞESİ ÜST"],
    "Besta 90 cm Set Altı Dolap": [r"Remaks Set Altı 2 Dolap - Ant Gövde"],
    "Balos Set Altı Dolap": [r"Remaks Çekmeceli Set Altı Dolap"],
    "Çok Amaçlı Mutfak Dolabı": [r"Remaks 4 Kapaklı 2 Çekmeceli"],
    "Besta 90 cm Erzak Dolabı": [r"Remaks 4 Kapaklı Tek Çekmeceli"],
    "Merano 120 cm Erzak Dolabı": [r"Victory Kahve Dolabı- Ant Gövde"],
    "Şelale Mutfak Dolabı": [r"Remaks Tek Kapaklı 5 Raflı Çok Amaçlı Boy"],
    "2 Kapaklı Çok Amaçlı Kiler Dolabı": [r"Mathilda Çok Amaçlı Dolap"],
    "Fuga 2 Kapaklı Elbise Dolabı": [r"ZAMBAK 2 KAPILI BEYAZ"],
    "Fuga 3 Kapaklı Elbise Dolabı": [r"ZAMBAK 3 KAPILI BEYAZ"],
    "Bolive Duvara Monte Komodin": [r"ZAMBAK KOMODİN BEYAZ"],
    "Sarmaşık Mutfak Masası": [r"Remaks Irmak Masa - Beyaz"],
    "Çocuk Aktivite Sandalyesi": [r"TWİTİ TEK SANDALYE"],
    "Sinem TV Sehpası": [r"Remaks Gamze Tv Sehpası Beyaz"],
    "Neoline 120 cm TV Ünitesi": [r"Duygu Tv Sepası"],
    "Dora Çalışma Masası": [r"BELLA ÇALIŞMA MASASI"],
    "Vira Metal Ayaklı Çalışma Masası": [r"LEVEL ÇALIŞMA MASASI"],
    "Metal Raflı Çalışma Masası": [r"SUDEM ÇALIŞMA MASASI RAFLI"],
    "Lucca Raflı Çalışma Masası": [r"SMALL ÇALIŞMA MASASI RAFLI"],
    "Plüton Portmanto": [r"Vestiyer Remaks KNIGHT Portmanto Beyaz"],
    "Verona Metalli Askılıklı Vestiyer": [r"Vestiyer Remaks WALL Portmanto Beyaz"],
    "Dekoratif Metal Ayaklı Askılık (170 cm)": [r"STİL BEYAZ"],
    "Ayaklı Askılık Vestiyer": [r"STİL BEYAZ"],
    "Siyah Ayaklı Askılık": [r"STİL BEYAZ"],
    "Loft Raflı Metal Ayaklı Askılık": [r"STİL BEYAZ"],
    "Asvera Portatif Ayaklı Askılık": [r"BOZBURUN$"],
    "Porto Metal Ayaklı Yuvarlak Orta Sehpa": [r"Roma Metal Ayaklı Orta Sehpa Beyaz \(BEYAZ"],
    "Pina Metalli İkili Yuvarlak Orta Sehpa": [r"Roma Metal Ayaklı Orta Sehpa Beyaz \(Gold"],
    "Bronte 3'lü Metal Zigon Sehpa": [r"YAKAMOZ ZİGON BEYAZ \(BEYAZ"],
}
ESLESME.update(TAHMINI_ESLESME)


# Excel'deki bloğu yarım kalmış (kalem/fiyat eksik) ürünler — aktarılmaz, raporda belirtilir (benzer ürün reçetesi recete_tahmini.ts ile girilir)
EKSIK = {"Jattebo 160 cm TV Ünitesi Seti", "5 Raflı Metal Ayakkabılık"}

_DIM = re.compile(r"^\s*\d+(?:[.,]\d+)?\s*[*xX×]\s*\d+(?:[.,]\d+)?\s*$")


def kullanilir(m):
    """Maliyeti hesaplanmış blok ya da en az 2 ölçülü parçası olan (fiyatsız) blok."""
    if (m.get("maliyet_karsiz") or 0) > 0 and len(m["kalemler"]) >= 2:
        return True
    return sum(1 for k in m["kalemler"] if k.get("tip") == "parca" and isinstance(k.get("olcu"), str) and _DIM.match(k["olcu"])) >= 2


def main():
    src = open(os.path.join(ROOT, "tools", "faz1_build.py"), encoding="utf-8").read().split("# ---------- 3) Trendyol")[0]
    g = {"__file__": os.path.join(ROOT, "tools", "faz1_build.py"), "__name__": "faz1_head"}
    exec(compile(src, "faz1_build (tekilleştirme)", "exec"), g)
    models = g["models"]
    products = {p["name"] for p in json.load(open(os.path.join(OUT, "trendyol_urunler.json"), encoding="utf-8"))}

    out, rapor, kullanilmayan = {}, [], set(m["ad"] for m in models)
    for urun, desenler in ESLESME.items():
        if urun not in products:
            print("ÜRÜN YOK:", urun); continue
        aday = [m for m in models if any(re.match(d, m["ad"].strip(), re.I) for d in desenler)]
        if not aday:
            print("EXCEL BLOĞU YOK:", urun, desenler); continue
        gecerli = [m for m in aday if kullanilir(m) and urun not in EKSIK]
        if not gecerli:
            rapor.append(f"–  {urun}: Excel bloğu eksik/boş ({', '.join(m['ad'] for m in aday)}) → reçete girilmedi")
            continue
        sec = max(gecerli, key=lambda m: (str(m.get("dosya_tarihi") or ""), m.get("maliyet_karsiz") or 0))
        for m in aday: kullanilmayan.discard(m["ad"])
        out[urun] = {k: sec[k] for k in ("ad", "dosya", "sayfa", "hucre", "dosya_tarihi", "kalemler", "excel_toplam",
                                          "maliyet_karsiz", "koli_kodlari", "uyarilar")}
        out[urun]["tahmini"] = urun in TAHMINI_ESLESME
        diger = [m["ad"] for m in aday if m is not sec]
        rapor.append(f"{'≈' if urun in TAHMINI_ESLESME else '✓'}  {urun}  ←  {sec['ad']}  [{sec['dosya']} › {sec['sayfa']} › {sec['hucre']}]"
                     + (f"  (diğer adaylar: {', '.join(diger)})" if diger else ""))
    json.dump(out, open(os.path.join(OUT, "recete_eslesme.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1, default=str)
    with open(os.path.join(ROOT, "RECETE_ESLESME_RAPORU.txt"), "w", encoding="utf-8") as f:
        f.write("Eski maliyet Excel'lerinden ürün kartlarına aktarılan reçeteler\n")
        f.write("✓ = aktarıldı, ≈ = adı farklı / en yakın Excel bloğu (TAHMİNİ, ürün kartında ⚠ ile işaretli), "
                "– = Excel'deki blok boş/eksik olduğu için aktarılmadı\n\n")
        f.write("\n".join(rapor))
        f.write("\n\nExcel'de olup sistemde karşılığı bulunamayan bloklar (Trendyol'da aktif ilanı yok ya da adı çok farklı):\n")
        f.write("\n".join("   " + a for a in sorted(kullanilmayan)))
    print(len(out), "ürün eşleşti;", sum(1 for r in rapor if r.startswith("–")), "boş blok")


if __name__ == "__main__":
    main()
