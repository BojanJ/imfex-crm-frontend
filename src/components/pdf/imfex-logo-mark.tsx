import React from 'react';

interface ImfexLogoMarkProps {
  className?: string;
  /**
   * "dark"  = dark navy logo (for light/white backgrounds, e.g. PDFs)
   * "light" = white logo (for dark navy backgrounds, e.g. offer cover)
   * "auto"  = switches automatically with Tailwind light/dark theme
   */
  variant?: 'dark' | 'light' | 'auto';
  alt?: string;
}

/**
 * Official IMFEX GROUP PNG logo component (light & dark transparent variants).
 */
export const ImfexLogoMark: React.FC<ImfexLogoMarkProps> = ({
  className = 'h-14 w-auto',
  variant = 'dark',
  alt = 'IMFEX GROUP',
}) => {
  if (variant === 'auto') {
    return (
      <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/imfex-logo-dark.png"
          alt={alt}
          className={`${className} dark:hidden object-contain`}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/imfex-logo-light.png"
          alt={alt}
          className={`${className} hidden dark:block object-contain`}
        />
      </>
    );
  }

  const src =
    variant === 'light'
      ? '/images/imfex-logo-light.png'
      : '/images/imfex-logo-dark.png';

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={`${className} object-contain`} />
  );
};
