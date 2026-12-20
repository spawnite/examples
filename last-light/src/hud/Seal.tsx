import { formatHudLength, Gap, Justify, Row } from "@spawnite/engine";
import { useId } from "react";

//  The lantern's seal: its glass with the cap ring and the level inside,
//  the one decorative mark of the look and the only place the lantern
//  shows as an icon, on every lantern screen, as wiki/ui/style.md says.

/** How a seal shows its level. */
export enum SealState {
    /** The level the lantern stands at, brighter with each level. */
    Lit = "lit",
    /** Dim, as a lost night's result shows it, with smoke over it. */
    Dim = "dim",
    /** Dashed, for the level a night would reach. */
    Next = "next",
    /** Dashed in amber, for the home's own next level beside later ones. */
    Rising = "rising",
}

/** The highest level the glow grows to; past it the glow stays. */
const brightestLevel = 12;

/** Whether a seal in `state` is dashed, its level not reached. */
const isDashed = (state: SealState) =>
    state === SealState.Next || state === SealState.Rising;

/** The glow's strength inside the glass at `level` in `state`, 0 to 1. */
export function readSealGlow(level: number, state: SealState) {
    if (isDashed(state)) return 0;
    if (state === SealState.Dim) return 0.08;
    return (
        0.22 +
        (Math.min(Math.max(level, 0), brightestLevel) / brightestLevel) * 0.5
    );
}

/** Each state's line colour. */
const strokes: Readonly<Record<SealState, string>> = {
    [SealState.Lit]: "var(--hud-accent)",
    [SealState.Dim]: "rgb(236 230 218 / 45%)",
    [SealState.Next]: "var(--hud-ink-faint)",
    [SealState.Rising]: "var(--hud-accent)",
};

/** Each state's number colour. */
const inks: Readonly<Record<SealState, string>> = {
    [SealState.Lit]: "var(--hud-ink)",
    [SealState.Dim]: "var(--hud-ink-muted)",
    [SealState.Next]: "var(--hud-ink-faint)",
    [SealState.Rising]: "var(--hud-ink)",
};

/** What `Seal` takes. */
export interface SealProps {
    level: number;
    state?: SealState;
    /** Its height in HUD units; it stands 0.83 as wide. */
    size: number;
    /** Smoke rising from it, as a lost night's seal shows. */
    isSmoking?: boolean;
}

/** The seal at `size` HUD units, with `level` inside it. */
export function Seal({
    level,
    state = SealState.Lit,
    size,
    isSmoking = false,
}: SealProps) {
    const gradientId = useId();
    const glow = readSealGlow(level, state);
    const stroke = strokes[state];
    return (
        <Row
            gap={Gap.None}
            justify={Justify.Center}
            role="img"
            aria-label={
                isDashed(state) ? `Next, level ${level}` : `Level ${level}`
            }
            className="ll-seal"
            style={{
                width: formatHudLength(size * 0.83),
                height: formatHudLength(size),
            }}
        >
            <svg
                aria-hidden
                viewBox="0 0 40 48"
                style={{
                    position: "absolute",
                    inset: 0,
                    width: "100%",
                    height: "100%",
                    overflow: "visible",
                }}
            >
                <defs>
                    <radialGradient id={gradientId} cx="50%" cy="62%" r="60%">
                        <stop
                            offset="0"
                            stopColor="#f4a43a"
                            stopOpacity={glow * 1.6}
                        />
                        <stop
                            offset="1"
                            stopColor="#f4a43a"
                            stopOpacity={glow * 0.25}
                        />
                    </radialGradient>
                    {isSmoking && (
                        <radialGradient id={`${gradientId}-smoke`}>
                            <stop
                                offset="0"
                                stopColor="rgb(120 126 132)"
                                stopOpacity={0.3}
                            />
                            <stop
                                offset="1"
                                stopColor="rgb(120 126 132)"
                                stopOpacity={0}
                            />
                        </radialGradient>
                    )}
                </defs>
                {isSmoking && (
                    //  Smoke rising off the cap, leaning a little.
                    <ellipse
                        cx="22"
                        cy="-14"
                        rx="13"
                        ry="24"
                        transform="rotate(8 22 -14)"
                        fill={`url(#${gradientId}-smoke)`}
                        style={{ filter: "blur(3px)" }}
                    />
                )}
                <circle
                    cx="20"
                    cy="3.2"
                    r="2.4"
                    fill="none"
                    stroke={stroke}
                    strokeWidth="1.6"
                />
                <path
                    d="M20 6 L33 15 V44 H7 V15 Z"
                    fill={`url(#${gradientId})`}
                    stroke={stroke}
                    strokeWidth="2"
                    strokeLinejoin="miter"
                    strokeDasharray={isDashed(state) ? "3 3" : undefined}
                />
                <path d="M7 44 H33" stroke={stroke} strokeWidth="3.2" />
                <text
                    x="20"
                    y="37"
                    textAnchor="middle"
                    fill={inks[state]}
                    className="ll-seal-number"
                >
                    {level}
                </text>
            </svg>
        </Row>
    );
}
