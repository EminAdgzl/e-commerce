import assert from "node:assert/strict";
import test from "node:test";
import { clientIp, sameSitePath } from "./site-url";

test("sameSitePath yalnızca site içi yolları kabul eder", () => {
  assert.equal(sameSitePath("/hesabim?x=1#a", "/"), "/hesabim?x=1#a");
  assert.equal(sameSitePath("/urun/kitaplik", "/"), "/urun/kitaplik");
  for (const bad of ["//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "/\r/evil.test", "https://evil.test", "evil.test", "", null, 5]) {
    assert.equal(sameSitePath(bad, "/hesabim"), "/hesabim", String(bad));
  }
});

test("clientIp istemcinin uydurduğu soldaki X-Forwarded-For değerine güvenmez", () => {
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "1.1.1.1, 10.0.0.5" })), "10.0.0.5");
  assert.equal(clientIp(new Headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" })), "203.0.113.7");
  assert.equal(clientIp(new Headers()), null);
});
