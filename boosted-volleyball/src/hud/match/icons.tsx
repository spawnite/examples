//  The match HUD's icons, drawn in `currentColor` where they
//  take the plate's ink.

/** The crossed ball's look. */
export interface CrossedBallProps {
    /** A solid ball with dark seams, for the lockout tag, where the thin
     *  ring's seams blur at play scale. */
    bold?: boolean;
}

/** The crossed ball: a ball with a slash of at least 2 px. */
export function CrossedBall({ bold = false }: CrossedBallProps) {
    if (bold)
        return (
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9.4" fill="currentColor" />
                {/* Seams and the slash's gap in the casing's colour. */}
                <path
                    d="M4.2 9.2c4.8 2 10.8 2 15.6 0M4.2 14.8c4.8-2 10.8-2 15.6 0"
                    fill="none"
                    stroke="#070a14"
                    strokeWidth="1.9"
                />
                <line
                    x1="2.5"
                    y1="21.5"
                    x2="21.5"
                    y2="2.5"
                    stroke="#070a14"
                    strokeWidth="6"
                    strokeLinecap="round"
                />
                <line
                    className="ss-slash"
                    x1="2.5"
                    y1="21.5"
                    x2="21.5"
                    y2="2.5"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                />
            </svg>
        );
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle
                cx="12"
                cy="12"
                r="8.6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
            />
            <path
                d="M5.6 8.6c4.2 1.5 8.6 1.5 12.8 0M5.6 15.4c4.2-1.5 8.6-1.5 12.8 0"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
            />
            <line
                className="ss-slash"
                x1="3"
                y1="21"
                x2="21"
                y2="3"
                stroke="currentColor"
                strokeWidth="3.2"
                strokeLinecap="round"
            />
        </svg>
    );
}

/** The chevron over the teammate who must play, in the team's colour. */
export function Chevron() {
    return (
        <svg className="ss-chevron" viewBox="0 0 26 17" aria-hidden="true">
            <path d="M2.5 2h21L13 14.6z" strokeWidth="2.4" />
        </svg>
    );
}

/** The edge arrow, pointing left; the right edge mirrors it. */
export function EdgeArrow() {
    return (
        <svg
            className="ss-edge-arrow"
            viewBox="2.5 0 21.5 34"
            aria-hidden="true"
        >
            <path d="M22.5 3L4 17l18.5 14z" strokeWidth="2.6" />
        </svg>
    );
}
