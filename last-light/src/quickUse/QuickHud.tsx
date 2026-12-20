import {
    Align,
    formatHudLength,
    Gap,
    Hud,
    Panel,
    Row,
    Slot,
    Stack,
    Tap,
    Text,
    useCharacter,
    useCoarsePointer,
    useWorldRead,
} from "@spawnite/engine";
import { type Entity } from "@spawnite/engine/core";
import { isHealItem, HealItem } from "../deep/heals";
import { Notice } from "../hud/Notice";
import { hudType } from "../hud/type";
import {
    QuickItem,
    readQuickItemInHand,
    readQuickUseProgress,
    type QuickUseProgress,
} from "./quickHand";
import { countQuickItems, formatSecondsLeft } from "./quickPage";
import { quickUse } from "./quickUse.plugin";
import { QuickWheel } from "./QuickWheel";
import { useRefusedLine } from "./useRefusedLine";
import { useQuickWheel } from "./wheel";

//  Under the crosshair, while a quick item is in hand: how to use it, or a
//  circular ring while a use runs, beside the wheel and a refused press's
//  line. The quick card names the item.

/** What the ring's label says a use is doing. */
const useWords: Readonly<Record<QuickItem, string>> = {
    [QuickItem.Bandage]: "Bandaging",
    [QuickItem.Tonic]: "Drinking",
    [QuickItem.Flare]: "Throwing",
};

/** HUD units from the crosshair to the plate's or ring's middle. */
const plateDrop = 132;
/** The circular progress ring's box and geometry, in its viewBox's units. */
const ringSize = 64;
const ringCenter = ringSize / 2;
const ringBackingRadius = 29;
const ringRadius = 25;
const ringStroke = 4.5;
const ringCircumference = 2 * Math.PI * ringRadius;

export function QuickHud() {
    const character = useCharacter();
    return (
        <Hud>
            {character && <InHand character={character} />}
            <QuickWheel />
            <RefusedLine />
            {character && <QuickTaps character={character} />}
        </Hud>
    );
}

/** The plate that says how to use the item in hand, and a circular progress
 *  ring in its place while a use runs. */
function InHand({ character }: { character: Entity }) {
    const isCoarse = useCoarsePointer();
    const isWheelOpen = useQuickWheel((state) => state.isOpen);
    const item = useWorldRead(() => readQuickItemInHand(character));
    const progress = useWorldRead(() => readQuickUseProgress(character));
    if (!item || isWheelOpen) return null;
    return (
        <Panel
            slot={Slot.Center}
            className="ll-competes"
            style={{ transform: `translateY(${formatHudLength(plateDrop)})` }}
        >
            {progress ? (
                <UseRing progress={progress} />
            ) : (
                <Stack
                    role="status"
                    gap={Gap.None}
                    align={Align.Stretch}
                    className="hud-plate text-(--hud-ink)"
                    style={{
                        width: formatHudLength(260),
                        padding: `${formatHudLength(10)} ${formatHudLength(16)}`,
                        gap: formatHudLength(8),
                    }}
                >
                    <Row gap={Gap.None} style={{ gap: formatHudLength(10) }}>
                        {!isCoarse && (
                            <Text as="kbd" className="ll-key">
                                Left mouse
                            </Text>
                        )}
                        <Text
                            className="font-(family-name:--hud-font)"
                            style={hudType(15)}
                        >
                            {readHoldWords(item)}
                        </Text>
                    </Row>
                </Stack>
            )}
        </Panel>
    );
}

/** A circular progress ring under the crosshair around the use's countdown,
 *  with the action's label beneath it. */
function UseRing({ progress }: { progress: QuickUseProgress }) {
    const fill =
        progress.seconds > 0
            ? Math.min(
                  Math.max(1 - progress.secondsLeft / progress.seconds, 0),
                  1,
              )
            : 1;
    const label = useWords[progress.item];
    const secondsText = `${formatSecondsLeft(progress.secondsLeft)} s`;
    return (
        <Stack
            role="status"
            gap={Gap.None}
            align={Align.Center}
            className="text-(--hud-ink)"
            style={{ gap: formatHudLength(6) }}
        >
            <Row
                role="progressbar"
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(fill * 100)}
                aria-valuetext={secondsText}
                gap={Gap.None}
                className="relative justify-center rounded-full"
                style={{
                    width: formatHudLength(ringSize),
                    height: formatHudLength(ringSize),
                }}
            >
                <svg
                    aria-hidden="true"
                    viewBox={`0 0 ${ringSize} ${ringSize}`}
                    className="absolute inset-0 size-full -rotate-90"
                >
                    <circle
                        cx={ringCenter}
                        cy={ringCenter}
                        r={ringBackingRadius}
                        fill="var(--hud-plate)"
                    />
                    <circle
                        cx={ringCenter}
                        cy={ringCenter}
                        r={ringRadius}
                        fill="none"
                        stroke="var(--hud-edge)"
                        strokeWidth={ringStroke}
                    />
                    <circle
                        cx={ringCenter}
                        cy={ringCenter}
                        r={ringRadius}
                        fill="none"
                        stroke="var(--hud-accent)"
                        strokeWidth={ringStroke}
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringCircumference * (1 - fill)}
                        className="transition-[stroke-dashoffset] duration-75 ease-linear motion-reduce:transition-none"
                    />
                </svg>
                <Text
                    className="hud-number relative [text-shadow:none]"
                    style={hudType(16)}
                >
                    {secondsText}
                </Text>
            </Row>
            <Text
                className="hud-label"
                style={{
                    ...hudType(14),
                    textShadow: "var(--ll-play-halo)",
                }}
            >
                {label}
            </Text>
        </Stack>
    );
}

/** What a hold does with `item`. */
const readHoldWords = (item: QuickItem) =>
    !isHealItem(item)
        ? "Hold to throw"
        : item === HealItem.Tonic
          ? "Hold to drink"
          : "Hold to apply";

/** The line for the newest refused press. */
function RefusedLine() {
    const line = useRefusedLine();
    return line === null ? null : <Notice slot={Slot.Bottom}>{line}</Notice>;
}

/** The phone's buttons, each only while it can act: the quick item's while
 *  one is at hand, and Use while one is in hand. */
function QuickTaps({ character }: { character: Entity }) {
    const shown = useWorldRead((read) => ({
        hasAny: Object.values(countQuickItems(read, character)).some(
            (count) => count > 0,
        ),
        isInHand: readQuickItemInHand(character) !== null,
    }));
    return (
        <>
            {!shown.hasAny && !shown.isInHand && (
                <Tap input={quickUse.actions.item} hidden />
            )}
            {!shown.isInHand && <Tap input={quickUse.actions.use} hidden />}
        </>
    );
}
