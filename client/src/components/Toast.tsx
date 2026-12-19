import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";

export type ToastTone = "success" | "error" | "warning" | "info";
interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
}

interface ToastContextValue {
  notify: (text: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({ notify: () => undefined });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const notify = useCallback((text: string, tone: ToastTone = "success") => {
    const id = nextId.current++;
    setToasts((current) => [...current.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 3800);
  }, []);

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-5 z-[80] flex flex-col items-center gap-2 px-4"
        role="status"
        aria-live="polite"
      >
        {toasts.map((toast) => {
          const Icon = toast.tone === "success" ? CheckCircle2 : toast.tone === "info" ? Info : AlertCircle;
          const toneClass = toast.tone === "success"
            ? "border-[#ccd2b8] bg-[#eef0e4] text-[#2e4034]"
            : toast.tone === "warning"
              ? "border-[#EAD9AD] bg-[#FFF8E6] text-[#7A5A1C]"
              : toast.tone === "error"
                ? "border-[#E7C4C4] bg-[#FBEEEE] text-[#8F1C13]"
                : "border-[#D9DED9] bg-[#FFFDF6] text-[#2a2d24]";
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex max-w-[min(92vw,440px)] items-start gap-2 rounded-2xl border px-4 py-3 text-sm font-medium shadow-[0_16px_40px_rgba(42,45,36,.12)] ${toneClass}`}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.9} />
              <span>{toast.text}</span>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
