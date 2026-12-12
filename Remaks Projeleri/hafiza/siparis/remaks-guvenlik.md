---
name: remaks-guvenlik
description: Güvenlik taraması (Cloudflare security-audit skill) ve sunucuya geçiş için alınan kararlar
metadata:
  node_type: memory
  type: project
  originSessionId: bdd5751f-0422-45ef-b589-32dd5746cc91
  modified: 2026-11-24T11:57:48.520Z
---

2026-11-16/17: Kullanıcı sunucuya geçmeden önce Cloudflare'ın security-audit skill'ini (github.com/cloudflare/security-audit-skill) istedi. Skill `.claude/skills/security-audit` altına kuruldu; quick profil, yalnız kaynak okuma (Windows'ta yalıtılmış ortam yok, hedef kod çalıştırılmadı). Çıktılar `C:\Users\Administrator\security-audit-skill\remaks-siparis\run-1\`, Türkçe özet proje kökünde `GUVENLIK-RAPORU.md`. Skill validatörleri Windows'ta O_NOFOLLOW olmadığı için çalışmıyor; scratchpad'deki bir ara katmanla (lstat + exported validateDocument) çalıştırıldı.

Yapılan: ağa açılış yalnız HTTPS (TLS_CERT/TLS_KEY ya da önde ara sunucu + PANEL_ADRESI) ve PANEL_PASSWORD ile; Secure çerez + HSTS; güvenlik başlıkları (server/security.ts); giriş kilidi hesap id'sine bağlı, sınırlı ve süreli; büyük gövde toplam payı; soru cevabı kilidi ve eski senkronun cevabı geri açmaması; iade reddinde kilit öncesi yeniden kontrol; demo modu hep 127.0.0.1; Baslat.bat yeniden başlatma döngüsü ve npm ci. Mevcut .env HOST loopback (kontrol edildi, yalnızca bayrak yazdırılarak).

2026-11-24 gizlilik kararı: Soru-Cevap'ta "bu müşterinin diğer soruları" için müşteri numarası SAKLANMIYOR; yerine `local_secrets` tablosundaki rastgele anahtarla HMAC kodu (`questions.customer_key`, 16 hane) saklanıyor. Ham numara yalnızca parser çıktısındaki `customerRef`'te, bellekte. Müşteri adı yine hiç alınmıyor. İlk canlı çekimde 832 müşterinin birden çok sorusu eşlendi, en çok 11 soru/müşteri (gizli numara çakışması yok).

**Why:** Kullanıcı API anahtarlarını "altın" sayıyor; sunucuya geçişte şifresiz HTTP en büyük riskti.
**How to apply:** Yeni API yolu eklerken `pageForApi`'ye sayfasını ekle (listede olmayan yol tüm kullanıcılara açık). Script-src CSP konmadı çünkü exceljs/pdfmake `new Function` kullanıyor. Sunucuya geçtikten sonra standard profille ikinci tarama önerildi. Bkz. [[remaks-kullanici-excel]], [[remaks-marketplaces]].
