import {
    Align,
    formatHudLength,
    Gap,
    Heading,
    Icon,
    isMotionReduced,
    Justify,
    Row,
    Stack,
    Text,
    useSettings,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { useEffect, useRef, type ReactNode } from "react";
import { formatClock } from "./clock";
import { CardTone, LedgerRow, LitCard, MainAction } from "./Card";
import type { PayTier } from "../landmarks/pay";
import { tierCues } from "../landmarks/payCues";
import { toneColors } from "./Notice";
import { ResultTone, type ResultCard } from "./resultCard";
import { Seal, SealState } from "./Seal";
import { OwnNumbers, StandingColumns } from "./StandingViews";

//  The night's result card drawn, as wiki/ui/frames/result-card-*.webp
//  show it: the title, a loss's cause and fix, the seal, the net-first
//  ledger, the bell's rest, the Pine's own board, and one action. The
//  engine's modal it stands
//  in, src/hud/DayTrack.tsx's `ResultCard`, dims and blurs the screen
//  behind it.

/** A rolled award's ink by its tier, as a chest's notice colours it. */
export function readTierInk(tier: PayTier) {
    return toneColors[tierCues[tier].tone];
}

/** The card's width in HUD units, the frames', and a Pine's card's with
 *  its three ranked columns. */
const cardWidth = 620;
const columnsWidth = 900;

/** The sparks over a held night's seal, in the flare's own units. */
const sparks = [
    { x: 33, y: 25, opacity: 1 },
    { x: 41, y: 29, opacity: 0.7 },
    { x: 47, y: 22, opacity: 0.5 },
    { x: 50, y: 36, opacity: 0.8 },
];

/** The warm flare and its sparks behind a raised seal. */
function Flare() {
    return (
        <svg
            aria-hidden
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                width: formatHudLength(310),
                height: formatHudLength(220),
                transform: "translate(-30%, -50%)",
                overflow: "visible",
                pointerEvents: "none",
            }}
        >
            <defs>
                <radialGradient id="ll-result-flare">
                    <stop
                        offset="0"
                        stopColor="rgb(255 197 110)"
                        stopOpacity={0.45}
                    />
                    <stop
                        offset="0.55"
                        stopColor="rgb(244 164 58)"
                        stopOpacity={0.12}
                    />
                    <stop
                        offset="1"
                        stopColor="rgb(244 164 58)"
                        stopOpacity={0}
                    />
                </radialGradient>
            </defs>
            <ellipse
                cx="50"
                cy="50"
                rx="50"
                ry="50"
                fill="url(#ll-result-flare)"
            />
            {sparks.map((spark) => (
                <circle
                    key={`${spark.x}-${spark.y}`}
                    cx={spark.x}
                    cy={spark.y}
                    r="0.6"
                    fill="#ffd58a"
                    opacity={spark.opacity}
                    style={{ filter: "drop-shadow(0 0 2px rgb(255 179 71))" }}
                />
            ))}
        </svg>
    );
}

/** The seal at the card's head, with its headline. */
export function ResultHero({ card }: { card: ResultCard }) {
    const { seal } = card;
    if (seal.isRaised)
        return (
            <>
                <Row
                    gap={Gap.None}
                    justify={Justify.Center}
                    className="ll-result-hero"
                    style={{
                        columnGap: formatHudLength(20),
                        marginTop: formatHudLength(14),
                    }}
                >
                    <Flare />
                    {seal.from !== undefined && (
                        <Seal
                            level={seal.from}
                            size={52}
                            state={SealState.Dim}
                        />
                    )}
                    <Text style={{ color: "var(--hud-ink-muted)" }}>
                        <Icon
                            name="arrow-big-right"
                            className="size-[calc(var(--hud-unit)*22)]"
                        />
                    </Text>
                    <Seal level={seal.level} size={96} />
                </Row>
                <Row
                    justify={Justify.Center}
                    className="ll-display"
                    style={{
                        fontSize: "var(--ll-play-headline)",
                        marginTop: formatHudLength(10),
                    }}
                >
                    {card.headline}
                </Row>
            </>
        );
    const isLost = card.tone === ResultTone.Lost;
    if (!card.headline) return null;
    return (
        <Row
            gap={Gap.None}
            justify={Justify.Center}
            style={{
                columnGap: formatHudLength(20),
                marginTop: formatHudLength(12),
            }}
        >
            <Seal
                level={seal.level}
                size={64}
                state={isLost ? SealState.Dim : SealState.Lit}
                isSmoking={isLost}
            />
            <Text
                className="ll-display"
                style={{
                    fontSize: "var(--ll-play-headline)",
                    color: isLost ? "var(--hud-ink-muted)" : "var(--hud-ink)",
                }}
            >
                {card.headline}
            </Text>
        </Row>
    );
}

/** A line of the body face, centred, at `size` units. */
export function BodyLine({
    children,
    size = 19,
    color = "var(--hud-ink)",
    marginTop = 6,
}: {
    children: ReactNode;
    size?: number;
    color?: string;
    marginTop?: number;
}) {
    return (
        <Row
            gap={Gap.None}
            justify={Justify.Center}
            className="ll-body"
            style={{
                columnGap: formatHudLength(10),
                fontSize: formatHudLength(size),
                color,
                marginTop: formatHudLength(marginTop),
            }}
        >
            {children}
        </Row>
    );
}

/** A thin rule across the card, `space` units above and below. A `Text`,
 *  since the kit's `Stack` hides itself while empty. */
const Rule = ({ space = 22 }: { space?: number }) => (
    <Text
        className="ll-rule"
        style={{ display: "block", margin: `${formatHudLength(space)} 0` }}
    >
        {null}
    </Text>
);

/** The card, which comes in with a 150 ms fade and an 8-unit rise, as the
 *  style page's motion says. */
export function ResultCardView({
    card,
    onContinue,
}: {
    card: ResultCard;
    onContinue: () => void;
}) {
    const cardRef = useRef<HTMLDivElement>(null);
    //  The dialog opens on the element marked autofocus, so Space and
    //  Enter press the card's own action. Set before the dialog opens, as a
    //  child's effect runs first.
    const primaryRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (primaryRef.current) primaryRef.current.autofocus = true;
    }, []);
    useEffect(() => {
        //  A player who asked for less motion, in the game's settings or
        //  the device's, gets the fade alone.
        const rise = isMotionReduced(useSettings.getState())
            ? "none"
            : `translateY(${formatHudLength(8)})`;
        //  jsdom has no animations.
        cardRef.current?.animate?.(
            [
                { opacity: 0, transform: rise },
                { opacity: 1, transform: "none" },
            ],
            { duration: 150, easing: "ease-out" },
        );
    }, []);
    const isLost = card.tone === ResultTone.Lost;
    const titleTone =
        card.tone === ResultTone.Held ? " ll-held" : isLost ? " ll-lost" : "";
    return (
        <LitCard
            ref={cardRef}
            width={card.standings?.columns ? columnsWidth : cardWidth}
            tone={isLost ? CardTone.Cold : CardTone.Warm}
            padding={[34, 44, 30]}
            style={{ textAlign: "center" }}
        >
            <Heading
                level={2}
                className={`ll-display ll-result-title${titleTone}`}
            >
                {card.title}
            </Heading>
            {card.cause && (
                <BodyLine marginTop={10}>
                    <Text style={{ color: "var(--hud-harm-ink)" }}>
                        <Icon
                            name={card.cause.mark}
                            className="size-[calc(var(--hud-unit)*22)]"
                        />
                    </Text>
                    {card.cause.text}
                </BodyLine>
            )}
            {card.fix && (
                <BodyLine size={16} color="var(--hud-ink-muted)">
                    <Text className="ll-fine">{card.fix}</Text>
                </BodyLine>
            )}
            <ResultHero card={card} />
            {card.detail && <BodyLine marginTop={12}>{card.detail}</BodyLine>}
            {card.award && (
                <BodyLine
                    marginTop={card.detail ? 6 : 12}
                    color={
                        card.award.tier
                            ? readTierInk(card.award.tier)
                            : "var(--hud-ink)"
                    }
                >
                    {card.award.text}
                </BodyLine>
            )}
            {card.shareLine && (
                <BodyLine size={16} color="var(--hud-ink-muted)">
                    {card.shareLine}
                </BodyLine>
            )}
            {card.stashedLine && (
                <BodyLine size={16} color="var(--hud-ink-muted)">
                    {card.stashedLine}
                </BodyLine>
            )}
            {card.standings && (
                <>
                    <Rule />
                    {card.standings.columns ? (
                        <StandingColumns columns={card.standings.columns} />
                    ) : (
                        <OwnNumbers
                            numbers={card.standings.numbers}
                            label="Your fight"
                            className="ll-card-numbers"
                        />
                    )}
                </>
            )}
            {card.markLines && (
                <Stack
                    gap={Gap.None}
                    align={Align.Center}
                    className="ll-card-mark"
                >
                    {card.markLines.map((line) => (
                        <Text key={line} className="ll-body ll-fine">
                            {line}
                        </Text>
                    ))}
                </Stack>
            )}
            {card.ledger.length > 0 && (
                <>
                    <Rule />
                    <Stack
                        gap={Gap.None}
                        align={Align.Stretch}
                        role="table"
                        aria-label="What the night paid"
                        style={{ rowGap: formatHudLength(8) }}
                    >
                        {card.ledger.map((row) => (
                            <LedgerRow key={row.label} row={row} />
                        ))}
                    </Stack>
                </>
            )}
            {card.ledgerNote && (
                <Row
                    justify={
                        card.ledger.length > 0 ? Justify.End : Justify.Center
                    }
                    className="ll-body"
                    style={{
                        fontSize: formatHudLength(14),
                        color: "var(--hud-ink-muted)",
                        marginTop: formatHudLength(
                            card.ledger.length > 0 ? 4 : 12,
                        ),
                    }}
                >
                    <Text className="ll-fine">{card.ledgerNote}</Text>
                </Row>
            )}
            <Rule />
            {card.rest && (
                <>
                    <BodyLine marginTop={0}>
                        <Icon
                            name="timer"
                            className="size-[calc(var(--hud-unit)*22)]"
                        />
                        <Text
                            className="ll-display"
                            style={{ fontSize: formatHudLength(24) }}
                        >
                            Bell rests {formatClock(card.rest.seconds)}
                        </Text>
                        <Text
                            style={{
                                fontSize: formatHudLength(16),
                                color: "var(--hud-ink-muted)",
                            }}
                        >
                            while the lantern dims
                        </Text>
                    </BodyLine>
                    <BodyLine size={16} color="var(--hud-ink-muted)">
                        A lost night doesn&apos;t use today&apos;s bell.
                    </BodyLine>
                    <Text
                        style={{
                            display: "block",
                            height: formatHudLength(14),
                        }}
                    >
                        {null}
                    </Text>
                </>
            )}
            <MainAction
                ref={primaryRef}
                input={characters.inputs.jump}
                label={card.primary.label}
                tone={isLost ? CardTone.Cold : CardTone.Warm}
                onPress={onContinue}
            />
        </LitCard>
    );
}
