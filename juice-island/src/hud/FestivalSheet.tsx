import { useState } from "react";
import {
    Bar,
    Button,
    ButtonVariant,
    CommandStatus,
    Modal,
    readUnixSeconds,
    sendCommand,
    Text,
    usePlayer,
    useWorld,
    useWorldRead,
    type DeepReadonly,
    type World,
} from "@spawnite/engine";
import {
    calculateFairWindow,
    countFairsTaken,
    FairMark,
    festival,
    findFairTheme,
    findFairThemeById,
    plaqueNames,
    PlaqueRefusal,
    readFestival,
    type FairPlaque,
} from "../dock/festival";
import { palettes } from "../brand/palettes";
import { copyRead } from "../views/viewReads";
import { CloseButton } from "./CloseButton";
import { useIsVisitor } from "./crew";
import { Sheet, useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { islandModal } from "./islandModal";
import { markPictures } from "./islandLog";
import { readRefusalLine } from "./usePurchase";

//  The fruit festival's sheet at the stall, at the bar of the book panel:
//  the fair on or the next one, its bottles toward each mark with what
//  each awards, the crew who loaded, and every plaque the island keeps,
//  as Township's Regatta shows its chests and the Valley its shop.

/** A time in the player's own clock: "Mon 13:00". */
const clockTime = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
});
/** A plaque's date, "16 Oct 2026". */
const plaqueDate = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
});

const markNames: Record<FairMark, string> = {
    [FairMark.Label]: "Label",
    [FairMark.Pennant]: "Pennant",
    [FairMark.Plaque]: "Plaque",
};

/** "Ada, Ben and 3 more", "and others" past the record's names, and "the
 *  crew" for the names the owner or a member hid. */
export function namePlaqueCrew({ names, hasOthers }: DeepReadonly<FairPlaque>) {
    const named = names.filter(Boolean);
    const shown = named.slice(0, plaqueNames);
    if (named.length < names.length) shown.push("the crew");
    const more = named.length - Math.min(named.length, plaqueNames);
    const tail = hasOthers ? "others" : more > 0 ? `${more} more` : "";
    const parts = tail ? [...shown, tail] : shown;
    const line =
        parts.length > 1
            ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
            : (parts[0] ?? "");
    return line.charAt(0).toUpperCase() + line.slice(1);
}

/** The fair's line on the boat card and the arrival card: "Lime Fair: 84
 *  of 150 bottles to the pennant", or null while none is on. */
export function describeFair(world: World) {
    const fair = readFestival(world)?.fair;
    if (!fair) return null;
    const theme = findFairThemeById(fair.theme) ?? findFairTheme(fair.number);
    const index = Object.values(FairMark).findIndex(
        (mark) => !fair.landed.includes(mark),
    );
    if (index < 0)
        return `${theme.name}: every mark landed, ${fair.bottles} bottles`;
    const mark = Object.values(FairMark)[index];
    return `${theme.name}: ${fair.bottles} of ${fair.targets[index]} bottles to the ${markNames[mark].toLowerCase()}`;
}

const hideRefusalLines: Record<PlaqueRefusal, string> = {
    [PlaqueRefusal.Visitor]: "The crew looks after the plaques",
    [PlaqueRefusal.NoName]: "That name is hidden already",
    [PlaqueRefusal.Changed]: "The plaque changed: try again",
};

/** The sheet's read: the fair window now, the fair on, the marks earned,
 *  and the plaques, the newest first. */
export function readFestivalSheet(world: World) {
    const record = readFestival(world);
    return {
        window: calculateFairWindow(readUnixSeconds(world)),
        fair: copyRead(record?.fair ?? null),
        labels: [...(record?.labels ?? [])],
        pennants: [...(record?.pennants ?? [])],
        plaques: copyRead([...(record?.plaques ?? [])]).reverse(),
    };
}

export function FestivalSheet() {
    const world = useWorld();
    const isVisitor = useIsVisitor(usePlayer());
    const [line, setLine] = useState<string | null>(null);
    const isOpen = useHud((state) => state.sheet === Sheet.Fair);
    const close = useHud((state) => state.close);
    const view = useWorldRead(readFestivalSheet);
    const fair = view.fair;
    const theme = fair
        ? (findFairThemeById(fair.theme) ?? findFairTheme(fair.number))
        : findFairTheme(view.window.number);
    const palette = theme.palette;
    const awards: Record<FairMark, string> = {
        [FairMark.Label]: `The ${palettes[palette].name} label for the brand`,
        [FairMark.Pennant]: `The ${palettes[palette].name} pennant at the dock`,
        [FairMark.Plaque]: "A plaque naming the crew",
    };
    const taken = countFairsTaken(view.plaques, palette);
    function hide(plaque: DeepReadonly<FairPlaque>, name: number) {
        setLine(null);
        void sendCommand(world, festival.commands.clearPlaqueName, {
            fair: plaque.fair,
            name,
            count: plaque.names.length,
        }).then((result) => {
            if (result.status === CommandStatus.Refused)
                setLine(readRefusalLine(hideRefusalLines, result.reason));
        });
    }
    const isHeld = (mark: FairMark) =>
        (mark === FairMark.Label && view.labels.includes(palette)) ||
        (mark === FairMark.Pennant && view.pennants.includes(palette));
    return (
        <Modal
            {...islandModal}
            open={isOpen}
            title={theme.name}
            onClose={close}
        >
            <CloseButton onPress={close} />
            <Text
                as="div"
                className="flex max-h-[64vh] w-[min(30em,86vw)] flex-col gap-3 overflow-y-auto p-2"
            >
                {fair ? (
                    <Text as="p" className="island-ink">
                        {fair.bottles} bottles loaded onto the boats. The fair
                        closes{" "}
                        {clockTime.format(view.window.closesAtSeconds * 1000)}.
                    </Text>
                ) : (
                    <Text as="p" className="island-ink">
                        {view.window.isOpen
                            ? "The fair opens on the island with its second boat."
                            : `The ${theme.name} opens ${clockTime.format(view.window.opensAtSeconds * 1000)}. Every bottle the crew loads onto a boat during it counts.`}
                    </Text>
                )}
                <Text
                    as="ul"
                    aria-label="Marks"
                    className="flex flex-col gap-2"
                >
                    {Object.values(FairMark).map((mark, index) => {
                        const target = fair?.targets[index] ?? 0;
                        const isLanded = fair?.landed.includes(mark) ?? false;
                        return (
                            <Text
                                as="li"
                                key={mark}
                                className="island-parchment flex items-center gap-2 p-2"
                            >
                                <IslandPicture
                                    picture={markPictures[mark]}
                                    label=""
                                    className={`size-[2.6em] ${isLanded ? "" : "opacity-60"}`}
                                />
                                <Text
                                    as="div"
                                    className="flex min-w-0 flex-1 flex-col gap-0.5"
                                >
                                    <Text as="span" className="island-ink-sun">
                                        {markNames[mark]}
                                        {fair
                                            ? `: ${Math.min(fair.bottles, target)} of ${target}`
                                            : ""}
                                    </Text>
                                    <Text
                                        as="span"
                                        className="island-ink text-[0.85em]"
                                    >
                                        {isLanded
                                            ? `${awards[mark]}: earned`
                                            : isHeld(mark)
                                              ? `${awards[mark]}: already on the island`
                                              : awards[mark]}
                                        {mark === FairMark.Pennant &&
                                            taken > 0 &&
                                            `, with ${taken} ${taken === 1 ? "star" : "stars"}, one for each ${theme.name} the crew took`}
                                    </Text>
                                    {fair && (
                                        <Bar
                                            label={markNames[mark]}
                                            value={Math.min(
                                                fair.bottles,
                                                target,
                                            )}
                                            maximum={target}
                                            color="#7cc142"
                                            className="island-wood h-[0.5em] w-full overflow-hidden rounded-full"
                                        />
                                    )}
                                </Text>
                            </Text>
                        );
                    })}
                </Text>
                {fair && fair.crew.length > 0 && (
                    <Text as="section" className="flex flex-col gap-1">
                        <Text as="h3" className="island-ink-sun text-[1.1em]">
                            The crew
                        </Text>
                        <Text
                            as="ul"
                            aria-label="Crew"
                            className="flex flex-wrap gap-1.5"
                        >
                            {fair.crew.map((member) => (
                                <Text
                                    as="li"
                                    key={member.playerId}
                                    className="island-parchment island-ink px-2 py-0.5 text-[0.9em]"
                                >
                                    {member.name || "The crew"}
                                    {member.isVisitor ? ", visiting" : ""}:{" "}
                                    {member.bottles}
                                </Text>
                            ))}
                        </Text>
                    </Text>
                )}
                {view.plaques.length > 0 && (
                    <Text as="section" className="flex flex-col gap-1">
                        <Text as="h3" className="island-ink-sun text-[1.1em]">
                            Plaques
                        </Text>
                        <Text
                            as="ul"
                            aria-label="Plaques"
                            className="flex flex-col gap-1.5"
                        >
                            {view.plaques.map((plaque) => (
                                <Text
                                    as="li"
                                    key={plaque.fair}
                                    className="island-parchment flex flex-col p-2"
                                >
                                    <Text as="span" className="island-ink-sun">
                                        {plaque.name},{" "}
                                        {plaqueDate.format(
                                            plaque.atSeconds * 1000,
                                        )}
                                    </Text>
                                    <Text
                                        as="span"
                                        className="island-ink text-[0.85em]"
                                    >
                                        {namePlaqueCrew(plaque)}
                                    </Text>
                                    {!isVisitor && (
                                        <Text
                                            as="ul"
                                            aria-label={`Hide a name on the ${plaque.name}'s plaque`}
                                            className="flex flex-wrap gap-1 pt-1"
                                        >
                                            {plaque.names.map(
                                                (name, index) =>
                                                    name && (
                                                        <Text
                                                            as="li"
                                                            key={index}
                                                        >
                                                            <Button
                                                                variant={
                                                                    ButtonVariant.Plain
                                                                }
                                                                onPress={() =>
                                                                    hide(
                                                                        plaque,
                                                                        index,
                                                                    )
                                                                }
                                                                className="island-button island-outlined px-2 py-0 text-[0.8em]"
                                                            >
                                                                Hide {name}
                                                            </Button>
                                                        </Text>
                                                    ),
                                            )}
                                        </Text>
                                    )}
                                </Text>
                            ))}
                        </Text>
                    </Text>
                )}
                {line && (
                    <Text as="output" className="island-ink-sun">
                        {line}
                    </Text>
                )}
            </Text>
        </Modal>
    );
}
