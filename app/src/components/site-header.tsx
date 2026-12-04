import Image from "next/image";
import Link from "next/link";
import { NavLink } from "@/components/nav-link";
import { pl } from "@/lib/i18n/pl";

export function SiteHeader({ businessDate, showAnalytics }: { businessDate: string; showAnalytics: boolean }) {
  return (
    <header className="border-b border-line-default bg-bg-surface">
      <div className="mx-auto flex min-h-[72px] w-full max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-8">
        <Link href="/" className="flex shrink-0 items-center gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <Image src="/logo.svg" alt={pl.app.logoAlt} width={150} height={26} priority />
          <span className="hidden text-base font-semibold text-text-primary md:inline">{pl.app.productName}</span>
        </Link>
        <nav aria-label={pl.app.mainNavLabel} className="flex items-center gap-1">
          <NavLink href="/">{pl.app.nav.newCase}</NavLink>
          <NavLink href="/sprawy">{pl.app.nav.cases}</NavLink>
          {showAnalytics ? <NavLink href="/analityka">{pl.app.nav.analytics}</NavLink> : null}
        </nav>
        <p className="ml-auto text-xs text-text-muted">{pl.app.businessDate(businessDate)}</p>
      </div>
    </header>
  );
}
