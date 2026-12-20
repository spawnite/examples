import {
    Align,
    Button,
    ButtonVariant,
    formatHudLength,
    formatMarkDistance,
    Gap,
    Row,
    Stack,
    Text,
} from "@spawnite/engine";
import { useId, type CSSProperties, type ReactNode } from "react";
import { LitCard } from "../hud/Card";
import { Seal } from "../hud/Seal";
import { hudType } from "../hud/type";
import { SiteKind } from "../landmarks/sites";
import { mapFilters, mapFilterWords, type MapFilter } from "./mapFilters";
import { deepSwatches } from "./mapGround";
import {
    HomeGlyph,
    LightPool,
    lineLook,
    MemberGlyph,
    PvpHatch,
    pvpLook,
    SiegeGlyph,
    WaypointGlyph,
} from "./mapGlyphs";
import { readMemberLook } from "./mapMarks";
import { SiteBadge, SiteLook, siteLookWords } from "./SiteBadge";
import type { BellLine } from "./valleyCard";

//  The map's card at its top left, as wiki/ui/frames/map.webp draws it: the
//  valley and the bell, the reader's home, what the map shows as toggles,
//  a site's states and the few grounds that do not say themselves. Each
//  sample is the map's own mark, drawn by the same part.

/** The card's width in HUD units. */
export const legendWidth = 320;

/** The reader's home as the card reads it. */
export interface LegendHome {
    level: number;
    /** Metres from the reader, null before they stand. */
    metres: number | null;
}

/** A mark's sample in a 24 px box. */
function Swatch({ children }: { children: ReactNode }) {
    return (
        <svg viewBox="0 0 24 24" aria-hidden className="ll-map-swatch">
            {children}
        </svg>
    );
}

const firstMember = readMemberLook(["you"], "you");

/** Each filter's sample, the map's own mark. */
const filterSwatches: Readonly<Record<MapFilter, ReactNode>> = {
    homes: (
        <Swatch>
            <HomeGlyph
                lantern={{ isLit: true, isLow: false }}
                color="var(--hud-ink)"
            />
        </Swatch>
    ),
    siege: (
        <Swatch>
            <SiegeGlyph />
        </Swatch>
    ),
    group: (
        <Swatch>
            {firstMember && (
                <g transform="translate(3 3)">
                    <MemberGlyph look={firstMember} />
                </g>
            )}
        </Swatch>
    ),
    forts: (
        <Swatch>
            <SiteBadge kind={SiteKind.WatchFort} look={SiteLook.Ready} />
        </Swatch>
    ),
    workings: (
        <Swatch>
            <SiteBadge kind={SiteKind.SulfurWorking} look={SiteLook.Ready} />
        </Swatch>
    ),
    posts: (
        <Swatch>
            <SiteBadge kind={SiteKind.RoadPost} look={SiteLook.Ready} />
        </Swatch>
    ),
    personal: (
        <Swatch>
            <g transform="translate(-1 -1)">
                <WaypointGlyph />
            </g>
        </Swatch>
    ),
    light: (
        <Swatch>
            <LightPool x={12} z={12} radius={11} opacity={1} />
        </Swatch>
    ),
};

/** The states the legend names, as a fort's badge shows each. */
const stateSamples = [SiteLook.Ready, SiteLook.Fight, SiteLook.Away];

/** A section's small heading, with something at its right. */
function Heading({ children, side }: { children: string; side?: ReactNode }) {
    return (
        <Row
            gap={Gap.None}
            className="items-center justify-between"
            style={{ marginBottom: formatHudLength(4) }}
        >
            <Text className="ll-label">{children}</Text>
            {side}
        </Row>
    );
}

/** A hairline between two sections. */
const rule: CSSProperties = {
    margin: `${formatHudLength(14)} 0 ${formatHudLength(12)}`,
};
function Rule() {
    return (
        <Text className="ll-rule" style={rule}>
            {null}
        </Text>
    );
}

/** One of the filters: a whole row to press, its mark, its words and its
 *  box. */
function FilterRow({
    filter,
    isVisible,
    onToggle,
}: {
    filter: MapFilter;
    isVisible: boolean;
    onToggle: () => void;
}) {
    return (
        <Button
            variant={ButtonVariant.Plain}
            pressed={isVisible}
            onPress={onToggle}
            className="ll-map-row"
            classNames={{ icon: "ll-map-row-face" }}
        >
            {filterSwatches[filter]}
            {mapFilterWords[filter]}
            <svg className="ll-map-box" viewBox="0 0 18 18" aria-hidden>
                <path d="M 4.5 9.5 L 7.8 12.8 L 13.5 5.8" />
            </svg>
        </Button>
    );
}

/** One ground the map draws, which no filter hides. */
function KeyRow({ swatch, children }: { swatch: ReactNode; children: string }) {
    return (
        <Row
            gap={Gap.None}
            align={Align.Center}
            style={{
                columnGap: formatHudLength(12),
                minHeight: formatHudLength(28),
            }}
        >
            {swatch}
            <Text style={hudType(18, "var(--hud-ink-muted)")}>{children}</Text>
        </Row>
    );
}

/** The valley card. */
export function MapLegend({
    time,
    bell,
    home,
    visibility,
    setVisible,
    reset,
}: {
    /** The hour and the phase, null before the clock stands. */
    time: string | null;
    bell: BellLine | null;
    home: LegendHome | null;
    visibility: Readonly<Record<MapFilter, boolean>>;
    setVisible: (filter: MapFilter, isVisible: boolean) => void;
    reset: () => void;
}) {
    const pvpHatchId = useId();
    return (
        <LitCard width={legendWidth} padding={[18, 20, 16]} label="The valley">
            <Row gap={Gap.None} className="items-baseline justify-between">
                <Text
                    className="ll-display"
                    style={{ fontSize: formatHudLength(34) }}
                >
                    The valley
                </Text>
                {time && <Text className="ll-label tabular-nums">{time}</Text>}
            </Row>
            {home && (
                <Row
                    gap={Gap.None}
                    align={Align.Center}
                    style={{
                        marginTop: formatHudLength(12),
                        columnGap: formatHudLength(14),
                    }}
                >
                    <Seal level={home.level} size={44} />
                    <Stack
                        gap={Gap.None}
                        align={Align.Start}
                        style={{ rowGap: formatHudLength(4) }}
                    >
                        <Text className="ll-label">Your home</Text>
                        <Text className="ll-body">
                            {home.metres === null
                                ? `Level ${home.level}`
                                : `Level ${home.level}, ${formatMarkDistance(home.metres)} away`}
                        </Text>
                    </Stack>
                </Row>
            )}
            {home && bell && (
                <Row
                    gap={Gap.None}
                    align={Align.Center}
                    style={{
                        marginTop: formatHudLength(12),
                        columnGap: formatHudLength(10),
                    }}
                >
                    <Text className="ll-label">Your night</Text>
                    <Text
                        className="ll-label tabular-nums"
                        style={{
                            color: bell.isReady
                                ? "var(--hud-accent)"
                                : "var(--hud-ink)",
                        }}
                    >
                        {bell.words}
                    </Text>
                </Row>
            )}
            <Rule />
            <Heading
                side={
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={reset}
                        className="ll-map-key"
                    >
                        Reset
                    </Button>
                }
            >
                Show
            </Heading>
            {mapFilters.map((filter) => (
                <FilterRow
                    key={filter}
                    filter={filter}
                    isVisible={visibility[filter]}
                    onToggle={() => setVisible(filter, !visibility[filter])}
                />
            ))}
            <Rule />
            <Row
                gap={Gap.None}
                className="justify-between"
                aria-label="A site's state"
                role="group"
            >
                {stateSamples.map((look) => (
                    <Row
                        key={look}
                        gap={Gap.None}
                        align={Align.Center}
                        style={{ columnGap: formatHudLength(8) }}
                    >
                        <Swatch>
                            <SiteBadge kind={SiteKind.WatchFort} look={look} />
                        </Swatch>
                        <Text style={hudType(16, "var(--hud-ink-muted)")}>
                            {siteLookWords[look]}
                        </Text>
                    </Row>
                ))}
            </Row>
            <Rule />
            <KeyRow
                swatch={
                    <Swatch>
                        <line x1={0} y1={12} x2={24} y2={12} {...lineLook} />
                    </Swatch>
                }
            >
                The line, the forest's edge
            </KeyRow>
            <KeyRow
                swatch={
                    <Swatch>
                        {deepSwatches.map((color, index) => (
                            <rect
                                key={color}
                                x={index * 6}
                                y={5}
                                width={6}
                                height={14}
                                fill={color}
                            />
                        ))}
                        <rect
                            x={0.5}
                            y={5}
                            width={23}
                            height={14}
                            fill="none"
                            stroke="rgb(236 230 218 / 35%)"
                        />
                    </Swatch>
                }
            >
                The Deep, 1 to 4
            </KeyRow>
            <KeyRow
                swatch={
                    <Swatch>
                        <defs>
                            <PvpHatch id={pvpHatchId} pitch={5} />
                        </defs>
                        <rect
                            x={1}
                            y={5}
                            width={22}
                            height={14}
                            {...pvpLook.wash}
                        />
                        <rect
                            x={1}
                            y={5}
                            width={22}
                            height={14}
                            fill={`url(#${pvpHatchId})`}
                        />
                        <rect
                            x={1}
                            y={5}
                            width={22}
                            height={14}
                            {...pvpLook.edge}
                        />
                    </Swatch>
                }
            >
                PvP zone: players fight
            </KeyRow>
        </LitCard>
    );
}
