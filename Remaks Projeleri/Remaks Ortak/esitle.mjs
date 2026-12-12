// Ortak dosyaları ("Remaks Ortak" klasöründeki ana kopyaları) dört projeye dağıtır.
// Kullanım:  node "Remaks Ortak/esitle.mjs"            -> kopyalar
//            node "Remaks Ortak/esitle.mjs" --kontrol  -> yalnızca farkı söyler, bir şey yazmaz
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);

/** Ana kopya -> projelerdeki kopyalar. */
const FILES = {
  'panel-gecis.ts': [
    'Remaks Sipariş/web/src/panel-gecis.ts',
    'Remaks Fiyat Takip/web/src/panel-gecis.ts',
    'Maaliyet Hesaplama/web/src/panel-gecis.ts',
    'Remaks E-Ticaret/src/lib/panel-gecis.ts',
  ],
};

const checkOnly = process.argv.includes('--kontrol');
let differs = 0;
for (const [source, targets] of Object.entries(FILES)) {
  const master = readFileSync(join(here, source), 'utf8');
  for (const target of targets) {
    const path = join(root, target);
    if (!existsSync(dirname(path))) {
      console.log(`atlandı (proje yok): ${target}`);
      continue;
    }
    const current = existsSync(path) ? readFileSync(path, 'utf8') : null;
    if (current === master) {
      console.log(`aynı:      ${target}`);
      continue;
    }
    differs++;
    if (checkOnly) {
      console.log(`FARKLI:    ${target}`);
    } else {
      writeFileSync(path, master);
      console.log(`güncellendi: ${target}`);
    }
  }
}
if (checkOnly && differs > 0) process.exit(1);
