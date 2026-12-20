import {
    createQuery,
    defineCommand,
    definePlugin,
    defineSave,
    defineSystem,
    defineTrait,
    editList,
    findEntity,
    list,
    maximumListLength,
    integer,
    maxCommandBurst,
    maxCommandsPerSecond,
    PlayerTrait,
    Phase,
    readCommands,
    readPlayerId,
    readTrait,
    readUnixSeconds,
    readWorldStanding,
    setTrait,
    WorldStanding,
    type AuthoritativeStep,
    type Authority,
    type DeepReadonly,
    type TraitRecord,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { readJuicery } from "../juice/stations";
import { isFeatureOpen } from "../juice/upgrades";
import { findCreditedPlayer } from "../workers/helpers";
import { IslandFeature } from "../land/levels";
import { createListTrimStep } from "../records/listSteps";
import {
    countStandardBottles,
    fewestBottles,
    readBoatsSailed,
    readSupply,
} from "./boat";
import { IslandAction, writeIslandLog } from "../records/islandRecord";
import { Palette } from "../brand/palettes";

//  The fruit festival: a fair on the
//  wall clock each week, the same for every island, that counts the
//  bottles a crew loads onto the boats and lands three marks at two, five
//  and ten standard orders: the fair's label, its pennant and a plaque
//  naming the crew. Township's Regatta thresholds over ordinary production
//  are the precedent; the fair pays nothing but looks.

export interface FairTheme {
    /** Kept in a fair's record and its plaque, so a row is never renamed. */
    id: string;
    name: string;
    palette: Palette;
    /** The juice the stall's crates fill with, as sRGB. */
    juiceColour: string;
    /** Whether the rotation passes it by; a retired row keeps its plaques. */
    retired?: boolean;
}

/** The fairs, one a week in turn. */
export const fairThemes: readonly FairTheme[] = [
    {
        id: "lime-fair",
        name: "Lime Fair",
        palette: Palette.Lagoon,
        juiceColour: "#9bd23c",
    },
    {
        id: "orange-fair",
        name: "Orange Fair",
        palette: Palette.Coral,
        juiceColour: "#ff8a1c",
    },
    {
        id: "blend-fair",
        name: "Blend Fair",
        palette: Palette.Hibiscus,
        juiceColour: "#e8462c",
    },
];

/** A fair's three marks, in the order its bottles reach them. */
export enum FairMark {
    Label = "label",
    Pennant = "pennant",
    Plaque = "plaque",
}

/** Each mark's bottles, in standard orders, the second boat's size. */
export const markOrders: Record<FairMark, number> = {
    [FairMark.Label]: 2,
    [FairMark.Pennant]: 5,
    [FairMark.Plaque]: 10,
};

const marks = Object.values(FairMark);

/** The first fair: Friday 2 January 2026, 12:00 UTC. */
export const fairAnchorSeconds = Date.UTC(2026, 0, 2, 12) / 1000;
export const fairWeekSeconds = 7 * 24 * 3600;
/** Friday 12:00 to Monday 12:00 UTC: a Friday and a Sunday evening in the
 *  Americas, Europe and Asia alike. */
export const fairSeconds = 72 * 3600;
/** The crew members a fair's record names; the rest are counted. */
export const crewLimit = 24;
/** The names a plaque shows before "and 4 more". */
export const plaqueNames = 8;

/** A fair on the wall clock: its number, whether it is on, and when it
 *  opens and closes. Between fairs, the next one. */
export interface FairWindow {
    number: number;
    isOpen: boolean;
    opensAtSeconds: number;
    closesAtSeconds: number;
}

/** The fair that holds `unixSeconds`, from its opening up to, not
 *  including, its close, or the next one. */
export function calculateFairWindow(unixSeconds: number): FairWindow {
    const since = unixSeconds - fairAnchorSeconds;
    const week = Math.floor(since / fairWeekSeconds);
    const isOpen = since - week * fairWeekSeconds < fairSeconds;
    const number = isOpen ? week : week + 1;
    const opensAtSeconds = fairAnchorSeconds + number * fairWeekSeconds;
    return {
        number,
        isOpen,
        opensAtSeconds,
        closesAtSeconds: opensAtSeconds + fairSeconds,
    };
}

const liveThemes = fairThemes.filter((theme) => !theme.retired);

/** The theme of the fair numbered `number`, the rows not retired in turn. */
export function findFairTheme(number: number): FairTheme {
    const count = liveThemes.length;
    return liveThemes[((number % count) + count) % count];
}

/** A theme by its id, a retired one too, for a record that names it. */
export function findFairThemeById(id: string) {
    return fairThemes.find((theme) => theme.id === id);
}

/** A player on a fair's crew, with the bottles they loaded. */
export interface FairCrew {
    playerId: string;
    /** The name as it was at the first load, as a plaque keeps it. */
    name: string;
    isVisitor: boolean;
    bottles: number;
}

/** The fair an island counts: its number, its theme, its marks' targets,
 *  fixed as it opened, its bottles and marks landed, and its crew. */
export interface Fair {
    number: number;
    theme: string;
    targets: number[];
    bottles: number;
    landed: FairMark[];
    crew: FairCrew[];
    /** Bottles loaded by players past `crewLimit`, who are counted, not
     *  named, so the record stays bounded on a public island. */
    otherBottles: number;
}

/** A fair's plaque: its theme, its opening Friday, and its crew's names,
 *  the owner and members first, then visitors, in the order each loaded. */
export interface FairPlaque {
    fair: number;
    theme: string;
    name: string;
    atSeconds: number;
    names: string[];
    /** Whether players past the record's names loaded too: "and others". */
    hasOthers: boolean;
}

const paletteCount = Object.values(Palette).length;

//  ponytail: a fair a week fills the plaques' 10,000 in about 190 years.
export const FestivalTrait = defineTrait("islandFestival", {
    fair: (): Fair | null => null,
    plaques: list(
        (): FairPlaque => ({
            fair: 0,
            theme: "",
            name: "",
            atSeconds: 0,
            names: [],
            hasOthers: false,
        }),
        maximumListLength,
    ),
    /** The palettes whose label the island earned. */
    labels: list((): Palette => Palette.Classic, paletteCount),
    /** The palettes whose pennant the island earned. */
    pennants: list((): Palette => Palette.Classic, paletteCount),
});

/** Version 2 cuts the stored labels and pennants to a palette each,
 *  which version 1 kept as plain arrays. */
export const festivalSaves = defineSave({
    scopes: ["world"],
    each: FestivalTrait,
    version: 2,
    migrations: {
        2: createListTrimStep({ labels: 4, pennants: 4 }),
    },
});

const festivalQuery = createQuery(FestivalTrait);

/** The stall's entity, which holds the festival, or undefined before the
 *  island mounts. */
export function findFestival(world: World) {
    return findEntity(world, festivalQuery);
}

export function readFestival(world: World) {
    const festival = findFestival(world);
    return (festival && readTrait(festival, FestivalTrait)) || undefined;
}

type Writer = Authority | AuthoritativeStep;
type Festival = DeepReadonly<TraitRecord<typeof FestivalTrait>>;

/** The fair the island counts now: the one it held, finished once its
 *  window closed, and the one on the clock started once the first boat
 *  has sailed. Written only when it changes, so an idle step allocates
 *  nothing; returns the fair counted, or null. */
function syncFair(writer: Writer, world: World, record: Festival) {
    const entity = findFestival(world);
    if (!entity) return null;
    const window = calculateFairWindow(readUnixSeconds(world));
    const held = record.fair;
    const isHeld =
        held !== null && window.isOpen && held.number === window.number;
    if (isHeld) return held;
    //  The second boat's own load counts, so the fair opens on the island
    //  as that boat moors, once the first has sailed and the island's
    //  level opens the shore. The boat is a rule of its own beside the
    //  level, as `hasOpeningSailed` says.
    const isStarting =
        window.isOpen &&
        readBoatsSailed(world) >= 1 &&
        isFeatureOpen(readJuicery(world), IslandFeature.Island);
    if (held === null && !isStarting) return null;
    //  An island whose trees grow less than an order still asks the fewest
    //  bottles a boat does, so no mark lands on its first bottle.
    const standard = Math.max(
        fewestBottles,
        countStandardBottles(readSupply(world)),
    );
    const fair: Fair | null = isStarting
        ? {
              number: window.number,
              theme: findFairTheme(window.number).id,
              targets: marks.map((mark) => markOrders[mark] * standard),
              bottles: 0,
              landed: [],
              crew: [],
              otherBottles: 0,
          }
        : null;
    setTrait(writer, entity, FestivalTrait, { fair });
    if (fair)
        writeIslandLog(writer, world, {
            player: null,
            action: IslandAction.FairOpened,
            thing: fair.theme,
        });
    return fair;
}

/** The crew in the plaque's order: the owner and the members, then the
 *  visitors, each in the order they first loaded. */
function orderPlaqueCrew<Member extends Pick<FairCrew, "isVisitor">>(
    crew: readonly Member[],
) {
    return [
        ...crew.filter((member) => !member.isVisitor),
        ...crew.filter((member) => member.isVisitor),
    ];
}

function readPlaqueNames(crew: readonly FairCrew[]) {
    return orderPlaqueCrew(crew).map(({ name }) => name);
}

/** The fairs of `palette`'s theme the crew took, one a plaque, which the
 *  dock's pennant shows as a star each. */
export function countFairsTaken(
    plaques: readonly Pick<FairPlaque, "theme">[],
    palette: Palette,
) {
    return plaques.filter(
        ({ theme }) => findFairThemeById(theme)?.palette === palette,
    ).length;
}

export interface FairLoadOptions {
    /** Whose workers loaded the bottles; a hire's, or none, counts nothing. */
    carrier: Entity | null;
    bottles: number;
}

/** Counts `bottles` a player loaded onto the boat toward the fair on, in
 *  the load's own transaction, and lands each mark the count reaches:
 *  the label and the pennant for good, and the plaque, whose names follow
 *  the crew until the fair closes. */
export function countFairLoad(
    writer: Writer,
    world: World,
    { carrier, bottles }: FairLoadOptions,
) {
    const player = carrier && findCreditedPlayer(world, carrier);
    const entity = findFestival(world);
    const record = entity && readTrait(entity, FestivalTrait);
    if (!player || !entity || !record || bottles <= 0) return;
    const held = syncFair(writer, world, record);
    if (!held) return;
    const playerId = readPlayerId(player);
    const crew = held.crew.map((member) => ({ ...member }));
    let otherBottles = held.otherBottles;
    const member = crew.find((each) => each.playerId === playerId);
    if (member) member.bottles += bottles;
    else if (crew.length < crewLimit)
        crew.push({
            playerId,
            name: readTrait(player, PlayerTrait)?.name ?? "",
            isVisitor: readWorldStanding(player) === WorldStanding.Visitor,
            bottles,
        });
    else otherBottles += bottles;
    const total = held.bottles + bottles;
    const landed = [...held.landed];
    const theme = findFairThemeById(held.theme) ?? findFairTheme(held.number);
    const labels = editList(writer, entity, FestivalTrait.fields.labels);
    const pennants = editList(writer, entity, FestivalTrait.fields.pennants);
    marks.forEach((mark, index) => {
        if (landed.includes(mark) || total < held.targets[index]) return;
        landed.push(mark);
        if (mark === FairMark.Label && !labels.items.includes(theme.palette))
            labels.push(theme.palette);
        if (
            mark === FairMark.Pennant &&
            !pennants.items.includes(theme.palette)
        )
            pennants.push(theme.palette);
        writeIslandLog(writer, world, {
            player,
            action: IslandAction.FairMark,
            thing: mark,
        });
    });
    if (landed.includes(FairMark.Plaque)) {
        const plaque: FairPlaque = {
            fair: held.number,
            theme: theme.id,
            name: theme.name,
            atSeconds: fairAnchorSeconds + held.number * fairWeekSeconds,
            names: readPlaqueNames(crew),
            hasOthers: otherBottles > 0,
        };
        const plaques = editList(writer, entity, FestivalTrait.fields.plaques);
        const at = plaques.items.findIndex((each) => each.fair === held.number);
        if (at < 0) plaques.push(plaque);
        else plaques.set(at, plaque);
    }
    setTrait(writer, entity, FestivalTrait, {
        fair: {
            ...held,
            targets: [...held.targets],
            bottles: total,
            landed,
            crew,
            otherBottles,
        },
    });
}

function runFair(step: AuthoritativeStep) {
    const record = readFestival(step.world);
    if (record) syncFair(step, step.world, record);
}

/** Why the room refuses to hide a name on a plaque. */
export enum PlaqueRefusal {
    /** The owner or a member hides a name; a visitor reads the plaques. */
    Visitor = "visitor",
    /** The island keeps no such plaque, or its name is hidden already. */
    NoName = "no-name",
    /** A loader joined the plaque since the sheet showed it, so the name
     *  asked for may stand at another place now. */
    Changed = "plaque-changed",
}

/** Hides a name on a plaque as the crew, on the owner's or a member's
 *  word, such as a griefing visitor's, as the brand's name is cleared.
 *  On the fair still on, its crew member's name goes too, so the plaque
 *  keeps it hidden as the crew loads on. */
function answerHides(step: AuthoritativeStep) {
    const { world } = step;
    for (const command of readCommands(
        step,
        festival.commands.clearPlaqueName,
    )) {
        const entity = findFestival(world);
        const record = entity && readTrait(entity, FestivalTrait);
        const { fair, name, count } = command.payload;
        const plaque = record?.plaques.find((each) => each.fair === fair);
        if (readWorldStanding(command.player) === WorldStanding.Visitor) {
            command.refuse(PlaqueRefusal.Visitor);
            continue;
        }
        if (!entity || !record || !plaque) {
            command.refuse(PlaqueRefusal.NoName);
            continue;
        }
        //  A plaque only grows, by a loader who may stand ahead of the name
        //  asked for, so its length tells a stale place.
        if (plaque.names.length !== count) {
            command.refuse(PlaqueRefusal.Changed);
            continue;
        }
        if (!plaque.names[name]) {
            command.refuse(PlaqueRefusal.NoName);
            continue;
        }
        editList(step, entity, FestivalTrait.fields.plaques).set(
            record.plaques.indexOf(plaque),
            {
                ...plaque,
                names: plaque.names.map((kept, index) =>
                    index === name ? "" : kept,
                ),
            },
        );
        const held = record.fair;
        const hidden =
            held?.number === fair
                ? orderPlaqueCrew(held.crew)[name]
                : undefined;
        if (held && hidden)
            setTrait(step, entity, FestivalTrait, {
                fair: {
                    ...held,
                    targets: [...held.targets],
                    landed: [...held.landed],
                    crew: held.crew.map((member) => ({
                        ...member,
                        name: member === hidden ? "" : member.name,
                    })),
                },
            });
        writeIslandLog(step, world, {
            player: command.player,
            action: IslandAction.HidPlaqueName,
            thing: String(fair),
        });
        command.accept();
    }
}

export const festival = definePlugin(() => ({
    name: "festival",
    commands: {
        clearPlaqueName: defineCommand(
            {
                fair: integer(0, 1_000_000),
                name: integer(0, crewLimit - 1),
                /** The plaque's names as the sheet showed them, so a hide
                 *  of a plaque that grew since is refused. */
                count: integer(1, crewLimit),
            },
            {
                refusals: Object.values(PlaqueRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "hide",
            phase: Phase.Rules,
            answers: ["clearPlaqueName"],
            description:
                "Hides a name on a plaque as the crew on a member's or the owner's word.",
            run: answerHides,
        }),
        defineSystem({
            name: "fair",
            phase: Phase.Rules,
            description:
                "Finishes the island's fair once its window closes, and starts the fair on the wall clock once the second boat has sailed.",
            run: runFair,
        }),
    ],
}))();
