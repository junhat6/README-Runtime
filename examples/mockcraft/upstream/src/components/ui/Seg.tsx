import { cn } from "@/lib/cn";

/** Segmented-control container. */
export function Seg({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex gap-0.5 rounded-[9px] border border-line bg-ink-750 p-[3px]", className)}>
      {children}
    </div>
  );
}

type SegButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  active?: boolean;
  /** When active, fill with accent (mode switch) instead of the subtle ink fill. */
  accent?: boolean;
};

/** A button within a {@link Seg}. */
export function SegButton({ active, accent, className, children, ...rest }: SegButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        active
          ? accent
            ? "bg-accent text-white"
            : "bg-ink-700 text-fg shadow-[inset_0_0_0_1px_var(--color-line-2)]"
          : "text-fg-dim hover:text-fg",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
