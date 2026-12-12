import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CargoRow } from './cargoView.ts';
import { scanRows, scanSummary } from './scan.ts';

test('okutma özeti', () => {
  assert.deepEqual(scanSummary({ added: 2, already: 0, blocked: [], missing: [] }), { tone: 'ok', text: '2 paket eklendi.' });
  assert.deepEqual(scanSummary({ added: 0, already: 1, blocked: [], missing: [] }), { tone: 'ok', text: '1 paket zaten seçiliydi.' });
  assert.deepEqual(scanSummary({ added: 1, already: 0, blocked: [], missing: ['X'] }), { tone: 'warn', text: '1 paket eklendi, 1 numara bulunamadı.' });
  assert.deepEqual(scanSummary({ added: 0, already: 0, blocked: [{ orderNumber: 'o', reason: 'r' }], missing: [] }), {
    tone: 'bad',
    text: '1 sipariş şu an seçilemez.',
  });
});

test('okutulan numaralar seçime eklenir; kilitli ve bulunmayan ayrılır', () => {
  const row = (key: string, orderNumber: string) => ({ key, orderNumber, packageId: `p-${orderNumber}` }) as unknown as CargoRow;
  const rows = [row('a', '111'), row('b', '222'), row('c', '333')];
  const result = scanRows(rows, '111\n222, 333 999', new Set(['b']), (r) => (r.key === 'c' ? 'kilitli' : null));
  assert.deepEqual(result?.keys, ['a', 'b']);
  assert.deepEqual(result?.outcome, { added: 1, already: 1, blocked: [{ orderNumber: '333', reason: 'kilitli' }], missing: ['999'] });
  assert.equal(scanRows(rows, '   ', new Set(), () => null), null);
});
