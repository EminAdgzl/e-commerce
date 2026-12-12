import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileProblem, formatRemaining, groupClaims, searchClaimGroups, tabOfStatus, type PanelClaim } from './claimsView.ts';

const NOW = Date.parse('2026-11-11T12:00:00+03:00');
const HOUR = 3_600_000;

const row = (itemId: string, overrides: Partial<PanelClaim> = {}): PanelClaim => ({
  marketplace: 'trendyol',
  claimId: 'C1',
  itemId,
  orderNumber: '100',
  stockCode: 'RMKDEM-1',
  productName: 'Çalışma Masası',
  customerName: 'Şule Işık',
  quantity: 1,
  claimType: '',
  reason: 'Kusurlu ürün gönderildi',
  customerNote: '',
  status: 'BEKLIYOR',
  rawStatus: 'WaitingInAction',
  claimDate: NOW - 24 * HOUR,
  deadlineAt: NOW + 20 * HOUR,
  images: [],
  cargoCompany: '',
  cargoCode: '',
  cargoTrackingUrl: '',
  amountKurus: 100,
  lastModifiedAt: NOW,
  lastAction: null,
  block: null,
  ...overrides,
});

test('iade grupları: kalemler talepte toplanır, bekleyen kalem talebi bekleyen yapar, en yakın süre alınır', () => {
  const groups = groupClaims([
    row('a', { deadlineAt: NOW + 30 * HOUR }),
    row('b', { status: 'KABUL', deadlineAt: null }),
    row('c', { deadlineAt: NOW + 10 * HOUR }),
    row('x', { claimId: 'C2', status: 'YOLDA', deadlineAt: null }),
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0]!.status, 'BEKLIYOR');
  assert.equal(groups[0]!.quantity, 3);
  assert.equal(groups[0]!.deadlineAt, NOW + 10 * HOUR);
  assert.equal(tabOfStatus(groups[1]!.status), 'yolda');
  assert.equal(tabOfStatus('KAPANDI'), 'sonuc');
});

test('iade arama: Türkçe harf ve büyük-küçük harf farkı gözetmez', () => {
  const groups = groupClaims([row('a'), row('b', { claimId: 'C2', productName: 'Kitaplık', customerName: 'Ali' })]);
  assert.equal(searchClaimGroups(groups, 'calisma').length, 1);
  assert.equal(searchClaimGroups(groups, 'SULE').length, 1);
  assert.equal(searchClaimGroups(groups, 'rmkdem').length, 2);
});

test('kalan süre: 12 saatten az kırmızı, 24 saatten az sarı, dolmuşsa "Süre doldu"', () => {
  assert.deepEqual(formatRemaining(NOW + 5 * HOUR, NOW), { text: '5 sa kaldı', tone: 'danger' });
  assert.deepEqual(formatRemaining(NOW + 20 * HOUR, NOW), { text: '20 sa kaldı', tone: 'warn' });
  assert.deepEqual(formatRemaining(NOW + 72 * HOUR, NOW), { text: '3 gün kaldı', tone: 'muted' });
  assert.deepEqual(formatRemaining(NOW + 30 * 60_000, NOW), { text: '30 dk kaldı', tone: 'danger' });
  assert.equal(formatRemaining(NOW - 1, NOW).text, 'Süre doldu');
});

test('dosya denetimi: tür, boyut ve büyük video için yol gösterir', () => {
  const rules = { maxCount: 5, maxBytes: 5 * 1024 * 1024, extensions: ['jpg', 'png', 'mp4'] };
  assert.equal(fileProblem({ name: 'foto.JPG', size: 1000 }, rules), null);
  assert.match(fileProblem({ name: 'not.heic', size: 1000 }, rules)!, /tür kabul edilmiyor/);
  assert.match(fileProblem({ name: 'video.mp4', size: 12 * 1024 * 1024 }, rules)!, /12 MB.*Videoyu kısaltın/);
  assert.match(fileProblem({ name: 'bos.png', size: 0 }, rules)!, /boş/);
});
