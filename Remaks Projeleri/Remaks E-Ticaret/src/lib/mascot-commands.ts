// Dolabın anladığı komutlar. Yapay zekâ yok, sunucuya gitmez: yazılan cümle anahtar kelimelerle eşleşir.
import { normalizeTr } from "./text";

export type MascotAction =
  | "sag"
  | "sol"
  | "orta"
  | "kenar"
  | "dur"
  | "yuru"
  | "saklan"
  | "besle"
  | "doydun"
  | "dans"
  | "zipla"
  | "uyu"
  | "uyan"
  | "selam"
  | "kim"
  | "kupon"
  | "yardim"
  | "laf"
  | "bilinmiyor";

// Sıra önemli: "hareket etme" "hareket et"ten, "görünmeyen yere geç" "geç"ten önce bakılır.
const RULES: [MascotAction, RegExp][] = [
  ["saklan", /saklan|gizlen|kaybol|gorunme|gozukme|gorunmez|kimse gormesin/],
  ["dur", /hareket etme|kipirdama|kimildama|yerinde dur|olde?gun yerde|sabit|heykel|sakin ol|^dur$|^dur /],
  ["kenar", /kenar|kose|koseye|duvar dibi/],
  ["sag", /saga|^sag$|sag tarafa/],
  ["sol", /sola|^sol$|sol tarafa/],
  ["orta", /orta/],
  ["uyan", /uyan|gunaydin/],
  ["uyu", /uyu|uyku|yat |^yat$|dinlen/],
  ["besle", /besle|ye\b|yemek|acik|karnin|mama|ikram|al sunu/],
  ["doydun", /doydun|diyet|zayifla/],
  ["dans", /dans|oyna|gobek|halay|zeybek/],
  ["zipla", /zipla|hopla|sicra/],
  ["yuru", /yuru|gez|dolas|hareket et|serbest|kos/],
  ["kupon", /kupon|indirim|kampanya|ucuz/],
  ["yardim", /yardim|komut|ne yapabil|neler yap|bilir misin/],
  ["kim", /kimsin|adin ne|nesin|sen kim/],
  ["selam", /selam|merhaba|naber|nasilsin|hey/],
  ["laf", /aptal|salak|kotu|cirkin|sus|gerizekali|kopuk/],
];

export function parseMascotCommand(text: string): MascotAction {
  const value = normalizeTr(text).slice(0, 80);
  if (!value) return "bilinmiyor";
  return RULES.find(([, pattern]) => pattern.test(value))?.[0] ?? "bilinmiyor";
}

export const MASCOT_REPLIES: Record<MascotAction, string[]> = {
  sag: ["Sağa geçtim. Sol taraf zaten çok konuşuyordu.", "Sağ tarafın kirası daha mı ucuzmuş? Geldim."],
  sol: ["Sola geçtim. Menteşelerim bu tarafa daha yatkın.", "Solcuyum artık. Sadece konum olarak."],
  orta: ["Tam ortadayım. Vitrin benim, kimse karışmasın.", "Ortaya geçtim. Bütün gözler bende, biliyorum."],
  kenar: ["Kenara çekildim. Ceza mı bu, anlamadım ama tamam.", "Köşedeyim. Biz dolaplar zaten köşeyi severiz."],
  dur: ["Heykel oldum. Göz kırpmak serbest ama, değil mi?", "Kıpırdamıyorum. 18 mm MDF disiplini."],
  yuru: ["Serbest bırakıldım! Koridor benim.", "Yürüyorum. Ayaklarım demonte gelmedi şükür."],
  saklan: ["Beni burada kimse bulamaz. Gözlerim dışarıda ama olsun.", "Görünmezim şu an. Sakın bana bakma."],
  besle: ["Mmm, menteşe. Biraz az pişmiş.", "Vida mı o? Tam ağzıma göre, 4x40.", "Talaş böreği! Annem de böyle yapardı.", "Teşekkürler. Raflarım şenlendi."],
  doydun: ["Tamam, diyetteyim. Raflarıma yeniden sığıyorum.", "Bıraktım yemeyi. Bugün sadece cila."],
  dans: ["Kapaklarımı konuşturuyorum, izle!", "Bu menteşeler bu ritim için yapıldı."],
  zipla: ["Hop! Raflardakiler devrildiyse özür dilerim.", "Hop! Ben demonteyim, zıplamak riskli aslında."],
  uyu: ["Tamam, kapaklarımı kapattım. Zzz.", "Beş dakika daha. Zzz."],
  uyan: ["Uyandım! Kim demonte etti beni? Ha, hâlâ bütünüm.", "Günaydın. Kahve yok mu, kahve köşesi?"],
  selam: ["Selam! Ben iyiyim, nem oranı da iyi.", "Merhaba! Bugün tozum az, keyfim yerinde."],
  kim: ["Ben Remaks'ın dolabıyım. Ayaklarım var, kirası yok.", "Dolabım. Bazen ipucu veririm, çoğunlukla dururum."],
  kupon: ["Şu an elimde sana özel bir şey yok. Olunca ilk ben söylerim, göz kırparak.", "Sepetine bak, uygun kupon varsa orada çıkar."],
  yardim: ["Şunları bilirim: sağa geç, sola geç, kenarda dur, hareket etme, saklan, besle, dans et, zıpla, uyu, yürü."],
  laf: ["Ben MDF'im, kırılmam. Sadece nemden korkarım.", "Bunu kapağıma alıyorum."],
  bilinmiyor: ["Anlamadım. Ben dolabım, üniversite okumadım. 'Yardım' yaz, ne bildiğimi söyleyeyim.", "Bu benim raflarımı aşar. Sağa geç, besle, saklan gibi şeyler dene."],
};

export type MascotButton = { action: MascotAction; label: string; say: string };

// Komut ekranındaki düğmeler. Her düğme yazılı komutla aynı yoldan geçer, testi de bunu doğrular.
export const MASCOT_GROUPS: { title: string; buttons: MascotButton[] }[] = [
  {
    title: "Nereye gitsin?",
    buttons: [
      { action: "sol", label: "Sola", say: "sola geç" },
      { action: "orta", label: "Ortaya", say: "ortaya gel" },
      { action: "sag", label: "Sağa", say: "sağa geç" },
      { action: "kenar", label: "Kenara", say: "kenarda dur" },
    ],
  },
  {
    title: "Nasıl dursun?",
    buttons: [
      { action: "yuru", label: "Gezsin", say: "yürü" },
      { action: "dur", label: "Dursun", say: "hareket etme" },
      { action: "saklan", label: "Saklansın", say: "saklan" },
      { action: "uyu", label: "Uyusun", say: "uyu" },
    ],
  },
  {
    title: "Biraz eğlence",
    buttons: [
      { action: "besle", label: "Besle", say: "besle" },
      { action: "dans", label: "Dans etsin", say: "dans et" },
      { action: "zipla", label: "Zıplasın", say: "zıpla" },
      { action: "selam", label: "Selam ver", say: "selam" },
    ],
  },
];

// Çok yedirilirse verilecek cevaplar: doyma sayacı dolunca kullanılır.
export const MASCOT_FULL = ["Yeter, kapaklarım kapanmıyor artık.", "Bir menteşe daha yersem raflarım çöker. 'Diyet' yaz."];
export const MASCOT_MAX_FED = 4;

export function pickReply(list: string[], random = Math.random()) {
  return list[Math.min(Math.floor(random * list.length), list.length - 1)];
}
