/**
 * Логотип TauAppAll 2.0: графитовый тайл с лёгким градиентом и стеклянной кромкой,
 * лаймовый телефон с Т-образной отвёрткой, бирюзовая точка-уведомление в углу.
 * Те же формы — в app/icon.svg и в PNG-иконках (outputs/tools/logo2.py).
 */
export default function BrandMark({ size = 96 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 1024 1024" role="img" aria-label="TauAppAll">
      <defs>
        <linearGradient id="tau-tile" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1c2028" />
          <stop offset="1" stopColor="#0f1115" />
        </linearGradient>
        <radialGradient id="tau-glow" cx="0.86" cy="0.1" r="0.75">
          <stop offset="0" stopColor="#c6f432" stopOpacity="0.14" />
          <stop offset="1" stopColor="#c6f432" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="tau-glow2" cx="0.1" cy="0.95" r="0.6">
          <stop offset="0" stopColor="#5ed6c6" stopOpacity="0.07" />
          <stop offset="1" stopColor="#5ed6c6" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="tau-edge" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.18" />
          <stop offset="0.6" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <clipPath id="tau-clip">
          <rect width="1024" height="1024" rx="297" />
        </clipPath>
      </defs>
      <g clipPath="url(#tau-clip)">
        <rect width="1024" height="1024" fill="url(#tau-tile)" />
        <rect width="1024" height="1024" fill="url(#tau-glow)" />
        <rect width="1024" height="1024" fill="url(#tau-glow2)" />
      </g>
      <rect x="6" y="6" width="1012" height="1012" rx="291" fill="none" stroke="url(#tau-edge)" strokeWidth="12" />
      <g fill="#c6f432">
        <rect x="322" y="172" width="380" height="680" rx="104" fill="none" stroke="#c6f432" strokeWidth="60" />
        <rect x="402" y="292" width="220" height="84" rx="42" />
        <rect x="452" y="324" width="120" height="20" rx="10" fill="#0f1115" />
        <rect x="482" y="372" width="60" height="44" />
        <rect x="490" y="410" width="44" height="254" rx="6" />
        <path d="M488 660H536L526 726H498Z" />
        <rect x="462" y="768" width="100" height="22" rx="11" opacity="0.6" />
      </g>
      <circle cx="702" cy="172" r="78" fill="#0f1115" />
      <circle cx="702" cy="172" r="60" fill="#5ed6c6" />
    </svg>
  );
}
