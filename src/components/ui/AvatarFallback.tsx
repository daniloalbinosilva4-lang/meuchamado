"use client";

import { useState } from "react";

type AvatarFallbackProps = {
  photoUrl: string | null;
  alt: string;
  initials: string;
  className?: string;
};

export function AvatarFallback({ photoUrl, alt, initials, className = "" }: AvatarFallbackProps) {
  const [errorUrl, setErrorUrl] = useState<string | null>(null);

  const hasError = errorUrl === photoUrl;

  return (
    <div className={`relative flex shrink-0 items-center justify-center bg-[#122B4A] text-white overflow-hidden ${className}`}>
      {photoUrl && !hasError ? (
        <img
          src={photoUrl}
          alt={alt}
          className="h-full w-full object-cover"
          onError={() => setErrorUrl(photoUrl)}
        />
      ) : (
        <span className="flex items-center justify-center w-full h-full font-black">{initials}</span>
      )}
    </div>
  );
}
