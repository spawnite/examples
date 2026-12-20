interface CoinProps {
    className?: string;
}

/** The island's coin: gold with a star, ringed in dark brown, drawn in
 *  SVG so it stays sharp at every size the HUD takes. */
export function Coin({ className }: CoinProps) {
    return (
        <svg viewBox="0 0 32 32" aria-hidden className={className}>
            <circle cx="16" cy="16" r="14.5" fill="#3b1f0b" />
            <circle cx="16" cy="16" r="12.5" fill="#f5b020" />
            <circle cx="16" cy="15" r="10" fill="#ffd34d" />
            <path
                d="M16 8.5l2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z"
                fill="#f5a70f"
                stroke="#b86e00"
                strokeWidth="1"
                strokeLinejoin="round"
            />
            <ellipse
                cx="11.5"
                cy="10"
                rx="3"
                ry="1.6"
                fill="#fff6c8"
                opacity="0.8"
            />
        </svg>
    );
}
