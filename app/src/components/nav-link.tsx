"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-lg px-3 py-2 text-sm text-foreground outline-none transition-colors hover:bg-bg-light hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
        active && "bg-bg-muted font-semibold",
      )}
    >
      {children}
    </Link>
  );
}
