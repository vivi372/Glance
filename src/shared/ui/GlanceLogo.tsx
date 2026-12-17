/**
 * Glance 브랜드 워드마크 SVG 컴포넌트 (라이트/다크 모드 CSS 변수 자동 대응).
 */
export function GlanceLogo({ className = 'h-5 w-auto' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 620 200"
      fill="none"
      role="img"
      aria-label="glance"
      className={className}
    >
      <g fill="var(--text-primary)">
        <path
          fillRule="evenodd"
          d="M 60 46 A 52 52 0 1 1 60 150 A 52 52 0 1 1 60 46 Z M 60 70 A 28 28 0 1 0 60 126 A 28 28 0 1 0 60 70 Z"
        />
        <path d="M 88 49 H 112 V 140 A 52 52 0 0 1 15.9 167.6 L 36.3 154.8 A 28 28 0 0 0 88 140 Z" />
        <rect x="131" y="8" width="24" height="141" />
        <path
          fillRule="evenodd"
          d="M 221 46 A 52 52 0 1 1 221 150 A 52 52 0 1 1 221 46 Z M 221 70 A 28 28 0 1 0 221 126 A 28 28 0 1 0 221 70 Z"
        />
        <rect x="249" y="49" width="24" height="100" />
        <path d="M 292 149 V 49 H 315 V 61 C 324 51 335 46 347 46 C 371 46 386 63 386 92 V 149 H 362 V 94 C 362 76 353 69 340 69 C 325 69 316 79 316 96 V 149 Z" />
        <path d="M 499.9 80.2 A 52 52 0 1 0 485.8 136.6 L 469.7 118.8 A 28 28 0 1 1 477.3 88.4 Z" />
      </g>
      <g fill="var(--accent-signal)">
        <path
          fillRule="evenodd"
          d="M 399 101 C 402 137 427 153 453 153 C 483 153 500 135 516 118 C 524 110 532 107 544 107 H 609.2 A 51 51 0 1 0 508 95 C 496 102 485 117 472 128 C 460 138 446 139 432 135 C 414 130 403 116 399 101 Z M 533.5 89 H 584.5 A 27 27 0 0 0 533.5 89 Z"
        />
        <path d="M 514.5 122.5 A 51 51 0 0 0 604.4 121.2 L 583.1 110.3 A 27 27 0 0 1 535.4 111.1 Z" />
      </g>
    </svg>
  );
}
