import type { SVGProps } from "react";

/** Measured G: a tracking rail whose crossbar overshoots the bowl. The stem is a T, not an arrow. */
export const BRAND_MARK_PATH =
  "M6 5h18v5H11v11h11v5H6V5zm8 8h14v5h-4v5h-5v-5h-5v-5z";

export function BrandMark({
  size = 28,
  title,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="currentColor"
      role={title ? "img" : "presentation"}
      aria-hidden={title ? undefined : true}
      focusable="false"
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <path d={BRAND_MARK_PATH} />
    </svg>
  );
}
