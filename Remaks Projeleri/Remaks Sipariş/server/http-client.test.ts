import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHttpGet, PermanentError } from './http-client.ts';

function scripted(...responses: Array<() => Response | Error>) {
  let calls = 0;
  const fetchImpl = (async () => {
    const next = responses[Math.min(calls, responses.length - 1)]!();
    calls++;
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  return { fetchImpl, count: () => calls };
}

const status = (code: number, body = '', headers: Record<string, string> = {}) => () =>
  new Response(body, { status: code, headers });
const ok = status(200, '{"a":1}');
const sleeps: number[] = [];
const sleep = async (ms: number) => void sleeps.push(ms);
const URL_TEST = 'https://api.test/orders?secret=gizli';

test('401 yeniden denenmez ve kalıcı hatadır', async () => {
  const { fetchImpl, count } = scripted(status(401));
  const get = createHttpGet({ fetchImpl, sleep });
  await assert.rejects(get(URL_TEST, {}), PermanentError);
  assert.equal(count(), 1);
});

test('5xx ve bağlantı hatası yeniden denenir', async () => {
  const { fetchImpl, count } = scripted(status(503), () => new Error('kopma'), ok);
  const get = createHttpGet({ fetchImpl, sleep });
  assert.deepEqual(await get(URL_TEST, {}), { a: 1 });
  assert.equal(count(), 3);
});

test('429 Retry-After süresi kadar bekler', async () => {
  sleeps.length = 0;
  const { fetchImpl } = scripted(status(429, '', { 'Retry-After': '7' }), ok);
  const get = createHttpGet({ fetchImpl, sleep });
  assert.deepEqual(await get(URL_TEST, {}), { a: 1 });
  assert.ok(sleeps.includes(7000));
});

test('deneme hakkı bitince hata verir, sonsuz döngüye girmez', async () => {
  const { fetchImpl, count } = scripted(status(500));
  const get = createHttpGet({ fetchImpl, sleep, retries: 2 });
  await assert.rejects(get(URL_TEST, {}), /sunucu hatası/);
  assert.equal(count(), 3);
});

test('hata mesajına sorgu parametreleri ve yanıt gövdesi girmez', async () => {
  const { fetchImpl } = scripted(status(400, 'TC 11111111111'));
  const get = createHttpGet({ fetchImpl, sleep });
  await assert.rejects(get(URL_TEST, {}), (error: Error) => {
    assert.ok(!error.message.includes('gizli'));
    assert.ok(!error.message.includes('11111111111'));
    return true;
  });
});

test('JSON olmayan yanıt kalıcı hatadır', async () => {
  const { fetchImpl } = scripted(status(200, '<html>'));
  const get = createHttpGet({ fetchImpl, sleep });
  await assert.rejects(get(URL_TEST, {}), PermanentError);
});
