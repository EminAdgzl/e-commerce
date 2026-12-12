/**
 * Şifre unutulursa: npm run sifre-sifirla -- <kullanıcı adı> <yeni şifre>
 * Argümansız çalışırsa kullanıcı adlarını listeler. Panel açıkken de çalışır.
 */
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { listUsers, resetPassword } from './users.ts';

const [username, password] = process.argv.slice(2).filter((a) => a !== '--demo');
const db = openDb(loadConfig().dbPath);
if (!username || !password) {
  const users = listUsers(db);
  console.log(users.length === 0 ? 'Henüz kullanıcı yok; paneli açınca yönetici hesabı oluşturulur.' : 'Kullanıcılar:');
  for (const u of users) console.log(`  ${u.username}  (${u.displayName}${u.isAdmin ? ', yönetici' : ''}${u.active ? '' : ', kapalı'})`);
  console.log('\nKullanım: npm run sifre-sifirla -- <kullanıcı adı> <yeni şifre>');
} else {
  const problem = await resetPassword(db, username, password);
  console.log(problem ?? `${username} kullanıcısının şifresi değişti; açık oturumları kapatıldı.`);
  process.exitCode = problem ? 1 : 0;
}
db.close();
