import { LoaderCircle } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "destructive" | "icon" | "link";
type Size = "sm" | "md" | "lg";
type Tone = "default" | "success" | "error";

const variants: Record<Variant, string> = {
  primary: "border border-transparent bg-primary text-on-primary hover:brightness-110",
  secondary: "border border-transparent bg-surface text-ink hover:bg-rule/70",
  outline: "border border-rule bg-card text-ink hover:bg-surface",
  ghost: "border border-transparent bg-transparent text-ink hover:bg-surface",
  destructive: "border border-transparent bg-stale text-on-primary hover:brightness-110",
  icon: "border border-rule bg-card text-ink hover:bg-surface",
  link: "h-auto border-0 bg-transparent px-0 text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3.5",
  md: "h-10 px-4",
  lg: "h-11 px-[18px]",
};

const tones: Record<Tone, string> = {
  default: "",
  success: "border-fresh text-fresh",
  error: "border-stale text-stale",
};

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant;
    size?: Size;
    tone?: Tone;
    loading?: boolean;
    icon?: ReactNode;
  }
>(function Button(
  { variant = "primary", size = "md", tone = "default", loading = false, icon, className = "", children, disabled, type = "button", ...props },
  ref,
) {
  const iconOnly = variant === "icon";
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-[9px] text-sm font-medium leading-none transition-[background-color,color,border-color,box-shadow,transform,opacity,filter] duration-150 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100 ${iconOnly ? "size-10 px-0" : sizes[size]} ${variants[variant]} ${tone === "default" ? "" : tones[tone]} ${className}`}
      {...props}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : icon}
      {iconOnly ? <span className="sr-only">{children}</span> : <span className={loading ? "opacity-80" : undefined}>{children}</span>}
    </button>
  );
});
