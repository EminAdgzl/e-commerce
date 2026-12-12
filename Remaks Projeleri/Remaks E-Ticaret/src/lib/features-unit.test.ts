import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import { fitScore } from "./fit-search";
import { normalizeGiftCode } from "./gift-cards";
import { parsePost, postProductSlugs } from "./post-format";
import { validEndpoint, vapidAuthorization } from "./push";

test("rehber biçimi: başlık, liste, ipucu, ürün kartı, güvenli bağlantı", () => {
  const blocks = parsePost("Giriş **kalın** [ölç](/olcuye-gore)\n\n## Dar antre\n- bir\n- iki\n> İpucu: ölç\n[urunler:a-b,c]\n[x](javascript:alert(1))");
  assert.deepEqual(blocks.map((block) => block.type), ["p", "h2", "list", "quote", "products", "p"]);
  assert.equal(blocks[1].type === "h2" && blocks[1].id, "dar-antre");
  assert.deepEqual(postProductSlugs(blocks), ["a-b", "c"]);
  const last = blocks[5];
  assert.ok(last.type === "p" && last.inline.every((part) => part.kind !== "link"), "javascript: bağlantısı düz yazı kalır");
  const first = blocks[0];
  assert.ok(first.type === "p" && first.inline.some((part) => part.kind === "link" && part.href === "/olcuye-gore"));
});

test("ölçüye göre: sığmayan elenir, boşluğu dolduran öne geçer", () => {
  const space = { w: 100, d: 40, h: null };
  assert.equal(fitScore({ widthCm: 101, depthCm: 30, heightCm: 80 }, space), null);
  const snug = fitScore({ widthCm: 98, depthCm: 38, heightCm: 180 }, space)!;
  const small = fitScore({ widthCm: 40, depthCm: 20, heightCm: 50 }, space)!;
  assert.ok(snug.score > small.score);
  assert.deepEqual(snug.spare, { w: 2, d: 2, h: null });
});

test("hediye kodu: boşluk, küçük harf ve tire farkı önemsiz", () => {
  assert.equal(normalizeGiftCode("hk 3tzh kdl4"), "HK-3TZH-KDL4");
  assert.equal(normalizeGiftCode("3TZH-KDL4"), "HK-3TZH-KDL4");
  assert.equal(normalizeGiftCode("HK-123"), null);
});

test("uygulama bildirimi: yalnızca bilinen push servisleri, VAPID imzası doğrulanır", () => {
  assert.equal(validEndpoint("https://fcm.googleapis.com/fcm/send/abc"), true);
  assert.equal(validEndpoint("https://web.push.apple.com/QX"), true);
  assert.equal(validEndpoint("https://localhost/x"), false);
  assert.equal(validEndpoint("http://fcm.googleapis.com/x"), false);

  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" });
  process.env.VAPID_PRIVATE_KEY = jwk.d;
  process.env.VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64url");
  const header = vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc");
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
  assert.ok(match);
  const payload = JSON.parse(Buffer.from(match[2], "base64url").toString());
  assert.equal(payload.aud, "https://fcm.googleapis.com");
  const publicKey = createPublicKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, format: "jwk" });
  assert.ok(verify("sha256", Buffer.from(`${match[1]}.${match[2]}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(match[3], "base64url")));
});
