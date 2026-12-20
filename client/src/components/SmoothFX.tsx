import { useEffect, useRef } from "react";

/**
 * "Sliding on ice" wheel scrolling + cursor cloud.
 * Desktop fine-pointer only; touch, keyboard, nested scrollers, pinch-zoom
 * and reduced-motion all stay fully native. rAF loops run only while
 * actually gliding/following, then stop — zero idle CPU.
 */

function finePointer() {
  return window.matchMedia("(pointer: fine) and (hover: hover)").matches;
}
function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function installIceScroll(): () => void {
  if (!finePointer() || reducedMotion()) return () => {};
  const root = document.documentElement;
  let target = window.scrollY;
  let current = window.scrollY;
  let raf = 0;
  let gliding = false;

  const maxScroll = () => Math.max(0, root.scrollHeight - window.innerHeight);

  const stop = () => {
    gliding = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    root.classList.remove("ice-gliding");
    root.style.scrollBehavior = "";
    target = current = window.scrollY;
  };

  const step = () => {
    const diff = target - current;
    if (Math.abs(diff) < 0.4) {
      current = target;
      window.scrollTo(0, current);
      stop();
      return;
    }
    current += diff * 0.1;
    window.scrollTo(0, current);
    raf = requestAnimationFrame(step);
  };

  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey) return; // pinch / browser zoom
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const el = event.target as Element | null;
    if (el?.closest("textarea, input, select, [contenteditable='true']")) return;
    // Nested scroller (modal, sidebar nav, panel): let it scroll natively.
    let node: Element | null = el;
    while (node && node !== document.body && node !== root) {
      const style = getComputedStyle(node);
      if (
        (style.overflowY === "auto" || style.overflowY === "scroll") &&
        node.scrollHeight > node.clientHeight + 1
      ) {
        return;
      }
      node = node.parentElement;
    }
    let delta = event.deltaY;
    if (event.deltaMode === 1) delta *= 33;
    else if (event.deltaMode === 2) delta *= window.innerHeight;
    const next = Math.min(maxScroll(), Math.max(0, target + delta));
    if (next === target && !gliding) return; // at the edge: native overscroll
    event.preventDefault();
    target = next;
    if (!gliding) {
      gliding = true;
      current = window.scrollY;
      root.classList.add("ice-gliding");
      root.style.scrollBehavior = "auto";
      raf = requestAnimationFrame(step);
    }
  };

  const onScroll = () => {
    if (!gliding) target = current = window.scrollY;
  };
  const onKey = (event: KeyboardEvent) => {
    if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) stop();
  };
  const onResize = () => {
    target = Math.min(target, maxScroll());
    if (!gliding) current = window.scrollY;
  };

  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("keydown", onKey);
  window.addEventListener("touchstart", stop, { passive: true });
  window.addEventListener("pointerdown", stop);
  window.addEventListener("resize", onResize);
  return () => {
    stop();
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("touchstart", stop);
    window.removeEventListener("pointerdown", stop);
    window.removeEventListener("resize", onResize);
  };
}

export function SmoothFX() {
  const cloudRef = useRef<HTMLDivElement>(null);

  // Pause every CSS animation while the tab is hidden (orbs, waves, rings).
  useEffect(() => {
    const onVis = () => document.documentElement.classList.toggle("tab-hidden", document.hidden);
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); document.documentElement.classList.remove("tab-hidden"); };
  }, []);

  useEffect(() => installIceScroll(), []);

  useEffect(() => {
    const cloud = cloudRef.current;
    if (!cloud || !finePointer() || reducedMotion()) return;
    let tx = -400, ty = -400, x = -400, y = -400, scale = 1, targetScale = 1;
    let raf = 0;
    let visible = false;

    const step = () => {
      x += (tx - x) * 0.08;
      y += (ty - y) * 0.08;
      scale += (targetScale - scale) * 0.08;
      cloud.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(${scale})`;
      if (Math.abs(tx - x) > 0.3 || Math.abs(ty - y) > 0.3 || Math.abs(targetScale - scale) > 0.003) {
        raf = requestAnimationFrame(step);
      } else {
        raf = 0;
      }
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(step); };
    const onMove = (event: PointerEvent) => {
      tx = event.clientX;
      ty = event.clientY;
      if (!visible) {
        visible = true;
        x = tx; y = ty;
        cloud.style.opacity = "1";
      }
      const el = event.target as Element | null;
      targetScale = el?.closest("a, button, [role='button'], input, textarea, select, label") ? 1.3 : 1;
      kick();
    };
    const onLeave = () => { visible = false; cloud.style.opacity = "0"; };
    const onVisibility = () => { if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; } };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return <div ref={cloudRef} className="cursor-cloud" aria-hidden="true" />;
}
