"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { imageUrl } from "@/lib/media-url";
import { formatTry } from "@/lib/money";
import { useProductCount } from "./fit-finder";
import { SceneArt } from "./furniture-art";

const ROOMS = [
  { area: "Salon", kind: "tvunit" },
  { area: "Antre", kind: "shoe" },
  { area: "Mutfak", kind: "kitchen" },
  { area: "Yatak odası", kind: "wardrobe" },
  { area: "Banyo", kind: "bath" },
  { area: "Çocuk odası", kind: "toy" },
  { area: "Ofis", kind: "desk" },
];

const QUESTIONS = ["Hangi oda için bakıyorsun?", "Hangi renk evine uyar?", "Bütçen ne kadar?"];

type Answers = { alan?: string; renk?: string; max?: number };

const optionClass = "flex min-h-11 items-center justify-center rounded-xl bg-white p-2 text-center text-sm font-medium md:min-h-[56px] md:rounded-2xl md:p-3 md:text-base transition-colors hover:bg-brand hover:text-white";

/** Kararsız müşteriye üç soru: cevaplar arama sayfasının kendi filtrelerine dönüşür. */
export function FinderQuiz({ colors, bands, roomPhotos = {} }: { colors: { name: string; hex: string }[]; bands: number[]; roomPhotos?: Record<string, string> }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});

  const params = new URLSearchParams();
  if (answers.alan) params.set("alan", answers.alan);
  if (answers.renk) params.set("renk", answers.renk);
  if (answers.max) params.set("max", String(answers.max / 100));
  const query = params.toString();
  const count = useProductCount(query);

  const answer = (next: Answers) => {
    setAnswers((current) => ({ ...current, ...next }));
    setStep((current) => current + 1);
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(280px,30%)_minmax(0,1fr)] lg:gap-6">
      <div>
        <h2 id="bulucu-baslik" className="section-title">Kararsız mısın? 3 soruda bulalım</h2>
        <ol className="mt-2 flex gap-2 md:mt-5" aria-label="Sorular">
          {QUESTIONS.map((question, index) => (
            <li key={question} aria-current={index === step ? "step" : undefined} className={`h-2 flex-1 rounded-full ${index <= step ? "bg-accent" : "bg-black/10"}`}>
              <span className="sr-only">{index + 1}. {question}</span>
            </li>
          ))}
        </ol>
        {step > 0 && (
          <button type="button" onClick={() => setStep((current) => current - 1)} className="mt-1 flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:underline">
            <ArrowLeft aria-hidden className="size-4" /> Önceki soru
          </button>
        )}
      </div>

      <div aria-live="polite">
        {step < 3 && <p className="card-title">{QUESTIONS[step]}</p>}

        {step === 0 && (
          <ul className="mt-2 grid grid-cols-4 gap-1.5 md:mt-4 md:gap-2 2xl:grid-cols-8">
            {ROOMS.map((room) => (
              <li key={room.area}>
                <button type="button" onClick={() => answer({ alan: room.area })} className="group block w-full overflow-hidden rounded-2xl bg-white text-left font-medium hover:outline-2 hover:outline-ink">
                  {roomPhotos[room.area] ? (
                    // O odaya ait gerçek bir ürünün fotoğrafı.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imageUrl(roomPhotos[room.area], true)} alt={`${room.area} için mobilya`} loading="lazy" className="block aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-105 md:aspect-[4/3]" />
                  ) : (
                    <SceneArt kind={room.kind} color="#b59a6e" className="block aspect-square w-full md:aspect-[4/3]" />
                  )}
                  <span className="block p-1 text-xs leading-tight md:p-2.5 md:text-base">{room.area}</span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => answer({ alan: undefined })} className={`${optionClass} size-full`}>Fark etmez</button>
            </li>
          </ul>
        )}

        {step === 1 && (
          <ul className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:mt-4 md:gap-2 2xl:grid-cols-7">
            {colors.map((color) => (
              <li key={color.name}>
                <button type="button" onClick={() => answer({ renk: color.name })} className="block w-full overflow-hidden rounded-2xl bg-white text-left font-medium hover:outline-2 hover:outline-ink">
                  <span className="swatch block h-14 !rounded-none md:h-24" style={{ "--swatch": color.hex } as React.CSSProperties} />
                  <span className="block p-1.5 text-sm md:p-2.5 md:text-base">{color.name}</span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => answer({ renk: undefined })} className={`${optionClass} size-full`}>Fark etmez</button>
            </li>
          </ul>
        )}

        {step === 2 && (
          <ul className="mt-2 grid grid-cols-2 gap-1.5 md:mt-4 md:gap-2 xl:grid-cols-4">
            {bands.map((band) => (
              <li key={band}>
                <button type="button" onClick={() => answer({ max: band })} className={`${optionClass} price w-full text-sm md:text-lg`}>{formatTry(band)} ve altı</button>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => answer({ max: undefined })} className={`${optionClass} w-full text-sm md:text-lg`}>Fark etmez</button>
            </li>
          </ul>
        )}

        {step === 3 && (
          <div>
            {count === 0 ? (
              <>
                <p className="card-title">Bu seçimlere uyan ürün yok</p>
                <p className="mt-2 text-[15px] text-muted">Bütçeyi genişletmek çoğu zaman yeterli olur.</p>
                <button type="button" onClick={() => setStep(2)} className="btn btn-primary mt-4 min-h-[52px] px-6">Bütçeyi değiştir</button>
              </>
            ) : (
              <>
                <p className="price font-display text-[clamp(32px,2.6vw,52px)] font-semibold leading-none">{count === null ? "Bakıyoruz" : `${count} model`}</p>
                <p className="mt-2 text-[15px] text-muted">Seçimlerine uyanlar hazır.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href={`/arama?${query}`} className="btn btn-primary min-h-[52px] px-6">
                    Modelleri göster <ArrowRight aria-hidden className="size-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setAnswers({});
                      setStep(0);
                    }}
                    className="btn btn-ghost min-h-[52px] px-6"
                  >
                    Baştan başla
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
