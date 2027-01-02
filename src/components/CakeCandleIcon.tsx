import React from "react";

interface CakeCandleIconProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
}

/**
 * Custom line-art cake slice with lit candle icon matching the Age Clock button style.
 */
export const CakeCandleIcon: React.FC<CakeCandleIconProps> = ({
  className = "w-4 h-4",
  ...props
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.85}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
    {...props}
  >
    {/* Candle flame */}
    <path d="M12 2.2C13.6 3.9 13.7 5.2 12 5.9C10.3 5.2 10.4 3.9 12 2.2Z" />
    {/* Candle stick */}
    <path d="M12 5.9V10.6" />
    {/* Top wedge face */}
    <path d="M4.2 14.2L12.8 9.2C15.6 9.5 18 10.8 19.8 12.6L4.2 14.2Z" />
    {/* Front side wall & bottom */}
    <path d="M4.2 14.2V19.6L19.8 18V12.6" />
    {/* Middle frosting/filling layer */}
    <path d="M4.2 16.9L19.8 15.3" />
  </svg>
);
