import React from "react";

interface BrandMarkIconProps {
  size?: number;
  className?: string;
}

/**
 * The Mutrr "m." mark. Draws in `currentColor` so it follows the
 * neutral foreground treatment of the surface that contains it.
 */
export function BrandMarkIcon({ size = 24, className }: BrandMarkIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="6 6 88 88"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <g transform="translate(3.5 0)">
        <path
          d="M16 28V72M16 42a14 14 0 0 1 28 0V72M44 56a11 11 0 0 1 22 0V72"
          stroke="currentColor"
          strokeWidth="10.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="81" cy="71" r="6.5" fill="currentColor" />
      </g>
    </svg>
  );
}
