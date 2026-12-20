import {
    Align,
    Button,
    ButtonVariant,
    engineActions,
    formatHudLength,
    Gap,
    Row,
    Stack,
    Text,
} from "@spawnite/engine";
import { createContext, use, type ReactNode } from "react";
import { LitCard, MainAction } from "../hud/Card";
import { pingLooks } from "./mapMarks";
import { PingKind } from "./pings.plugin";

//  The chosen mark's card, at the map's top right, as Ghost Recon
//  Breakpoint's location cards answer what a place is (Steam's guide to
//  them, read 2026-11-08): what it is, its state, how far, why a player
//  would go, and the one thing to do, on one key.

/** One more thing a card offers, such as a signal for help. */
export interface MarkCardAction {
    label: string;
    onPress: () => void;
    /** Whether it shows greyed and presses nothing, its label saying why. */
    isDisabled?: boolean;
}

/** What the map offers at a point: its waypoint and the group's pings. */
export interface MarkPointActions {
    /** The card's main action, null where no waypoint stands. */
    waypoint: { isSet: boolean; onPress: () => void } | null;
    /** Pings the point to the group, null where none may. */
    ping: ((kind: PingKind) => void) | null;
}

/** The look of a quiet action button, which the tracker's signal button
 *  shares. */
export const markActionClass =
    "hud-label rounded border border-white/20 px-2 py-0.5 hover:bg-white/10 disabled:opacity-50 disabled:hover:bg-transparent";

/** The flare's orange every Signal for help mark takes (provisional): apart
 *  from the Pine event's red and the pings' gold, red and blue. */
export const signalColor = "#ff9b3d";

/** The tone a card's state reads in. */
export type MarkStateTone =
    "lit" | "low" | "dark" | "danger" | "signal" | "ink";

/** What a card shows. */
export interface MarkCardProps {
    title: string;
    /** Where it lies, small over the title, such as "Depth 1 · 412 m
     *  north-east". */
    place?: string | null;
    /** The mark as the map draws it. */
    icon?: ReactNode;
    state?: string;
    stateTone?: MarkStateTone;
    /** One or two lines of what stands there and why a player goes. */
    lines?: readonly string[];
    /** What the main action names, such as "the Fort". */
    noun: string;
    point: MarkPointActions;
    actions?: readonly MarkCardAction[];
}

/** Each tone's colour. */
const toneColors: Readonly<Record<MarkStateTone, string>> = {
    lit: "#ffc56b",
    low: "#e0a24a",
    dark: "var(--hud-ink-muted)",
    danger: "var(--hud-harm-ink)",
    signal: signalColor,
    ink: "var(--hud-ink)",
};

/** The card's width, and its icon's, in HUD units. */
export const markCardWidth = 400;
const iconSize = 48;

/** Whether a card stands as a hover's peek: what the place is and holds,
 *  with no actions, which wait for the click that chooses it. */
export const MarkPeekContext = createContext(false);

/** The pings a card offers, each its glyph and its word. */
const cardPings = [PingKind.Go, PingKind.Danger, PingKind.Defend];

/** A mark's card: where it lies, its name and state, a line or two, its
 *  main action on E, and the pings and whatever else it offers. */
export function MarkCard({
    title,
    place,
    icon,
    state,
    stateTone = "lit",
    lines = [],
    noun,
    point,
    actions = [],
}: MarkCardProps) {
    const isPeek = use(MarkPeekContext);
    const { waypoint, ping } = isPeek ? { waypoint: null, ping: null } : point;
    const shownActions = isPeek ? [] : actions;
    return (
        <LitCard
            width={markCardWidth}
            padding={[20, 20, 20]}
            label={title}
            role="region"
        >
            <Row
                gap={Gap.None}
                align={Align.Center}
                style={{ columnGap: formatHudLength(14) }}
            >
                {icon && (
                    <Stack
                        className="shrink-0"
                        style={{
                            width: formatHudLength(iconSize),
                            height: formatHudLength(iconSize),
                        }}
                    >
                        {icon}
                    </Stack>
                )}
                <Stack
                    gap={Gap.None}
                    align={Align.Start}
                    style={{ rowGap: formatHudLength(4) }}
                >
                    {place && (
                        <Text className="ll-label tabular-nums">{place}</Text>
                    )}
                    <Text
                        className="ll-display"
                        style={{ fontSize: formatHudLength(34) }}
                    >
                        {title}
                    </Text>
                </Stack>
            </Row>
            {state && (
                <Stack
                    gap={Gap.None}
                    align={Align.Start}
                    data-mark-state
                    style={{
                        marginTop: formatHudLength(14),
                        color: toneColors[stateTone],
                    }}
                >
                    <Text
                        className="ll-label"
                        style={{
                            fontSize: formatHudLength(17),
                            color: "inherit",
                        }}
                    >
                        {state}
                    </Text>
                </Stack>
            )}
            {lines.length > 0 && (
                <Stack
                    gap={Gap.None}
                    align={Align.Start}
                    style={{
                        marginTop: formatHudLength(state ? 6 : 14),
                        rowGap: formatHudLength(4),
                    }}
                >
                    {lines.map((line) => (
                        <Text key={line} className="ll-body">
                            {line}
                        </Text>
                    ))}
                </Stack>
            )}
            {waypoint && (
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    style={{ marginTop: formatHudLength(16) }}
                >
                    <MainAction
                        input={engineActions.interact}
                        label={
                            waypoint.isSet
                                ? "Clear the waypoint"
                                : `Set a waypoint on ${noun}`
                        }
                        onPress={waypoint.onPress}
                    />
                </Stack>
            )}
            {(ping || shownActions.length > 0) && (
                <Row
                    gap={Gap.None}
                    className="ll-map-tools"
                    style={{ marginTop: formatHudLength(12) }}
                >
                    {ping &&
                        cardPings.map((kind) => {
                            const look = pingLooks[kind];
                            return (
                                <Button
                                    key={kind}
                                    variant={ButtonVariant.Plain}
                                    className="ll-map-tool"
                                    classNames={{ icon: "ll-map-tool-face" }}
                                    onPress={() => ping(kind)}
                                    label={`Ping ${look.word}`}
                                >
                                    <svg
                                        viewBox="0 0 24 24"
                                        aria-hidden
                                        className="ll-map-tool-icon"
                                    >
                                        <path
                                            d={look.glyph}
                                            style={{ fill: look.color }}
                                        />
                                    </svg>
                                    {look.word}
                                </Button>
                            );
                        })}
                    {shownActions.map((action) => (
                        <Button
                            key={action.label}
                            variant={ButtonVariant.Plain}
                            className="ll-map-tool ll-map-tool-wide"
                            onPress={action.onPress}
                            disabled={action.isDisabled}
                        >
                            {action.label}
                        </Button>
                    ))}
                </Row>
            )}
        </LitCard>
    );
}
