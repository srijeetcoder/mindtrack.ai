import { useEffect } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useModalFocus } from "../lib/useModalFocus";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  loading = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  // CP30: initial focus (Cancel first), Tab trap, Escape, focus return.
  const dialogRef = useModalFocus<HTMLDivElement>(open, onCancel, { escapeEnabled: !loading });
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [open]);

  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2a2d24]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loading) onCancel();
      }}
    >
      <div className="w-full max-w-md rounded-[24px] border border-[#e3dfd2] bg-[#FFFDF6] p-6 shadow-2xl">
        <div className="flex items-start gap-2.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#FBEEEE] text-[#A3392F]">
            <AlertTriangle className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div>
            <h3 id="confirm-dialog-title" className="text-lg font-semibold text-[#2a2d24]">{title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#65685c]">{description}</p>
          </div>
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" disabled={loading} onClick={onCancel} className="btn-secondary min-h-11 px-4 text-sm">
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            aria-busy={loading}
            onClick={() => void onConfirm()}
            className="btn-destructive inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
