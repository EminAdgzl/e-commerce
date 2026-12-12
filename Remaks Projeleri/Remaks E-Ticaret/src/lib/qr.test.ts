import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeQr, formatBits, qrSvg, rsRemainder } from "./qr";

test("Reed-Solomon: standarttaki örnek (HELLO WORLD, 1-M)", () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsRemainder(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test("biçim bilgisi: M seviyesi, maske 0 ve 5", () => {
  assert.equal(formatBits(0).toString(2).padStart(15, "0"), "101010000010010");
  assert.equal(formatBits(5).toString(2).padStart(15, "0"), "100000011001110");
});

test("boyut metin uzunluğuna göre seçilir, köşe desenleri yerinde", () => {
  const small = encodeQr("https://remaks.com.tr/kurulum/a");
  assert.equal(small.length, 29); // sürüm 3
  const long = encodeQr(`https://remaks.com.tr/kurulum/${"x".repeat(120)}`);
  assert.ok(long.length >= 45);
  for (const m of [small, long]) {
    const n = m.length;
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
      assert.equal(m[cy][cx], true);
      assert.equal(m[cy - 2][cx], false);
      assert.equal(m[cy - 3][cx], true);
    }
    assert.equal(m[n - 8][8], true); // koyu modül
  }
  assert.match(qrSvg("abc"), /^<svg/);
});
