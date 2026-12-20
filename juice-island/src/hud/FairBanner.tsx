import {
    Button,
    ButtonVariant,
    Panel,
    Slot,
    useWorldRead,
} from "@spawnite/engine";
import { domAnimation, LazyMotion, m } from "motion/react";
import {
    FairMark,
    findFairTheme,
    findFairThemeById,
    readFestival,
} from "../dock/festival";
import { IslandAction, type IslandLogEntry } from "../records/islandRecord";
import { useHud } from "./hudStore";
import { IslandPicture } from "./IslandPicture";
import { readActionPicture } from "./islandLog";
import { useFreshLogLines } from "./useFreshLogLines";

//  The fair's moments in a few words at the top centre, as Hay Day and
//  Clash Royale announce an event: "Lime Fair is on!" as it opens on the
//  island and "Lime label earned!" as a mark lands. A press opens the
//  fair's sheet, which says the rest, so the line stays short enough for a
//  phone. A phone's top row is full, so there it stands at the bottom
//  centre, above chat.

/** The fair's own lines, which its banner shows. */
export const fairActions: ReadonlySet<IslandAction> = new Set([
    IslandAction.FairOpened,
    IslandAction.FairMark,
]);

const markWords: Record<FairMark, string> = {
    [FairMark.Label]: "label",
    [FairMark.Pennant]: "pennant",
    [FairMark.Plaque]: "plaque",
};

/** The theme the island's fair counts, for a mark's line. */
function readFairThemeName(world: Parameters<typeof readFestival>[0]) {
    const fair = readFestival(world)?.fair;
    if (!fair) return null;
    return (findFairThemeById(fair.theme) ?? findFairTheme(fair.number)).name;
}

/** "Lime Fair is on!", or "Lime pennant earned!" for a mark. */
export function describeFairMoment(
    { action, thing }: Pick<IslandLogEntry, "action" | "thing">,
    themeName: string | null,
) {
    if (action === IslandAction.FairOpened)
        return `${findFairThemeById(thing)?.name ?? "The fair"} is on!`;
    const mark = Object.values(FairMark).find((each) => each === thing);
    const fruit = themeName?.replace(/ Fair$/, "") ?? "Fair";
    return `${fruit} ${mark ? markWords[mark] : "mark"} earned!`;
}

export function FairBanner() {
    const openFair = useHud((state) => state.openFair);
    const themeName = useWorldRead(readFairThemeName);
    const [line] = useFreshLogLines({
        accept: (entry) => fairActions.has(entry.action),
        most: 1,
        wait: true,
    });
    if (!line) return null;
    const words = describeFairMoment(line, themeName);
    return (
        <Panel
            slot={{ base: Slot.Bottom, sm: Slot.Top }}
            order={1}
            className="island-hud items-center"
        >
            <LazyMotion features={domAnimation}>
                {/*  Grows from the edge it stands at. */}
                <m.output
                    key={line.id}
                    initial={{ scale: 0.4 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 520, damping: 22 }}
                    className="origin-bottom sm:origin-top"
                >
                    <Button
                        variant={ButtonVariant.Plain}
                        label={words}
                        onPress={openFair}
                        className="island-parchment island-ink island-outlined flex items-center gap-1.5 whitespace-nowrap px-3 py-1 text-[1.05em]"
                    >
                        <IslandPicture
                            picture={readActionPicture(line)}
                            label=""
                            className="size-[1.8em] shrink-0"
                        />
                        {words}
                    </Button>
                </m.output>
            </LazyMotion>
        </Panel>
    );
}
