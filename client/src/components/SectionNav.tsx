import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { prefersReducedMotion, scrollToSection } from "../lib/format";

export interface SectionNavItem {
  id: string;
  label: string;
}

export function SectionNav({ items, ariaLabel }: { items: SectionNavItem[]; ariaLabel: string }) {
  const [activeId, setActiveId] = useState(items[0]?.id ?? "");
  const navRef = useRef<HTMLElement | null>(null);

  const updateActive = useCallback(() => {
    if (items.length === 0) return;
    let current = items[0].id;
    for (const item of items) {
      const element = document.getElementById(item.id);
      if (!element) continue;
      if (element.getBoundingClientRect().top <= 170) current = item.id;
    }
    const last = items[items.length - 1];
    const scrolledToBottom =
      window.scrollY > 0 &&
      window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (scrolledToBottom) current = last.id;
    setActiveId((previous) => (previous === current ? previous : current));
  }, [items]);

  useEffect(() => {
    updateActive();
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updateActive();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [updateActive]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || !activeId) return;
    const active = nav.querySelector<HTMLElement>(`[data-section-id="${activeId}"]`);
    if (!active) return;
    const targetLeft = active.offsetLeft - nav.clientWidth / 2 + active.clientWidth / 2;
    nav.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [activeId]);

  if (items.length === 0) return null;

  return (
    <nav
      ref={navRef}
      aria-label={ariaLabel}
      className="section-nav smooth-scroll sticky top-[76px] z-20 -mx-1 mb-6 overflow-x-auto rounded-2xl border border-[#e3dfd2] bg-[#FFFDF6]/95 px-2 py-2 shadow-[0_10px_30px_rgba(42,45,36,.06)] backdrop-blur"
    >
      <div className="flex min-w-max items-center gap-1.5">
        {items.map((item, index) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              data-section-id={item.id}
              onClick={() => {
                setActiveId(item.id);
                scrollToSection(item.id, 138);
              }}
              aria-current={active ? "location" : undefined}
              className={`section-nav-item inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] focus-visible:ring-offset-2 ${
                active
                  ? "bg-[#3c4f3a] text-white shadow-sm"
                  : "text-[#65685c] hover:bg-[#F1F0EA] hover:text-[#2a2d24]"
              }`}
            >
              <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full text-[10px] font-bold ${active ? "bg-white/15 text-white" : "bg-[#EFEEE8] text-[#65685c]"}`}>
                {index + 1}
              </span>
              {item.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function BackToTop() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setVisible(window.scrollY > 520);
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" })}
      aria-label={t("common.backToTop")}
      title={t("common.backToTop")}
      className="back-to-top back-to-top-in fixed bottom-5 right-5 z-30 inline-flex min-h-11 items-center gap-2 rounded-full border border-[#dde0cd] bg-[#FFFDF6] px-4 py-2.5 text-xs font-semibold text-[#3c4f3a] shadow-[0_14px_36px_rgba(42,45,36,.16)] transition hover:-translate-y-0.5 hover:border-[#3c4f3a] hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3c4f3a] focus-visible:ring-offset-2"
    >
      <ArrowUp className="h-4 w-4" strokeWidth={1.9} />
      <span className="hidden sm:inline">{t("common.backToTop")}</span>
    </button>
  );
}
