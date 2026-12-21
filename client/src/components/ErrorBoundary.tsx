import { Component, type ErrorInfo, type ReactNode } from "react";
import i18n from "../i18n";
import { reloadOnceForChunkError } from "../lib/resilience";

/**
 * Last line of defence: a render/chunk failure shows a reload card
 * instead of unmounting the whole app into a blank gradient page.
 * Stale-chunk errors reload automatically (once, guarded).
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    reloadOnceForChunkError(error);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="grid min-h-[100dvh] place-items-center px-5 text-[#2a2d24]">
        <div className="w-full max-w-sm rounded-[24px] border border-[#e3dfd2] bg-white/85 p-7 text-center shadow-[0_18px_44px_-18px_rgb(60_79_58/35%)]">
          <p className="text-base font-semibold">{i18n.t("common.errorGeneric")}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-primary mt-5 min-h-11 rounded-xl bg-[#3c4f3a] px-5 text-sm font-semibold text-white"
          >
            {i18n.t("common.reloadPage")}
          </button>
        </div>
      </div>
    );
  }
}
