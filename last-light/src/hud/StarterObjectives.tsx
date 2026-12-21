import { useEffect, type ReactNode } from "react";
import { madeAnywhere } from "../lantern/craftQueue";
import { useBuildGuide } from "../home/buildGuide";
import { useTableHint } from "../home/tableHint";
import {
    Align,
    formatHudLength,
    Hud,
    InputPrompt,
    Panel,
    Row,
    Slot,
    Text,
    useCoarsePointer,
    useWorldRead,
} from "@spawnite/engine";
import { useSiteCardHere } from "../map/campApproach";
import { KeyChip } from "./Card";
import { useMapScreen } from "../map/MapScreen";
import { lanterns } from "../lantern/lanterns.plugin";
import { readStarterObjectives } from "./starterChain";
import type { StarterNote } from "./objectiveParts";
import {
    SectionTracker,
    StepTracker,
    trackerWidth,
    type TrackerCard,
} from "./StepTracker";
import { readTrackerGroup } from "./trackerGroup";
import { playType, PlayType } from "./type";
import {
    describeSignalState,
    SignalButton,
    useShownSignals,
} from "../map/SignalLook";

//  The first session's objectives at the top left, where Rust stands its
//  tutorial missions and The Division 2 its mission block, clear of the
//  vitals at the bottom left: the leading card's sections together, the
//  one to do now with its key. The open map's own column stands there, so
//  it gives way while it shows.

/** The group the tracker draws of the world's starter cards and the
 *  leading card's note, each or null. */
function readStarter(world: Parameters<typeof readStarterObjectives>[0]) {
    const objectives = readStarterObjectives(world) ?? [];
    const group = readTrackerGroup(objectives);
    const leading = objectives.find((each) => each.key === group?.key);
    //  The step the card leads with, where it is made at a crafting table,
    //  which the table's prompt names.
    const step = objectives
        .flatMap((each) => each.steps.find((one) => !one.isComplete) ?? [])
        .at(0);
    const tableHint =
        step?.benchHint && step.benchItem && !madeAnywhere.has(step.benchItem)
            ? step.benchHint
            : null;
    return {
        group,
        note: leading?.note ?? null,
        tableHint,
        guidedPiece: step?.guidedPiece ?? null,
    };
}

export function StarterObjectives() {
    const {
        group,
        note: groupNote,
        tableHint,
        guidedPiece,
    } = useWorldRead(readStarter);
    useEffect(() => {
        useTableHint.setState({ hint: tableHint });
    }, [tableHint]);
    useEffect(() => {
        useBuildGuide.setState({ piece: guidedPiece });
        return () => useBuildGuide.setState({ piece: null });
    }, [guidedPiece]);
    const isMapOpen = useMapScreen((state) => state.isOpen);
    const { site: signalSite, siteDirection, approach } = useSiteCardHere();
    const shownSignals = useShownSignals();
    const signalLeft = shownSignals.find(
        (shown) => shown.site.id === signalSite?.id,
    )?.left;
    //  At a site a fight stands at, the tracker's card for the site repeats
    //  the map card's Signal for help (N4-08). A finger presses its button;
    //  a desktop's captured cursor reaches no HUD, so the card points to the
    //  map's own, with the map key's chip. While the starter chain has a
    //  card, its step keeps the tracker and the site's card stands under it
    //  as a quiet line, so a newcomer reads the signal as an offer beside
    //  the step, not as a new task. With no chain card, the site's leads.
    const isTouch = useCoarsePointer();
    //  A camp off the map with no guards up says why on its approach. At
    //  another site the line names its camp.
    const isApproachHere = approach?.id === signalSite?.id;
    let card: TrackerCard | null = null;
    if (signalSite) {
        const signal = signalLeft
            ? describeSignalState(signalLeft)
            : "Need help?";
        const verb = approach && isApproachHere ? approach.line : signal;
        //  The site's own state first, then the signal.
        const lead = verb === signal ? "" : `${signal} `;
        card = {
            kicker: siteDirection
                ? `${signalSite.name} to the ${siteDirection}`
                : signalSite.name,
            stepKey: `site-${signalSite.id}`,
            verb,
            icon: "flag",
            line: isTouch
                ? { before: lead }
                : {
                      before: signalLeft
                          ? `${lead}On your map `
                          : `${lead}Signal from the map `,
                  },
            ...(isTouch
                ? { action: <SignalButton site={signalSite} /> }
                : { input: lanterns.actions.map }),
            ...(approach &&
                !isApproachHere && {
                    quiet: `${approach.name} to the ${approach.direction}: ${approach.line}`,
                }),
        };
    } else if (approach) {
        card = {
            //  Every camp shares one name, so its card says where.
            kicker: `${approach.name} to the ${approach.direction}`,
            stepKey: `approach-${approach.id}`,
            verb: approach.line,
            icon: "flag",
        };
    }
    if ((!card && !group) || isMapOpen) return null;
    return (
        <Hud>
            <Panel
                slot={Slot.TopLeft}
                order={1}
                className="ll-competes items-start"
                style={{
                    margin: `${formatHudLength(16)} 0 0 ${formatHudLength(16)}`,
                }}
            >
                {group ? (
                    <SectionTracker group={group} />
                ) : (
                    card && <StepTracker card={card} />
                )}
                {group && groupNote && <StarterNoteLine note={groupNote} />}
                {group && card && <SiteNoteLine card={card} />}
            </Panel>
        </Hud>
    );
}

/** A site's card as a quiet line under the chain's step: its name and
 *  state, then the signal's line with its key or button, and another
 *  camp's approach after it. */
function SiteNoteLine({ card }: { card: TrackerCard }) {
    const fine = playType(PlayType.Fine, "var(--hud-ink-muted)");
    return (
        <QuietRow>
            <Text style={fine}>{`${card.kicker}: ${card.verb}`}</Text>
            {/* The line and its key wrap as one, so a key never stands
                alone on a row. */}
            <Row align={Align.Center} style={{ gap: formatHudLength(8) }}>
                {card.line?.before && (
                    <Text style={fine}>{card.line.before.trim()}</Text>
                )}
                {card.input && <InputPrompt input={card.input} />}
                {card.action}
            </Row>
            {card.quiet && <Text style={fine}>{card.quiet}</Text>}
        </QuietRow>
    );
}

/** A card's note under its step, quieter than a step, on a plate of its
 *  own under the tracker's so it reads as part of the card. */
function StarterNoteLine({ note }: { note: StarterNote }) {
    return (
        <QuietRow isOneLine>
            <Text
                style={{
                    ...playType(PlayType.Fine, "var(--hud-ink-muted)"),
                    whiteSpace: "nowrap",
                }}
            >
                {note.line.before}
                {note.input && <KeyChip input={note.input} />}
                {note.line.after}
            </Text>
        </QuietRow>
    );
}

/** A quiet line's plate under the tracker's, as wide as it, or wider for
 *  a line kept to one line. */
function QuietRow({
    children,
    isOneLine = false,
}: {
    children: ReactNode;
    isOneLine?: boolean;
}) {
    return (
        <Row
            align={Align.Center}
            className="font-(family-name:--hud-font) hud-shadow ll-wash"
            style={{
                ...(isOneLine
                    ? { minWidth: formatHudLength(trackerWidth) }
                    : { width: formatHudLength(trackerWidth) }),
                gap: formatHudLength(8),
                padding: `${formatHudLength(2)} ${formatHudLength(12)} ${formatHudLength(8)}`,
                flexWrap: "wrap",
            }}
        >
            {children}
        </Row>
    );
}
