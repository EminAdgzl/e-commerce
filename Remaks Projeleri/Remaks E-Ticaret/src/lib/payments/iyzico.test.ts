import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";
import {
  authorizationHeader,
  createIyzicoProvider,
  decimalToKurus,
  initializeBody,
  kurusToDecimal,
  normalizeSignaturePrice,
  toGsm,
  type IyzicoResponse,
} from "./iyzico";
import type { PaymentRequest } from "./types";

const API_KEY = "sandbox-api";
const SECRET = "sandbox-secret";
const hmac = (value: string) => createHmac("sha256", SECRET).update(value).digest("hex");

const request: PaymentRequest = {
  reference: "ref-1",
  amountKurus: 7_499_80,
  orderNumber: "RMK-1",
  callbackUrl: "http://localhost:3000/api/odeme/bildirim/iyzico",
  buyer: { id: "M1", fullName: "Ayşe Nur Yılmaz", email: "a@ornek.test", phone: "0532 123 45 67", ip: null },
  address: { fullName: "Ayşe Nur Yılmaz", line: "Örnek Mah. No 5", district: "Torbalı", city: "İzmir" },
  items: [
    { id: "SKU1", name: "Dolap", category: "Mobilya", priceKurus: 7_350_00 },
    { id: "KARGO", name: "Kargo", category: "Kargo", priceKurus: 149_80 },
  ],
};

/** Belgedeki formülle bağımsız yazılmış sahte iyzico sunucusu: imzası yanlış isteği reddeder. */
let server: Server;
let baseUrl = "";
let nextRetrieve: (body: { token: string; conversationId: string }) => { status: number; json: IyzicoResponse };
let lastInitialize: ReturnType<typeof initializeBody> | null = null;

function signedRetrieve(overrides: Partial<IyzicoResponse> = {}): IyzicoResponse {
  const data: IyzicoResponse = {
    status: "success",
    paymentStatus: "SUCCESS",
    paymentId: "123",
    currency: "TRY",
    basketId: "RMK-1",
    conversationId: "ref-1",
    paidPrice: "7499.80",
    price: "7499.80",
    token: "tok-1",
    fraudStatus: 1,
    ...overrides,
  };
  const trim = (v: unknown) => String(v).replace(/\.?0+$/, "");
  data.signature = hmac(
    [data.paymentStatus, data.paymentId, data.currency, data.basketId, data.conversationId, trim(data.paidPrice), trim(data.price), data.token].join(":"),
  );
  return data;
}

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const send = (status: number, json: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(json));
      };
      const auth = Buffer.from(String(req.headers.authorization).replace("IYZWSv2 ", ""), "base64").toString();
      const match = /^apiKey:(.+)&randomKey:(.+)&signature:(.+)$/.exec(auth);
      if (!match || match[1] !== API_KEY || match[3] !== hmac(match[2] + req.url + raw)) {
        return send(401, { status: "failure", errorCode: "1000" });
      }
      const body = JSON.parse(raw);
      if (req.url === "/payment/iyzipos/checkoutform/initialize/auth/ecom") {
        lastInitialize = body;
        const token = "tok-1";
        return send(200, {
          status: "success",
          conversationId: body.conversationId,
          token,
          paymentPageUrl: "https://sandbox-cpp.iyzipay.com?token=tok-1",
          signature: hmac(`${body.conversationId}:${token}`),
        });
      }
      const result = nextRetrieve(body);
      return send(result.status, result.json);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});

after(() => server.close());

const provider = () => createIyzicoProvider({ apiKey: API_KEY, secretKey: SECRET, baseUrl });
const lookup = async (token: string) => (token === "tok-1" ? { reference: "ref-1", orderNumber: "RMK-1" } : null);
const callback = (token = "tok-1") => {
  const form = new FormData();
  form.set("token", token);
  return provider().verifyCallback(form, lookup);
};
const retrieveReturns = (json: IyzicoResponse, status = 200) => {
  nextRetrieve = () => ({ status, json });
};

test("tutar dönüşümleri kuruş kaybetmez", () => {
  assert.equal(kurusToDecimal(749980), "7499.80");
  assert.equal(kurusToDecimal(5), "0.05");
  assert.equal(decimalToKurus("7499.80"), 749980);
  assert.equal(decimalToKurus(7499.8), 749980);
  assert.equal(decimalToKurus("100"), 10000);
  assert.equal(decimalToKurus("0.07"), 7);
  assert.equal(decimalToKurus("abc"), null);
  assert.equal(decimalToKurus("1.999"), null);
});

test("imzada sondaki sıfırlar atılır", () => {
  assert.equal(normalizeSignaturePrice("50.00"), "50");
  assert.equal(normalizeSignaturePrice("10.50"), "10.5");
  assert.equal(normalizeSignaturePrice("100"), "100");
  assert.equal(normalizeSignaturePrice(10.5), "10.5");
});

test("telefon +90 biçimine çevrilir", () => {
  for (const phone of ["0532 123 45 67", "532 123 45 67", "+90 532 123 45 67", "90(532)1234567"]) {
    assert.equal(toGsm(phone), "+905321234567");
  }
});

test("yetkilendirme başlığı belgedeki formüle uyar", () => {
  const header = authorizationHeader({ apiKey: API_KEY, secretKey: SECRET }, "/yol", '{"a":1}', "rnd");
  const raw = Buffer.from(header.replace("IYZWSv2 ", ""), "base64").toString();
  assert.equal(raw, `apiKey:${API_KEY}&randomKey:rnd&signature:${hmac('rnd/yol{"a":1}')}`);
});

test("kalem toplamı tutara eşit, ad soyad ayrılır", () => {
  const body = initializeBody(request);
  assert.equal(body.buyer.name, "Ayşe Nur");
  assert.equal(body.buyer.surname, "Yılmaz");
  assert.equal(body.buyer.gsmNumber, "+905321234567");
  const sum = body.basketItems.reduce((total, item) => total + decimalToKurus(item.price)!, 0);
  assert.equal(sum, request.amountKurus);
  assert.equal(body.price, "7499.80");
});

test("ödeme başlatma adres ve token döner, sunucu imzayı kabul eder", async () => {
  const result = await provider().start(request);
  assert.equal(result.token, "tok-1");
  assert.match(result.redirectUrl, /sandbox-cpp/);
  assert.equal(lastInitialize?.basketId, "RMK-1");
});

test("başarılı ödeme tanınır", async () => {
  retrieveReturns(signedRetrieve());
  const result = await callback();
  assert.equal(result?.success, true);
  assert.equal(result?.amountKurus, 749980);
  assert.equal(result?.pending, undefined);
});

test("vade farkında paidPrice yüksek olsa da sipariş tutarı doğrulanır", async () => {
  retrieveReturns(signedRetrieve({ paidPrice: "7800.00" }));
  const result = await callback();
  assert.equal(result?.success, true);
  assert.equal(result?.amountKurus, 749980);
});

test("imzası bozuk yanıt reddedilir", async () => {
  retrieveReturns({ ...signedRetrieve(), price: "1.00" });
  assert.equal(await callback(), null);
});

test("imzası olmayan yanıt reddedilir", async () => {
  retrieveReturns({ ...signedRetrieve(), signature: undefined });
  assert.equal(await callback(), null);
});

test("başka siparişin yanıtı reddedilir", async () => {
  retrieveReturns(signedRetrieve({ basketId: "RMK-BASKA" }));
  assert.equal(await callback(), null);
});

test("bilinmeyen token iyzico'ya hiç sorulmaz", async () => {
  nextRetrieve = () => {
    throw new Error("sorulmamalıydı");
  };
  assert.equal(await callback("sahte"), null);
});

test("reddedilen ödeme başarısız sayılır", async () => {
  retrieveReturns(signedRetrieve({ paymentStatus: "FAILURE", errorMessage: "Yetersiz bakiye" }));
  const result = await callback();
  assert.equal(result?.success, false);
  assert.equal(result?.pending, undefined);
  assert.equal(result?.failureReason, "Yetersiz bakiye");
});

test("sahtecilik incelemesindeki ödeme kargolanamaz, beklemeye alınır", async () => {
  retrieveReturns(signedRetrieve({ fraudStatus: 0 }));
  const result = await callback();
  assert.equal(result?.success, false);
  assert.equal(result?.pending?.holdForReview, true);
});

test("sahtecilik reddi başarısız sayılır", async () => {
  retrieveReturns(signedRetrieve({ fraudStatus: -1 }));
  const result = await callback();
  assert.equal(result?.success, false);
  assert.equal(result?.pending, undefined);
});

test("iyzico 5xx dönerse ödeme başarısız sayılmaz, beklemede kalır", async () => {
  retrieveReturns({}, 503);
  const result = await callback();
  assert.equal(result?.success, false);
  assert.ok(result?.pending);
});

test("yanlış anahtar ödeme başlatamaz", async () => {
  const wrong = createIyzicoProvider({ apiKey: "yanlis", secretKey: "yanlis", baseUrl });
  await assert.rejects(wrong.start(request));
});
