import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BoardGroup, BoardLine } from '../../server/board.ts';
import {
  bulkPlan,
  openSplitPackages,
  planEachLine,
  planEachUnit,
  planProblem,
  planShape,
  planToGroups,
  splittablePackages,
  startPlan,
  withRemainder,
  type SplitLineView,
} from './splitView.ts';

const NOW = Date.parse('2026-11-14T10:00:00+03:00');

const line = (over: Partial<BoardLine>): BoardLine => ({
  marketplace: 'trendyol',
  packageId: 'P1',
  lineId: '11',
  orderNumber: 'S1',
  rawStockCode: 'RMK-1',
  productName: 'Masa',
  displayName: null,
  customerName: 'Ayşe',
  cargoCompany: 'Aras Kargo Marketplace',
  cargoCode: '',
  quantity: 1,
  rawStatus: 'Picking',
  panelStatus: 'ISLEMDE',
  deadlineAt: NOW + 3_600_000,
  extensionDeadlineAt: null,
  orderDate: NOW - 3_600_000,
  urgency: 'BUGUN',
  stale: false,
  ...over,
});
const group = (lines: BoardLine[]) => ({ sku: 'RMK-1', lines }) as unknown as BoardGroup;

const lines: SplitLineView[] = [
  { lineId: '11', productName: 'Masa', sku: 'M', quantity: 1 },
  { lineId: '22', productName: 'Sandalye', sku: 'S', quantity: 3 },
];

test('bölünebilir paketler: desteklenen pazaryerlerinde en az 2 adet; durumu uymayan paket sebebiyle; sipariş bazında bütün paketler', () => {
  const groups = [
    group([
      line({}),
      line({ lineId: '22', productName: 'Sandalye', quantity: 3 }),
      line({ packageId: 'P2', lineId: '33', orderNumber: 'S2' }),
      line({ packageId: 'P3', lineId: '44', orderNumber: 'S3', quantity: 2, panelStatus: 'KAPANDI' }),
      line({ marketplace: 'hepsiburada', packageId: 'H1', quantity: 5 }),
      line({ marketplace: 'hepsiburada', packageId: '', lineId: 'U1', quantity: 3 }),
      line({ marketplace: 'pazarama', packageId: 'PZ', quantity: 3 }),
      line({ marketplace: 'n11', packageId: 'N1', lineId: '55', quantity: 2, rawStatus: 'Picking' }),
      line({ marketplace: 'idefix', packageId: 'I1', lineId: '66', quantity: 1 }),
    ]),
  ];
  const rows = splittablePackages(groups);
  // Hepsiburada paketsiz kalem, Pazarama (bölme yok) ve tek kalemli İdefix gönderisi listede yok.
  assert.deepEqual(rows.map((r) => [r.packageId, r.units, r.lines.length]), [['P1', 4, 2], ['H1', 5, 1], ['N1', 2, 1]]);
  assert.match(String(rows.find((r) => r.packageId === 'H1')!.blockReason), /paketlenmiş/);
  assert.equal(rows.find((r) => r.packageId === 'N1')!.blockReason, null);
  assert.equal(openSplitPackages(groups).get('trendyol|S2')?.length, 1);
});

test('hazır planlar: her adet ayrı, her ürün ayrı; kalan ana pakete düşer', () => {
  assert.deepEqual(planEachUnit(lines), [
    [1, 0],
    [0, 1],
    [0, 1],
    [0, 1],
  ]);
  assert.deepEqual(planEachLine(lines), [
    [1, 0],
    [0, 3],
  ]);
  assert.equal(planEachLine([lines[1]!]), null);
  assert.equal(planEachUnit([{ ...lines[1]!, quantity: 25 }]), null);
  assert.deepEqual(startPlan(lines), [
    [1, 3],
    [0, 0],
  ]);
  // İkinci pakete 2 sandalye verilince ana pakette 1 masa + 1 sandalye kalır.
  assert.deepEqual(withRemainder([[1, 3], [0, 2]], lines), [
    [1, 1],
    [0, 2],
  ]);
});

test('plan denetimi ve sunucuya giden gruplar', () => {
  assert.match(String(planProblem(startPlan(lines), lines)), /iki pakete/);
  assert.match(String(planProblem([[1, -1], [0, 4]], lines)), /aşıyor/);
  const plan = withRemainder([[0, 0], [0, 2], [0, 0]], lines);
  assert.equal(planProblem(plan, lines), null);
  const groups = planToGroups(plan, lines);
  assert.deepEqual(groups, [[{ lineId: '11', quantity: 1 }, { lineId: '22', quantity: 1 }], [{ lineId: '22', quantity: 2 }]]);
  assert.equal(planShape(groups), '2 + 2');
});

test('İdefix adet bazlı bölmez: bir ürün bütün olarak tek pakete gider', () => {
  const two = [
    { lineId: '1', productName: 'A', sku: 'A', quantity: 2 },
    { lineId: '2', productName: 'B', sku: 'B', quantity: 1 },
  ];
  assert.equal(planEachUnit(two, false), null);
  assert.match(String(planProblem([[1, 1], [1, 0]], two, false)), /adet bazlı/);
  assert.equal(planProblem([[2, 0], [0, 1]], two, false), null);
});

test('toplu bölme kuralına uymayan paket sebebiyle atlanır', () => {
  const row = splittablePackages([group([line({ quantity: 2 })])])[0]!;
  assert.ok('plan' in bulkPlan(row, 'adet'));
  assert.match((bulkPlan(row, 'urun') as { skip: string }).skip, /tek çeşit/);
});
