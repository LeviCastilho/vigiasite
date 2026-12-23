/** "Vigia" também é a janela redonda dos navios. As barras são as checagens. */
export function Logo({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="13" fill="none" className="stroke-signal" strokeWidth="2.5" />
      <path
        d="M9.5 18v3M13 15v6.5M16.5 17.5v5M20 14v7.5M23.5 17v3.5"
        className="stroke-up"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

const WAVES = [
  22, 34, 28, 46, 58, 44, 62, 78, 66, 84, 70, 92, 80, 64, 76, 56, 68, 48, 38, 52, 34, 26,
];

/** Ilustração da tela de entrada: o mar visto pela vigia, feito de barras de checagem. */
export function Porthole({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 400" className={className} aria-hidden="true">
      <defs>
        <clipPath id="porthole-glass">
          <circle cx="200" cy="200" r="148" />
        </clipPath>
        <radialGradient id="porthole-sky" cx="0.68" cy="0.28" r="0.9">
          <stop offset="0" stopColor="#2c5566" />
          <stop offset="0.45" stopColor="#173039" />
          <stop offset="1" stopColor="#0c1a20" />
        </radialGradient>
      </defs>

      <circle cx="200" cy="200" r="192" className="fill-raised" />
      <circle cx="200" cy="200" r="170" className="fill-panel" />
      {Array.from({ length: 8 }, (_, index) => (
        <circle
          key={index}
          cx={200 + 181 * Math.cos((index * Math.PI) / 4 + Math.PI / 8)}
          cy={200 + 181 * Math.sin((index * Math.PI) / 4 + Math.PI / 8)}
          r="5"
          className="fill-line"
        />
      ))}

      <g clipPath="url(#porthole-glass)">
        <rect width="400" height="400" fill="url(#porthole-sky)" />
        <circle cx="262" cy="138" r="26" className="fill-ink" />
        {WAVES.map((height, index) => (
          <rect
            key={index}
            x={48 + index * 14}
            y={352 - height * 1.55}
            width="9"
            height="240"
            rx="4.5"
            className={index === 15 ? "fill-warn-fill" : "fill-up-fill"}
            opacity={0.45 + (height / 92) * 0.55}
          />
        ))}
      </g>
      <circle cx="200" cy="200" r="148" fill="none" className="stroke-signal" strokeWidth="5" />
    </svg>
  );
}
