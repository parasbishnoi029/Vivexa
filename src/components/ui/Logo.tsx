import React from "react";

interface LogoProps {
  size?: "sm" | "md" | "lg" | "xl";
  showText?: boolean;
  className?: string;
}

export function Logo({ size = "md", showText = true, className = "" }: LogoProps) {
  const dimensions = {
    sm: { box: 24, text: "text-[15px]" },
    md: { box: 26, text: "text-base" },
    lg: { box: 34, text: "text-xl" },
    xl: { box: 42, text: "text-2xl" },
  }[size];

  return (
    <div className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <span
        className="inline-flex items-center justify-center rounded-md bg-zinc-100 text-zinc-950 shrink-0"
        style={{ width: dimensions.box, height: dimensions.box }}
      >
        <svg
          viewBox="0 0 24 24"
          className="w-[62%] h-[62%]"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M5.5 6.5L12 17.5L18.5 6.5"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>

      {showText && (
        <span
          className={`font-semibold tracking-[-0.025em] text-zinc-50 leading-none ${dimensions.text}`}
          style={{ fontFamily: "var(--font-display)" }}
        >
          Vivexa
        </span>
      )}
    </div>
  );
}
