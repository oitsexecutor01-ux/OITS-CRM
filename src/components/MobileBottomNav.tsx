"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import "./MobileBottomNav.css";

type NavItem = { href: string; label: string; icon: LucideIcon };

// Crest-inspired moving bottom wave; active selection follows the actual route.
export function MobileBottomNav({ items }: { items: readonly NavItem[] }) {
  const pathname = usePathname();
  const bar = useRef<HTMLDivElement>(null);
  const activeIndex = items.findIndex(item => item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`));

  useEffect(() => {
    const element = bar.current;
    const selected = element?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!element || !selected) return;
    element.scrollTo({
      left: selected.offsetLeft + 10 - (element.clientWidth - selected.offsetWidth) / 2,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [pathname, activeIndex]);

  return <nav aria-label="Mobile main navigation" className="mobile-bottom-nav lg:hidden">
    <div ref={bar} className="mobile-bottom-nav__bar">
      <div className="mobile-bottom-nav__items" style={{ "--active-index": Math.max(0, activeIndex) } as CSSProperties}>
      <div aria-hidden="true" className="mobile-bottom-nav__wave-track" style={{ opacity: activeIndex < 0 ? 0 : 1 }}>
        <svg key={activeIndex} className="mobile-bottom-nav__wave" viewBox="0 0 80 24" preserveAspectRatio="none">
          <path d="M0 24 C16 24 20 22 28 12 C34 4 36 3 40 3 C44 3 46 4 52 12 C60 22 64 24 80 24 Z" />
        </svg>
      </div>
      {items.map((item, index) => {
        const Icon = item.icon;
        const active = index === activeIndex;
        return <Link key={item.href} href={item.href} aria-label={item.label} title={item.label} aria-current={active ? "page" : undefined}
          className="mobile-bottom-nav__tab" data-active={active}>
          <Icon aria-hidden="true" className="mobile-bottom-nav__icon" size={21} strokeWidth={1.8} />
          <span>{item.label}</span>
        </Link>;
      })}
      </div>
    </div>
  </nav>;
}
