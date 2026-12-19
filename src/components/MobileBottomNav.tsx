"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, House, LogOut, Menu, UserRound, X, Zap, type LucideIcon } from "lucide-react";
import { FLOW_STEPS, MobileQuickActions } from "./SidebarQuickFlow";
import "./MobileBottomNav.css";

type Group = { title: string; items: { href: string; label: string; icon: LucideIcon }[] };
const tabs = [
  { label: "Home", icon: House },
  { label: "Workspace", icon: UserRound },
  { label: "Quick Actions", icon: Zap },
  { label: "Activities", icon: CalendarDays },
  { label: "More", icon: Menu },
];

export function MobileBottomNav({ groups, onLogout }: { groups: Group[]; onLogout: () => void }) {
  const pathname = usePathname();
  const [sheet, setSheet] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const startY = useRef<number | null>(null);
  const [workspace, sales, activities, ...moreGroups] = groups;
  const matches = ({ href }: { href: string }) => pathname === href || pathname.startsWith(href + "/");
  const activeIndex = sheet ?? (pathname === "/" ? 0 : workspace?.items.some(matches) ? 1 :
    activities?.items.some(matches) ? 3 : FLOW_STEPS.some(matches) ? 2 : 4);

  useEffect(() => {
    dialog.current?.close();
  }, [pathname]);

  useEffect(() => {
    if (sheet === null) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (desktop.matches) dialog.current?.close(); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [sheet]);

  const close = () => dialog.current?.close();
  const links = (group: Group) => group.items.map(({ href, label, icon: Icon }) => (
    <Link key={href} href={href} onClick={close} aria-current={matches({ href }) ? "page" : undefined}
      className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-muted aria-[current=page]:bg-secondary aria-[current=page]:font-bold">
      <Icon size={18} />{label}
    </Link>
  ));

  return <>
    <nav aria-label="Mobile main navigation" className="mobile-bottom-nav lg:hidden">
      <div className="mobile-bottom-nav__bar">
        <div className="mobile-bottom-nav__items" style={{ "--active-index": activeIndex } as CSSProperties}>
          <div aria-hidden="true" className="mobile-bottom-nav__wave-track">
            <svg key={activeIndex} className="mobile-bottom-nav__wave" viewBox="0 0 80 24" preserveAspectRatio="none">
              <path d="M0 24 C16 24 20 22 28 12 C34 4 36 3 40 3 C44 3 46 4 52 12 C60 22 64 24 80 24 Z" />
            </svg>
          </div>
          {tabs.map(({ label, icon: Icon }, index) => {
            const content = <><Icon aria-hidden className="mobile-bottom-nav__icon" size={21} />
              <span>{index === 2 ? "Quick" : label}</span></>;
            const props = { className: "mobile-bottom-nav__tab", "data-active": activeIndex === index };
            return index === 0 ? <Link key={label} {...props} href="/" aria-current={pathname === "/" ? "page" : undefined}>{content}</Link> :
              <button key={label} {...props} type="button" aria-label={label} aria-haspopup="dialog"
                aria-expanded={sheet === index} onClick={() => {
                  setSheet(index);
                  dialog.current?.showModal();
                }}>{content}</button>;
          })}
        </div>
      </div>
    </nav>
    <dialog ref={dialog} className="crm-mobile-sheet" aria-labelledby="mobile-menu-title"
      onClose={() => setSheet(null)} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div>
        <header className="sticky top-0 z-10 touch-none bg-card px-4 pt-2"
          onPointerDown={event => {
            startY.current = event.clientY;
            if (!(event.target as Element).closest("button")) event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={event => {
            if (startY.current !== null && event.clientY - startY.current > 55) close();
            startY.current = null;
          }}>
          <div className="mx-auto h-1 w-10 rounded-full bg-muted-foreground/40" />
          <div className="flex items-center justify-between">
            <h2 id="mobile-menu-title" className="font-bold">{sheet === null ? "" : tabs[sheet].label}</h2>
            <button type="button" aria-label="Close menu" onClick={close} className="grid size-11 place-items-center"><X size={20} /></button>
          </div>
        </header>
        <div className="px-3 pb-4">
          {sheet === 1 && links(workspace)}
          {sheet === 2 && <MobileQuickActions onClose={close} />}
          {sheet === 3 && links(activities)}
          {sheet === 4 && <>
            {[sales, ...moreGroups].filter((group): group is Group => !!group && group.items.length > 0).map(group => (
              <details key={group.title} open={group.items.some(matches)}>
                <summary className="cursor-pointer rounded-xl px-3 py-4 text-sm font-bold">{group.title}</summary>
                {links(group)}
              </details>
            ))}
            <button type="button" className="mt-2 flex w-full items-center gap-3 border-t px-3 py-4 text-sm font-semibold"
              onClick={() => { close(); onLogout(); }}><LogOut size={18} />Logout</button>
          </>}
        </div>
      </div>
    </dialog>
  </>;
}
