import React from "react";

/** A filled map pin with a hole, which looks different from the outlined pin of the Minimap. */
export const LocationPinIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#ea4335"
      fillRule="evenodd"
      d="M12 1.5c-4.3 0-7.75 3.4-7.75 7.65 0 5.5 6.2 9.35 7.05 13 .16.7 1.24.7 1.4 0 .85-3.65 7.05-7.5 7.05-13C19.75 4.9 16.3 1.5 12 1.5Zm0 10.6a2.9 2.9 0 1 1 0-5.8 2.9 2.9 0 0 1 0 5.8Z"
    />
  </svg>
);
