import assert from "node:assert/strict";
import { test } from "node:test";
import { MASCOT_GROUPS, MASCOT_REPLIES, parseMascotCommand, pickReply, type MascotAction } from "./mascot-commands";

test("dolap komutları: Türkçe ve büyük harf fark etmez, cümle içinde de anlaşılır", () => {
  const cases: [string, MascotAction][] = [
    ["sağa geç", "sag"],
    ["SAĞA GEÇ", "sag"],
    ["biraz sola kay", "sol"],
    ["ortaya gel", "orta"],
    ["kenarda dur", "kenar"],
    ["köşeye geç", "kenar"],
    ["hareket etme", "dur"],
    ["dur", "dur"],
    ["kıpırdama", "dur"],
    ["hareket et", "yuru"],
    ["yürü", "yuru"],
    ["görünmeyen bir yere geç", "saklan"],
    ["saklan", "saklan"],
    ["besle", "besle"],
    ["acıktın mı", "besle"],
    ["dans et", "dans"],
    ["zıpla", "zipla"],
    ["uyu", "uyu"],
    ["uyan", "uyan"],
    ["kupon var mı", "kupon"],
    ["kimsin", "kim"],
    ["ne yapabilirsin", "yardim"],
    ["selam", "selam"],
    ["çirkinsin", "laf"],
    ["asdfgh", "bilinmiyor"],
    ["", "bilinmiyor"],
    ["   ", "bilinmiyor"],
  ];
  for (const [text, action] of cases) assert.equal(parseMascotCommand(text), action, text);
});

test("komut ekranındaki her düğme kendi komutuna gider", () => {
  for (const group of MASCOT_GROUPS) {
    for (const button of group.buttons) assert.equal(parseMascotCommand(button.say), button.action, button.label);
  }
  assert.equal(parseMascotCommand("diyet"), "doydun");
});

test("her komutun cevabı var, seçim sınır değerlerde taşmaz", () => {
  for (const list of Object.values(MASCOT_REPLIES)) {
    assert.ok(list.length > 0);
    assert.equal(pickReply(list, 0), list[0]);
    assert.equal(pickReply(list, 0.9999), list.at(-1));
    assert.equal(pickReply(list, 1), list.at(-1));
  }
});
