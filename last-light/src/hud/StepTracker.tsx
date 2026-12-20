import {
    Align,
    formatHudLength,
    Gap,
    Icon,
    isMotionReduced,
    Row,
    Stack,
    Text,
    useCoarsePointer,
    useSettings,
    type IconName,
} from "@spawnite/engine";
import { Fragment, type ReactNode } from "react";
import { ItemPicture } from "../items/ItemPicture";
import { KeyChip, type KeyInput } from "./Card";
import { objectiveClass, PlaceIcon } from "./placeLooks";
import { StepPlace } from "./stepPlace";
import { SectionState, type TrackerGroup } from "./trackerGroup";

//  The tracker's plate at the top left: the leading card's sections shown
//  together, each ticked once done, the one to do now strongest with one
//  line of help and its key, as V Rising's journal and 7 Days to Die's
//  starter quests show a short task with its counts. A site's card stands
//  in its place while the player stands at the site. Its look is the
//  `ll-tracker` classes in src/styles.css.

/** The plate's width in HUD units. */
export const trackerWidth = 300;

/** A step's icon: one of the engine's, or the bell. */
export type StepIcon = IconName | "bell";

/** One line of words with the key it names drawn inside it, and a mouse
 *  button after it where the line names one, such as the right button
 *  that opens the build wheel. */
export interface StepLine {
    /** The words before the key, or the whole line where no key shows. */
    before: string;
    after?: string;
    /** A mouse button drawn after `after`, in a key's chip. */
    mouse?: "LMB" | "RMB";
    /** The words after the mouse button. */
    then?: string;
    /** The line a touch screen reads in its place, where this one names a
     *  mouse button or a key the screen has its own button for. */
    touch?: TouchLine;
}

/** A touch screen's line: words round one of its buttons. */
export interface TouchLine {
    before: string;
    input: KeyInput;
    after: string;
}

/** A step's count and what it counts to. */
export interface StepCount {
    count: number;
    target: number;
}

/** A site's card, which the tracker draws in place of its sections while
 *  the player stands at the site. */
export interface TrackerCard {
    /** The small line at the top: the site's name and where it lies. */
    kicker: string;
    /** What changes as another card shows, which eases it in. */
    stepKey: string;
    /** What to do, the verb first. */
    verb: string;
    icon?: StepIcon;
    place?: StepPlace;
    count?: StepCount;
    line?: StepLine;
    input?: KeyInput;
    /** What follows the line, such as a touch screen's button. */
    action?: ReactNode;
    /** A quieter line under it, such as a camp's state on its approach. */
    quiet?: string;
}

/** A bell's outline, which the engine's set lacks. */
function BellGlyph() {
    return (
        <svg viewBox="0 0 24 24" className="ll-tracker-bell" aria-hidden>
            <path d="M10.3 20.5a2 2 0 0 0 3.4 0M6 8.5a6 6 0 0 1 12 0c0 6.5 2.5 8 2.5 8h-17S6 15 6 8.5" />
        </svg>
    );
}

/** The step's icon: the glyph its world marker carries where it names a
 *  place other than the home, else its own. */
function StepGlyph({ icon, place }: Pick<TrackerCard, "icon" | "place">) {
    if (place && place !== StepPlace.Home)
        return (
            <svg viewBox="0 0 24 24" aria-hidden className={objectiveClass}>
                <PlaceIcon place={place} />
            </svg>
        );
    if (icon === "bell") return <BellGlyph />;
    if (!icon) return null;
    return (
        <Icon name={icon} className="size-full text-current [filter:none]" />
    );
}

/** Only a site's card dims the target beside the count. */
function Count({ count }: { count: StepCount }) {
    return (
        <Text className="ll-number ll-tracker-count">
            {count.count}
            <Text className="ll-tracker-target">/{count.target}</Text>
        </Text>
    );
}

/** A step's line of help, with its key drawn inside the words. */
function HelpLine({
    line,
    input,
    action,
    className = "ll-tracker-line",
}: {
    line?: StepLine;
    input?: KeyInput;
    action?: ReactNode;
    className?: string;
}) {
    const isTouch = useCoarsePointer();
    if (!line && !action) return null;
    const touch = isTouch ? line?.touch : undefined;
    return (
        <Text className={className}>
            {touch ? (
                <Fragment>
                    {touch.before}
                    <KeyChip input={touch.input} />
                    {touch.after}
                </Fragment>
            ) : (
                line && (
                    <Fragment>
                        {line.before}
                        {input && <KeyChip input={input} />}
                        {line.after}
                        {line.mouse && (
                            <Text className="ll-key">{line.mouse}</Text>
                        )}
                        {line.then}
                    </Fragment>
                )
            )}
            {action}
        </Text>
    );
}

/** The tracker's plate with a site's `card` on it. */
export function StepTracker({ card }: { card: TrackerCard }) {
    const { count } = card;
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            role="region"
            aria-label={card.kicker}
            className="ll-tracker"
            style={{ width: formatHudLength(trackerWidth) }}
        >
            <Text className="ll-tracker-kicker">{card.kicker}</Text>
            <Row
                key={card.stepKey}
                gap={Gap.None}
                align={Align.Start}
                aria-current="step"
                className="ll-tracker-step"
            >
                <Row gap={Gap.None} className="ll-tracker-icon">
                    <StepGlyph {...card} />
                </Row>
                <Stack gap={Gap.None} className="ll-tracker-words">
                    <Row gap={Gap.None} className="ll-tracker-verb">
                        <Text>{card.verb}</Text>
                        {count && <Count count={count} />}
                    </Row>
                    <HelpLine
                        line={card.line}
                        input={card.input}
                        action={card.action}
                    />
                    {card.quiet && (
                        <Text className="ll-tracker-quiet">{card.quiet}</Text>
                    )}
                </Stack>
            </Row>
        </Stack>
    );
}

/** A section's or a check line's mark: a ring, ticked once done. */
function Tick({ isDone }: { isDone: boolean }) {
    return (
        <svg viewBox="0 0 16 16" aria-hidden className="ll-tracker-tick">
            <circle cx="8" cy="8" r="6.5" />
            {isDone && <path d="M4.8 8.3 7 10.4l4.2-4.6" />}
        </svg>
    );
}

/** The tracker's plate with the leading card's `group` on it: every
 *  section shown, the one to do now strongest. */
export function SectionTracker({ group }: { group: TrackerGroup }) {
    const isStill = useSettings(isMotionReduced);
    const hasSectionItem = group.sections.some(
        (section) => section.item !== undefined,
    );
    return (
        <Stack
            gap={Gap.None}
            align={Align.Stretch}
            role="region"
            aria-label={group.title}
            className={
                isStill
                    ? "ll-tracker ll-tracker-group ll-still"
                    : "ll-tracker ll-tracker-group"
            }
            style={{ width: formatHudLength(trackerWidth) }}
        >
            {group.goal && (
                <Stack
                    gap={Gap.None}
                    align={Align.Stretch}
                    className="ll-tracker-goal"
                >
                    <Text className="ll-tracker-goal-title">
                        {group.goal.title}
                    </Text>
                    {group.goal.line && (
                        <Text className="ll-tracker-goal-line">
                            {group.goal.line}
                        </Text>
                    )}
                </Stack>
            )}
            {group.sections.map((section) => {
                const isDone = section.state === SectionState.Done;
                const isNow = section.state === SectionState.Now;
                //  The help is about the first line not done.
                const leadKey = isNow
                    ? section.checks.find((check) => !check.isComplete)?.key
                    : undefined;
                return (
                    <Stack
                        key={section.key}
                        gap={Gap.None}
                        align={Align.Stretch}
                        data-section={section.state}
                        aria-current={isNow ? "step" : undefined}
                        className="ll-tracker-section"
                    >
                        <Row
                            gap={Gap.None}
                            align={Align.Center}
                            className="ll-tracker-head"
                        >
                            <Tick isDone={isDone} />
                            {isDone && <Text className="sr-only">Done:</Text>}
                            {section.item ? (
                                <ItemPicture
                                    item={section.item}
                                    flat={section.itemFlatIcon ?? "circle"}
                                    glyphClassName="ll-tracker-item-glyph"
                                    pictureClassName="ll-tracker-item-picture"
                                />
                            ) : (
                                hasSectionItem && (
                                    <Text
                                        aria-hidden
                                        className="ll-tracker-item-picture"
                                    >
                                        {null}
                                    </Text>
                                )
                            )}
                            <Text className="ll-tracker-title">
                                {section.title}
                            </Text>
                            {section.count && <Count count={section.count} />}
                        </Row>
                        {isNow && (
                            <HelpLine
                                key={`${section.key}-${section.stepKey ?? ""}`}
                                line={section.line}
                                input={section.input}
                            />
                        )}
                        {isNow && section.tip && (
                            <HelpLine
                                line={section.tip.line}
                                input={section.tip.input}
                                className="ll-tracker-line ll-tracker-tip"
                            />
                        )}
                        {section.checks.length > 0 && (
                            <Stack
                                gap={Gap.None}
                                align={Align.Stretch}
                                role="list"
                                className="ll-tracker-checks"
                            >
                                {section.checks.map((check) => (
                                    <Row
                                        key={check.key}
                                        gap={Gap.None}
                                        align={Align.Center}
                                        role="listitem"
                                        data-done={
                                            check.isComplete ? "" : undefined
                                        }
                                        aria-current={
                                            check.key === leadKey
                                                ? "step"
                                                : undefined
                                        }
                                        className="ll-tracker-item"
                                    >
                                        <Tick isDone={check.isComplete} />
                                        {check.isComplete && (
                                            <Text className="sr-only">
                                                Done:
                                            </Text>
                                        )}
                                        {check.item && (
                                            <ItemPicture
                                                item={check.item}
                                                flat={check.icon ?? "circle"}
                                                glyphClassName="ll-tracker-check-glyph"
                                                pictureClassName="ll-tracker-check-picture"
                                            />
                                        )}
                                        <Text className="ll-tracker-check">
                                            {check.label}
                                        </Text>
                                        {check.count && (
                                            <Count count={check.count} />
                                        )}
                                    </Row>
                                ))}
                            </Stack>
                        )}
                    </Stack>
                );
            })}
        </Stack>
    );
}
