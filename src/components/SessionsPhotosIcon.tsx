import React from "react";

export interface SessionsPhotosIconProps {
  className?: string;
  size?: number;
}

/**
 * 3 Photos Overlaying Each Other Icon for Sessions
 * Displays three overlapping photo cards cascading downward-right
 * with photo landscape frame on the top card.
 */
export const SessionsPhotosIcon: React.FC<SessionsPhotosIconProps> = ({
  className = "w-4 h-4",
  size,
}) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* Photo 1 (Back Card) */}
    <rect x="2" y="2" width="13" height="13" rx="1.5" strokeOpacity="0.45" />
    {/* Photo 2 (Middle Card) */}
    <rect x="5.5" y="5.5" width="13" height="13" rx="1.5" strokeOpacity="0.75" />
    {/* Photo 3 (Front Card with picture landscape and sun) */}
    <rect x="9" y="9" width="13" height="13" rx="1.5" />
    <circle cx="13" cy="13" r="1.15" fill="currentColor" stroke="none" />
    <path d="m21 18.5-3.5-3.5a1.2 1.2 0 0 0-1.6 0L12 18.5" />
  </svg>
);

export default SessionsPhotosIcon;
