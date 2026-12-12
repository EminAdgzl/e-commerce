// Şifre sıfırlama: tüm aktif kullanıcılara yeni geçici şifre üretir ve ILK_GIRIS_BILGILERI.txt'ye yazar.
// Kullanım: node server/reset-passwords.ts            (herkes)
//           node server/reset-passwords.ts admin      (tek kullanıcı)
import fs from "node:fs";
import path from "node:path";
import { db, ROOT } from "./db.ts";
import { hashPassword, randomPassword } from "./auth.ts";

const only = process.argv[2];
const users = db.prepare("SELECT id, username, role FROM users WHERE active=1 ORDER BY role, username").all() as
  { id: number; username: string; role: string }[];
const target = only ? users.filter((u) => u.username === only) : users;
if (!target.length) {
  console.error(only ? `Kullanıcı bulunamadı: ${only}` : "Aktif kullanıcı yok");
  process.exit(1);
}
const lines = [
  "REMAKS MALİYET SİSTEMİ — GİRİŞ BİLGİLERİ",
  `Oluşturma: ${new Date().toLocaleString("tr-TR")}`,
  "",
  "Her kullanıcı ilk girişte şifresini değiştirmek zorundadır.",
  "Bu dosyayı ilgili kişilere ilettikten sonra SİLİN. (Dosyayı düzenleyip kaydetmeyin — şifreler veritabanındadır.)",
  "",
];
const upd = db.prepare("UPDATE users SET pass_hash=?, must_change=1 WHERE id=?");
for (const u of target) {
  const pw = randomPassword();
  upd.run(hashPassword(pw), u.id);
  db.prepare("DELETE FROM sessions WHERE user_id=?").run(u.id);
  lines.push(`${u.role.padEnd(11)} kullanıcı: ${u.username.padEnd(12)} şifre: ${pw}`);
}
fs.writeFileSync(path.join(ROOT, "ILK_GIRIS_BILGILERI.txt"), lines.join("\r\n") + "\r\n", "utf8");
console.log(`${target.length} kullanıcının şifresi yenilendi → ILK_GIRIS_BILGILERI.txt`);
