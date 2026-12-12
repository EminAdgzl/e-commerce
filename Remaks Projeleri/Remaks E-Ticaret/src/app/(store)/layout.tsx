import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers } from "@/db/schema";
import { AnnouncementBar } from "@/components/announcement-bar";
import { CartProvider } from "@/components/cart-context";
import { CartDrawer } from "@/components/cart-drawer";
import { AddedToCart } from "@/components/added-to-cart";
import { ExitOffer } from "@/components/exit-offer";
import { Analytics } from "@/components/analytics";
import { CampaignPopup } from "@/components/campaign-popup";
import { GiftPopup } from "@/components/gift-popup";
import { ReferralCapture } from "@/components/referral-capture";
import { StoreConfigProvider } from "@/components/store-config";
import { MobileNav } from "@/components/mobile-nav";
import { PrizeWheel, WheelFab } from "@/components/prize-wheel";
import { ShopMascot } from "@/components/shop-mascot";
import { StoreFooter } from "@/components/store-footer";
import { StoreHeader } from "@/components/store-header";
import { StoreListsProvider } from "@/components/store-lists";
import { WhatsappButton } from "@/components/whatsapp-button";
import { PwaRegister } from "@/components/pwa";
import { getCategoryTree } from "@/lib/catalog";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { favoriteIds } from "@/lib/engagement";
import { categoryCovers } from "@/lib/merchandising";
import { getSiteSettings } from "@/lib/settings";
import { wheelView } from "@/lib/wheel";
import { getStorefront, liveExitCoupon, makeFiller } from "@/lib/storefront";
import { activeGiftLots, expireGifts } from "@/lib/gift-lots";
import { dueCampaignNotice, dueGiftNotice } from "@/lib/notices";

export const dynamic = "force-dynamic";


export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [tree, customer, site, storefront, covers] = await Promise.all([getCategoryTree(), getCurrentCustomer(), getSiteSettings(), getStorefront(), categoryCovers()]);
  // Süresi dolan hediye RemiPara, görev beklenmeden müşteri siteye girince silinir.
  if (customer) await expireGifts(customer.id);
  const [favorites, giftNotice] = customer ? await Promise.all([favoriteIds(customer.id), dueGiftNotice(customer.id)]) : [[], null];
  // Aynı anda tek pencere: hediye varsa o, yoksa müşteriye özel kampanya hatırlatması.
  const campaignNotice = customer && !giftNotice ? await dueCampaignNotice(customer.id) : null;
  // Remi'nin sık hatırlatması için cüzdandaki aktif hediye (pencere gösterilmese de).
  const activeGift = customer ? await activeGiftLots(customer.id) : null;
  // Bakiye taze okunur; süresi dolan hediye az önce silinmiş olabilir.
  const balanceKurus = customer ? ((await db.select({ p: customers.pointsKurus }).from(customers).where(eq(customers.id, customer.id)))[0]?.p ?? 0) : 0;
  const fill = makeFiller(site);
  const announcements = storefront.announcements.flatMap((item) => {
    const text = fill(item.text);
    return text ? [{ text, href: item.href }] : [];
  });
  const wheel = storefront.wheel.enabled ? wheelView(storefront.wheel) : null;
  const exitCode = storefront.exitOffer.enabled ? await liveExitCoupon(storefront.exitOffer.couponCode) : null;

  return (
    <StoreConfigProvider value={{ freeShipMinKurus: site.shipping.freeMinKurus, installments: site.installments, whatsapp: storefront.whatsapp }}>
      <CartProvider>
        <StoreListsProvider initialFavorites={favorites}>
          <AnnouncementBar items={announcements} />
          <StoreHeader />
          <main>{children}</main>
          <CartDrawer />
          <AddedToCart />
          <ExitOffer coupon={exitCode ? { title: storefront.exitOffer.title, text: storefront.exitOffer.text, code: exitCode } : null} />
          <WhatsappButton />
          <ReferralCapture />
          <PwaRegister />
          <Analytics ga4Id={site.tracking.ga4Id} pixelId={site.tracking.metaPixelId} />
          {/* Panelden hediye RemiPara tanımlandıysa ilk girişte bir kez açılır. */}
          {giftNotice && (
            <GiftPopup
              reminder={giftNotice.reminder}
              gifts={giftNotice.lots.map(({ id, remainingKurus, message, expiresAt, source }) => ({ id, remainingKurus, message: source === "wheel" ? "" : message, expiresAt: expiresAt.toISOString() }))}
              firstName={customer?.firstName ?? ""}
            />
          )}
          {campaignNotice && <CampaignPopup reminder={campaignNotice.reminder} campaigns={campaignNotice.campaigns} firstName={customer?.firstName ?? ""} />}
          {/* Çark: açılınca kişiye özel tek kullanımlık kupon verir. Panelden kapatılabilir. */}
          {wheel && <PrizeWheel view={wheel} customerEmail={customer?.email ?? null} />}
          {/* Telefonda maskot varken çark ona ve alt menüye taşınır: sayfa içeriğinin üstünde ikinci bir düğme durmaz. */}
          {wheel && <WheelFab hideOnPhone={storefront.sections.maskot} />}
          {storefront.sections.maskot && (
            <ShopMascot
              wheel={wheel !== null}
              wallet={balanceKurus > 0 ? { balanceKurus, giftKurus: activeGift?.totalKurus ?? 0, giftExpiresAt: activeGift?.soonest?.toISOString() ?? null } : null}
            />
          )}
          <MobileNav tree={tree} covers={covers} accountHref={customer ? "/hesabim" : "/giris"} wheel={wheel !== null} />
          <StoreFooter parents={tree.map(({ id, name, slug }) => ({ id, name, slug }))} company={site.company} whatsapp={storefront.whatsapp} />
        </StoreListsProvider>
      </CartProvider>
    </StoreConfigProvider>
  );
}
