import { Text, useWorldRead } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { blends, Recipe } from "../juice/recipes";
import {
    findTrailDiscovery,
    readTrail,
    recipePage,
    trailJournal,
    type TrailCredit,
    type TrailEntry,
} from "../trail/trail";
import { copyRead } from "../views/viewReads";
import { IslandPicture } from "./IslandPicture";
import { shortDate } from "./islandLog";

//  The bottle book's Trail journal: an entry for each find of the
//  mangrove trail and one for Mangrove Cooler, each with who found it and
//  who brought it home, a page's text once found, and the heron the
//  journal filled whole carves at the trailhead.

interface EntryState {
    entry: string;
    found: TrailCredit | undefined;
    home: TrailEntry | undefined;
}

/** What an entry says under its name. */
function describeEntry({ entry, found, home }: EntryState) {
    if (entry === Recipe.MangroveCooler)
        return home
            ? `First sold by ${home.name || "the crew"}, ${shortDate.format(home.atSeconds * 1000)}`
            : "Not sold yet";
    const isPage = findTrailDiscovery(entry)?.cargo === recipePage;
    const verb = isPage
        ? "filed"
        : home?.isSpecimen
          ? "filed as a specimen"
          : "planted";
    if (home) {
        const date = shortDate.format(home.atSeconds * 1000);
        if (!home.finderId || home.finderId === home.playerId)
            return `Found and ${verb} by ${home.name}, ${date}`;
        return `Found by ${home.finderName}, ${verb} by ${home.name}, ${date}`;
    }
    if (found) return `Found by ${found.name}, not home yet`;
    return "Not found yet";
}

export function readJournal(world: World) {
    const trail = readTrail(world);
    return {
        entries: trailJournal.map((entry): EntryState => ({
            entry,
            found: copyRead(
                trail?.found.find((each) => each.discovery === entry),
            ),
            home: copyRead(trail?.journal.find((each) => each.entry === entry)),
        })),
        isAwarded: (trail?.awardedAtSeconds ?? 0) > 0,
    };
}

export function TrailJournal() {
    const { entries, isAwarded } = useWorldRead(readJournal);
    return (
        <Text as="section" className="flex flex-col gap-1">
            <Text as="h3" className="island-ink-sun text-[1.1em]">
                Trail journal
            </Text>
            <Text
                as="ul"
                aria-label="Trail journal"
                className="flex flex-wrap gap-2"
            >
                {entries.map((state) => {
                    const discovery = findTrailDiscovery(state.entry);
                    const name =
                        discovery?.name ?? blends[Recipe.MangroveCooler].name;
                    const picture = discovery?.picture ?? Recipe.MangroveCooler;
                    const isShown = !!(state.found || state.home);
                    return (
                        <Text
                            as="li"
                            key={state.entry}
                            className="island-parchment flex w-[8.5em] flex-col items-center gap-0.5 p-2 text-center"
                        >
                            <IslandPicture
                                picture={picture}
                                label=""
                                className={`size-[3em] ${isShown ? "" : "brightness-0 opacity-50"}`}
                            />
                            <Text as="span" className="island-ink">
                                {name}
                            </Text>
                            <Text
                                as="span"
                                className="island-ink text-[0.75em] leading-tight opacity-75"
                            >
                                {describeEntry(state)}
                            </Text>
                            {isShown && discovery?.text && (
                                <Text
                                    as="span"
                                    className="island-ink text-[0.7em] italic leading-tight"
                                >
                                    “{discovery.text}”
                                </Text>
                            )}
                        </Text>
                    );
                })}
            </Text>
            <Text as="p" className="island-ink text-[0.85em]">
                A carved heron at the trailhead:{" "}
                {isAwarded ? "Earned" : "Still to earn"}
            </Text>
        </Text>
    );
}
