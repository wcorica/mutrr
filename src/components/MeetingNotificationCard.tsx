import type { ReactNode } from "react";
import { X } from "./icons";
import { cn } from "./lib/utils";
import { BRAND_GLASS_SURFACE } from "./ui/gradientCircle";

interface MeetingNotificationCardProps {
  title: string;
  body: string;
  startLabel: string;
  onStart?: () => void;
  picker?: ReactNode;
  busy?: boolean;
  dismissLabel?: string;
  onDismiss?: () => void;
  ignoreLabel?: string;
  onIgnore?: () => void;
  /** Controls the close button's hover fade. Ignored when `onDismiss` is absent. */
  closeVisible?: boolean;
  className?: string;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

/**
 * Presentational only — shared by the live always-on-top overlay
 * (`MeetingNotificationOverlay`) and the onboarding preview so the two never
 * drift. Behaviour (slide animation, IPC, hover) is layered on by the caller
 * via `className` and the handler props.
 */
export function MeetingNotificationCard({
  title,
  body,
  startLabel,
  onStart,
  picker,
  busy = false,
  dismissLabel,
  onDismiss,
  ignoreLabel,
  onIgnore,
  closeVisible = true,
  className = "",
  onMouseEnter,
  onMouseLeave,
}: MeetingNotificationCardProps) {
  return (
    <div
      className={[
        "relative",
        "bg-surface-primary/95 backdrop-blur-xl",
        "border border-default/70 dark:border-default/60",
        "rounded-xl shadow-lg p-2.5",
        picker ? "min-h-[60px] flex flex-col justify-center" : "",
        className,
      ].join(" ")}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {onDismiss && (
        <button
          data-meeting-region="dismiss"
          onClick={onDismiss}
          disabled={busy}
          aria-label={dismissLabel}
          className={[
            "absolute -left-2.5 -top-2.5 z-10 size-6 rounded-full",
            "flex items-center justify-center",
            "bg-surface-primary border border-default/70 dark:border-default/60 shadow-sm",
            "text-secondary/70 hover:text-primary hover:bg-surface-secondary",
            "transition-all duration-150",
            closeVisible ? "opacity-100 scale-100" : "opacity-0 scale-75 pointer-events-none",
          ].join(" ")}
        >
          <X className="size-3" />
        </button>
      )}

      <div className="flex items-center gap-2.5">
        <div className="shrink-0 bg-brand-solid/10 rounded-md p-1">
          <svg viewBox="0 0 1024 1024" className="w-4.5 h-4.5">
            <rect width="1024" height="1024" rx="241" fill="#0F766E" />
            <g transform="translate(200 174) scale(26)" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
<path d="M5 4h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-6l-5 4v-4H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" />
<path d="M7 11q1.25-3.5 2.5 0t2.5 0t2.5 0t2.5 0" />
</g>
          </svg>
        </div>

        <div className="flex-1 min-w-0">
          <p className="truncate text-[12px] font-semibold text-primary leading-tight">{title}</p>
          <p className="text-[11px] text-secondary leading-tight mt-0.5 break-words">{body}</p>
          {onIgnore && (
            <button
              type="button"
              onClick={onIgnore}
              disabled={busy}
              className="mt-1 text-start text-[11px] leading-tight break-words text-secondary underline-offset-2 hover:text-primary hover:underline disabled:opacity-60"
            >
              {ignoreLabel}
            </button>
          )}
        </div>

        <div
          className={cn(
            BRAND_GLASS_SURFACE,
            "meeting-folder-compound shrink-0 inline-flex items-stretch rounded-full"
          )}
        >
          <button
            onClick={onStart}
            disabled={busy}
            className="whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium hover:brightness-110 active:brightness-95 disabled:opacity-60"
          >
            {startLabel}
          </button>
          {picker}
        </div>
      </div>
    </div>
  );
}
