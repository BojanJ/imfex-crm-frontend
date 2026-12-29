import React from 'react';

interface ImfexLogoMarkProps {
  className?: string;
}

/**
 * Pure vector SVG reproduction of the IMFEX GROUP vertical "iF" logo mark
 * matching the v3 invoice and dispatch templates.
 */
export const ImfexLogoMark: React.FC<ImfexLogoMarkProps> = ({ className = 'w-14 h-auto' }) => {
  return (
    <svg
      viewBox="0 0 100 122"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="IMFEX GROUP"
    >
      {/* Gray "F" upper horizontal bar */}
      <rect x="33" y="4" width="52" height="15" rx="1" fill="#b8bcc2" />
      {/* Gray "F" middle horizontal bar */}
      <rect x="33" y="25" width="38" height="14" rx="1" fill="#b8bcc2" />
      {/* Gray "F" vertical lower stem */}
      <rect x="33" y="45" width="16" height="40" rx="1" fill="#b8bcc2" />
      {/* Navy "i" dot */}
      <rect x="15" y="13" width="14" height="14" rx="1" fill="#0b1329" />
      {/* Navy "i" vertical stem */}
      <rect x="15" y="33" width="14" height="52" rx="1" fill="#0b1329" />
      {/* Wordmark: IMFEX */}
      <text
        x="50"
        y="105"
        textAnchor="middle"
        fill="#0b1329"
        fontSize="24"
        fontWeight="900"
        letterSpacing="1.5"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        IMFEX
      </text>
      {/* Sub-label: — GROUP — */}
      <line x1="15" y1="115" x2="29" y2="115" stroke="#9ca3af" strokeWidth="1.2" />
      <text
        x="50"
        y="118.5"
        textAnchor="middle"
        fill="#6b7280"
        fontSize="9"
        fontWeight="600"
        letterSpacing="1.4"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        GROUP
      </text>
      <line x1="71" y1="115" x2="85" y2="115" stroke="#9ca3af" strokeWidth="1.2" />
    </svg>
  );
};
