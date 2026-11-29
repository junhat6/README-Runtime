import { forwardRef } from "react";
import { Icon } from "@/lib/icons";
import { cn } from "@/lib/cn";

type IconButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Icon key (see ICONS). */
  icon: string;
  /** Accessible name — required for icon-only buttons (R8 a11y). Also the tooltip. */
  label: string;
  /** Icon size in px (default 16). */
  size?: number;
  /** Highlight as active/toggled-on. */
  active?: boolean;
};

/** 34×34 icon-only button with an enforced accessible name. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, size = 16, active, className, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        "grid h-[34px] w-[34px] place-items-center rounded-lg border border-transparent text-fg-dim transition-colors",
        "hover:border-line hover:bg-ink-750 hover:text-fg",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        "disabled:pointer-events-none disabled:opacity-30",
        active && "border-line bg-ink-750 text-fg",
        className,
      )}
      {...rest}
    >
      <Icon name={icon} style={{ width: size, height: size }} />
    </button>
  );
});

type TextButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Optional leading icon key. */
  icon?: string;
  /** Accent/primary style. */
  primary?: boolean;
};

/** Labelled pill button (optionally with a leading icon). */
export function TextButton({ icon, primary, className, children, ...rest }: TextButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center gap-[7px] whitespace-nowrap rounded-lg border border-transparent px-[11px] py-2 text-[12.5px] font-semibold transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        "disabled:pointer-events-none disabled:opacity-40",
        primary
          ? "bg-accent text-white hover:bg-accent-600"
          : "text-fg-dim hover:border-line hover:bg-ink-750 hover:text-fg",
        className,
      )}
      {...rest}
    >
      {icon ? <Icon name={icon} className="h-[15px] w-[15px]" /> : null}
      {children}
    </button>
  );
}
