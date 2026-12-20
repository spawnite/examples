import type { PlaytestAction } from "@spawnite/devtools";
import { core } from "@spawnite/engine";
import {
    CommandRefusal,
    CommandStatus,
    commandRefusalLines,
    type AnyCommandHandle,
    type PayloadOf,
    type SendCommandArguments,
    type SettledCommandResult,
} from "@spawnite/engine/core";
import {
    duskSeconds,
    nightPhases,
    NightPhase,
    readCycleHour,
    readCycleSecond,
} from "../night/clock";
import { readNightAliveCap } from "../night/table";
import {
    PlaytestCreature,
    PlaytestFuel,
    PlaytestGift,
    PlaytestNightStep,
    PlaytestPineStep,
    PlaytestBoard,
    PlaytestPlace,
    PlaytestRefusal,
    PlaytestKeeperBotAct,
} from "./playtest";
import { building, buildRefusalLines } from "@spawnite/engine/building";
import { Material as HomeMaterial, pieceRows, type Cost } from "../home/pieces";
import { formatRefundLine, readHomeRefusalLine } from "../home/refusals";
import { plantRefusalLines } from "../lantern/lines";
import { readChestOutcomeLine } from "./home";
import { bigHomeCounts } from "./furnish";
import { RoofHome } from "./roofHomes";
import { builderHaul, builderLoad, playtest } from "./playtest.plugin";
import { readAmountWords } from "../lantern/windowState";
import { Material } from "../gathering/kinds";
import { holdPage, runSlowFrames } from "./hitch";
import { playtestStandIns } from "./board";
import { GunCheckStage } from "../weapons/arms";
import {
    GunFinish,
    setLocalGunFinish,
    setOthersGunFinish,
} from "../weapons/gunFinish";
import { arms } from "../weapons/arms.plugin";
import { Spark } from "../lantern/sparks";
import { outfits } from "../outfits/outfits.plugin";
import { TryOnOutfit } from "../outfits/tryOn";
import {
    firstHourCardNames,
    firstHourCards,
    FirstHourStopStep,
    type FirstHourRemoved,
} from "./firstHour";

//  Last Light's gameplay testing, a button each in the devtools' Play
//  tools and a name `spawnite play action` runs. Each sends a command, so
//  it lands on a page in a room as in a game played alone.

/** One action: its name, what it sends, and the line it says once landed. */
interface PlaytestCommandOptions<Handle extends AnyCommandHandle> {
    name: string;
    handle: Handle;
    payload: PayloadOf<Handle>;
    line: string;
}

const refusalLines: Readonly<Partial<Record<string, string>>> = {
    ...commandRefusalLines,
    [PlaytestRefusal.NoCharacter]: "Your character is not in the world yet.",
    [PlaytestRefusal.NoPlaza]:
        "This scene has no Pine's plaza, so no Pine's event: open the valley.",
    [PlaytestRefusal.PineUnderWay]:
        "The Pine's event runs already: end it first with Night: the Pine's event held or lost now.",
    [PlaytestRefusal.NoPineBoss]:
        "No Pine's Warden stands: Night: the Pine's boss now first, and wait the 3 s it takes to rise.",
    [PlaytestRefusal.PineBossKneels]:
        "The Pine's Warden kneels now: it rises once the wave it kneels through is held.",
    [PlaytestRefusal.NoPineEvent]:
        "No Pine's event is gathering or fought: Night: ring the Pine's bell now first.",
    [PlaytestRefusal.NoHomeChest]:
        "Your group has no home chest yet: plant a home lantern and place a chest in its light.",
    [PlaytestRefusal.NoGround]: "That depth has no dry ground on this map.",
    [PlaytestRefusal.NoGroup]:
        "You belong to no group yet: plant a home lantern first.",
    [PlaytestRefusal.TopLevel]:
        "Your group stands at level 12: no rise is next.",
    [PlaytestRefusal.NoHome]:
        "Your group keeps no home: Home: plant here first.",
    [PlaytestRefusal.NoPlace]: "The map this world runs has no such place.",
    [PlaytestRefusal.HomeDark]:
        "Your home's tank is dry, and a dark home rings no bell: Home: tank full first.",
    [PlaytestRefusal.NoPlot]:
        "No open ground for a home lies within 400 m: walk out of the plaza or off the roads and press it again.",
    [PlaytestRefusal.GroupHere]:
        "Another member of your group is in the room: the first hour's reset would take their home too.",
    [PlaytestRefusal.BellShut]:
        "The bell's window is shut on the room's clock.",
    [PlaytestRefusal.PineHoldsBells]:
        "The Pine's fight holds every home's bell until its event ends: end it first with Night: the Pine's event held or lost now.",
    [PlaytestRefusal.AlreadyRung]:
        "Your home's bell has called tonight's night already.",
    [PlaytestRefusal.PlanterAway]:
        "The planter's character must be inside the home's circle to ring the bell.",
    [PlaytestRefusal.NoNight]: "No night is under way at your home.",
    [PlaytestRefusal.HelpingAlready]:
        "You help a neighbour's night already: it ends at its dawn.",
    [PlaytestRefusal.NightUnderWay]:
        "A night is under way: end it first with Night: hold the night now or Night: end the night unfinished.",
    [PlaytestRefusal.BeforeNightfall]:
        "A ward night waits for the nightfall before its first wave: Hour: night brings it.",
    [PlaytestRefusal.NoWave]:
        "No wave of your night is under way: Night: next wave now first.",
    [PlaytestRefusal.LastWave]:
        "This is the night's last wave: Night: hold the night now ends it held.",
    [PlaytestRefusal.AtLevel]:
        "Your group stands at that level or above already.",
    [PlaytestRefusal.NoKeeperBot]:
        "You have no keeper bot: Shooter: a keeper bot beside me first.",
    [PlaytestRefusal.NoSeat]: "The room has no free seat for a keeper bot.",
    [PlaytestRefusal.KeeperBotHeld]:
        "Your group's siege holds the keeper bot in the group until it settles: dismiss it after.",
    [PlaytestRefusal.NoOtherHome]:
        "No other group keeps a home in the room: plant one from another page first.",
    [PlaytestRefusal.GroupClosed]:
        "Your group takes no member now: it is full, or its siege holds every join until it settles.",
    [PlaytestRefusal.NoCreature]:
        "Nothing to strike stands within 100 m: no siege creature in its wave, or no standing guard of a site.",
    [PlaytestRefusal.StrikeRefused]:
        "No blow landed: the game's hit rule refused one, or a clear's blows would leave a guard standing.",
    [PlaytestRefusal.SiteNotClearable]:
        "A guard of the nearest site has not stood yet: walk nearer until its whole watch stands, then clear it.",
    [PlaytestRefusal.NoRemovablePiece]:
        "No piece can be taken down right now: furnish a cabin, end the night, or empty a station first.",
};

/** Waits for `sent` to settle and answers its accepted result, or throws
 *  the refusal's line where the world refused it. */
async function requireLanded<Handle extends AnyCommandHandle>(
    sent: Promise<SettledCommandResult<Handle>>,
) {
    const result = await sent;
    if (result.status === CommandStatus.Accepted) return result;
    if (result.status === CommandStatus.Refused)
        throw new Error(
            refusalLines[result.reason] ?? `Refused: ${result.reason}`,
        );
    throw new Error("The game did not answer: send it again.");
}

/** An action that sends `options.handle` and says its line, or throws the
 *  refusal's line. */
function createCommandAction<Handle extends AnyCommandHandle>(
    options: PlaytestCommandOptions<Handle>,
    ...sendOptions: SendCommandArguments<Handle>
): PlaytestAction {
    return {
        name: options.name,
        run: async (context) => {
            await requireLanded(
                context.send(options.handle, options.payload, ...sendOptions),
            );
            return options.line;
        },
    };
}

/** What `createGiftAction` takes: the gift, the button's name where it
 *  is not its noun, and how its line names the gift and its rounds, the
 *  rounds left out for a tool. */
interface GiftActionOptions {
    gift: PlaytestGift;
    name?: string;
    noun: string;
    roundsNoun?: string;
    /** Whether the noun names two things, which "are" in the bag. */
    isPlural?: boolean;
}

/** "Give: the <noun>": sends the gift and says what landed, from the room's
 *  answer, or throws where the bag had no room for the gift itself. */
function createGiftAction({
    gift,
    name,
    noun,
    roundsNoun,
    isPlural = false,
}: GiftActionOptions): PlaytestAction {
    return {
        name: `Give: ${name ?? `the ${noun}`}`,
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.give, { gift }),
            );
            const { isHeld, rounds } = value;
            if (!isHeld)
                throw new Error(
                    `Your bag has no room for the ${noun}: make room and press it again.`,
                );
            if (!roundsNoun)
                return `The ${noun} ${isPlural ? "are" : "is"} in your bag.`;
            return `The ${noun} is in your bag, with ${rounds} ${roundsNoun}.`;
        },
    };
}

/** What `createStandCheckAction` takes: the button's name, the stage
 *  it stands and the line it says once stood. */
interface StandCheckActionOptions {
    name: string;
    stage: GunCheckStage;
    line: string;
}

/** A stand check of the play check. It lets any hold on the hour go
 *  first, since the check sets its own hour and Clear runs the clock
 *  again; a page that drops clears what it stood. */
function createStandCheckAction({
    name,
    stage,
    line,
}: StandCheckActionOptions): PlaytestAction {
    return {
        name,
        run: async (context) => {
            await requireLanded(
                context.send(core.commands.releaseTimeOfDay, {}),
            );
            await requireLanded(
                context.send(arms.commands.standCheck, { stage }),
            );
            return line;
        },
    };
}

/** "Home: <depth> spark": gives the sender's group the spark, so a bell
 *  from level 3 calls a rise. */
function createSparkAction(spark: Spark, noun: string): PlaytestAction {
    return createCommandAction({
        name: `Home: ${noun} spark`,
        handle: playtest.commands.grantSpark,
        payload: { spark },
        line: `Your group holds ${noun} spark.`,
    });
}

/** "Place: <noun>": stands the character there and says `line`. */
function createPlaceAction(
    place: PlaytestPlace,
    noun: string,
    line: string,
): PlaytestAction {
    return createCommandAction({
        name: `Place: ${noun}`,
        handle: playtest.commands.teleportTo,
        payload: { place },
        line,
    });
}

/** What `createCreatureAction` takes. */
interface CreatureActionOptions {
    name: string;
    creature: PlaytestCreature;
    distance: number;
    count?: number;
    isRing?: boolean;
    line: string;
}

/** "Creature: <name>": spawns the room's ordinary creature of the kind,
 *  hunting, singly, side by side ahead, or round the character. */
function createCreatureAction({
    name,
    creature,
    distance,
    count = 1,
    isRing = false,
    line,
}: CreatureActionOptions): PlaytestAction {
    return createCommandAction({
        name: `Creature: ${name}`,
        handle: playtest.commands.spawnCreature,
        payload: { creature, distance, count, isRing },
        line,
    });
}

/** "Home: level <n>", or one level up where `level` is 0: the game's own
 *  rise, a held rising night at a time. */
function createLevelAction(level: number): PlaytestAction {
    return {
        name: level === 0 ? "Home: one level up" : `Home: level ${level}`,
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.raiseHome, { level }),
            );
            return `Your group's home stands at level ${value.level}, its tank full.`;
        },
    };
}

/** "Home: plant here, with a chest": plants the home 3 m ahead through the
 *  game's plant rule, then stands a chest in its light as a home saved
 *  with one holds it, since a new home's level 1 opens no chest. */
const plantHomeAction: PlaytestAction = {
    name: "Home: plant here, with a chest",
    run: async (context) => {
        const planted = await context.send(playtest.commands.plantHome, {});
        if (planted.status === CommandStatus.Refused)
            throw new Error(
                `${(plantRefusalLines as Partial<Record<string, string>>)[planted.reason] ?? refusalLines[planted.reason] ?? `Refused: ${planted.reason}`}.`,
            );
        if (planted.status !== CommandStatus.Accepted)
            throw new Error("The game did not answer: send it again.");
        return `Your home stands 3 m ahead, its tank full, ${readChestOutcomeLine(planted.value.chest)}.`;
    },
};

/** "Home: a furnished cabin": raises the home to level 3 where it stands
 *  lower and places a cabin of two blocks east of its lantern, its door,
 *  window, roof deck, ramp, chest and kiln, for a look at what a night's
 *  sweep does to a home. */
const furnishHomeAction: PlaytestAction = {
    name: "Home: a furnished cabin",
    run: async (context) => {
        const { value } = await requireLanded(
            context.send(playtest.commands.furnishHome, {}),
        );
        return value.placed === value.asked
            ? `A cabin of ${value.placed} pieces stands east of your lantern.`
            : `${value.placed} of the cabin's ${value.asked} pieces stand east of your lantern; the rest were refused.`;
    },
};

/** "Home: take down a piece": picks one removable piece of the sender's
 *  home, a door aside, and sends the real player `building.commands.remove`,
 *  returning the piece's name and full refund line. */
const takeDownPieceAction: PlaytestAction = {
    name: "Home: take down a piece",
    run: async (context) => {
        const { value } = await requireLanded(
            context.send(playtest.commands.pickTakeDownPiece, {}),
        );
        if (!value.piece)
            throw new Error(refusalLines[PlaytestRefusal.NoRemovablePiece]);
        const removed = await context.send(building.commands.remove, {
            piece: value.piece,
            store: false,
        });
        if (removed.status === CommandStatus.Refused)
            throw new Error(
                readHomeRefusalLine({
                    refusal: removed.reason,
                    detail: removed.detail,
                }),
            );
        if (removed.status !== CommandStatus.Accepted)
            throw new Error("The game did not answer: send it again.");
        const cost: Cost = {
            ...(value.wood > 0 && { [HomeMaterial.Wood]: value.wood }),
            ...(value.iron > 0 && { [HomeMaterial.Iron]: value.iron }),
            ...(value.blackwood > 0 && {
                [HomeMaterial.Blackwood]: value.blackwood,
            }),
        };
        const refundLine = formatRefundLine(cost);
        const name = pieceRows[value.kind].displayName;
        return refundLine
            ? `Took down ${name} (${refundLine}).`
            : `Took down ${name}.`;
    },
};

/** The words each roof home's action names it by. */
const roofHomeNames: Readonly<Record<RoofHome, string>> = {
    [RoofHome.Gables]: "an 8 m home under gable roofs",
    [RoofHome.Slopes]: "an 8 m home under two slopes",
    [RoofHome.Porch]: "a cabin with a porch",
    [RoofHome.TwoStorey]: "two storeys with a lean-to",
    [RoofHome.Box1x1]: "a 1 by 1 walled box",
    [RoofHome.Box3x1]: "a 3 by 1 walled box",
    [RoofHome.Box3x3]: "a 3 by 3 walled box",
};

/** "Home: roofs, <home>": raises the home to its light's widest where it
 *  stands lower and stands one of the homes a roof is judged on east of
 *  its lantern, for a look at which roofs read. */
function createRoofHomeAction(home: RoofHome): PlaytestAction {
    return {
        name: `Home: roofs, ${roofHomeNames[home]}`,
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.standRoofHome, { home }),
            );
            return value.placed === value.asked
                ? `${value.placed} pieces stand east of your lantern.`
                : `${value.placed} of the home's ${value.asked} pieces stand east of your lantern; the rest were refused.`;
        },
    };
}
/** "Home: a big home, <count> pieces": raises the home to its light's
 *  widest where it stands lower and stands a home of that many pieces
 *  round its lantern, storeys of floors and walls under a deck with a
 *  chest and a kiln, for a look at what a night's sweep does to a large
 *  base. */
function createBigHomeAction(count: number): PlaytestAction {
    return {
        name: `Home: a big home, ${count} pieces`,
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.standBigHome, { count }),
            );
            return value.holds >= value.asked
                ? `Your home holds ${value.holds} pieces round its lantern.`
                : `${value.holds} of the ${value.asked} pieces stand round your lantern; the rest were refused.`;
        },
    };
}

/** "Night: ring the bell now": rings the home's bell through the game's
 *  siege start, first holding the hour at the nightfall where the bell's
 *  window is shut, so the night's first wave comes in its usual lead. */
const ringNowAction: PlaytestAction = {
    name: "Night: ring the bell now",
    run: async (context) => {
        let rung = await context.send(playtest.commands.ringNow, {});
        if (
            rung.status === CommandStatus.Refused &&
            rung.reason === PlaytestRefusal.BellShut
        ) {
            await requireLanded(
                context.send(core.commands.holdTimeOfDay, {
                    hour: nightPhases[NightPhase.Night],
                    running: true,
                }),
            );
            rung = await context.send(playtest.commands.ringNow, {});
        }
        await requireLanded(Promise.resolve(rung));
        return `Your home's bell is rung for a ward night at the nightfall: the first wave comes after the bell's lead.`;
    },
};

/** What a first hour's reset removed, as its line says it. */
function formatRemoved({ hadHome, pieces, hadGroup }: FirstHourRemoved) {
    const parts = [
        ...(hadHome ? ["your home"] : []),
        ...(pieces > 0
            ? [`${pieces} ${pieces === 1 ? "piece" : "pieces"}`]
            : []),
        ...(hadGroup ? ["your group"] : []),
    ];
    const taken = parts.length > 0 ? `took ${parts.join(", ")} and ` : "";
    return `${taken}set your bag back to the starting kit`;
}

/** "State: the first hour from the start", card 1, or "State: the first
 *  hour at card <n>": the reset, then the cards before it built through
 *  the game's own rules. */
function createFirstHourAction(card: number): PlaytestAction {
    return {
        name:
            card === 1
                ? "State: the first hour from the start"
                : `State: the first hour at card ${card}`,
        run: async (context) => {
            const stood = await context.send(playtest.commands.firstHour, {
                card,
            });
            if (stood.status === CommandStatus.Refused) {
                const plantLine = (
                    plantRefusalLines as Partial<Record<string, string>>
                )[stood.reason];
                throw new Error(
                    plantLine
                        ? `${plantLine}.`
                        : (refusalLines[stood.reason] ??
                              `Refused: ${stood.reason}.`),
                );
            }
            if (stood.status !== CommandStatus.Accepted)
                throw new Error("The game did not answer: send it again.");
            const where = (reached: number) =>
                reached === 1
                    ? "the start of the first hour"
                    : `card ${reached}, ${firstHourCardNames[reached - 1]}`;
            const { stoppedAtCard, stoppedStep, stoppedBy } = stood.value;
            //  A step after the reset that a rule refused: said with what
            //  the reset did, never as the card asked.
            if (stoppedAtCard > 0) {
                const why =
                    (plantRefusalLines as Partial<Record<string, string>>)[
                        stoppedBy
                    ] ??
                    (buildRefusalLines as Partial<Record<string, string>>)[
                        stoppedBy
                    ] ??
                    stoppedBy;
                const stepName =
                    stoppedStep === FirstHourStopStep.Plant
                        ? "planting the home"
                        : "placing the first build";
                throw new Error(
                    `The reset ${formatRemoved(stood.value)}, and you stand at ${where(stoppedAtCard)}. Card ${card} stopped at ${stepName}: ${why}. ${readStopAdvice(stoppedBy)}`,
                );
            }
            return `The reset ${formatRemoved(stood.value)}. You stand at ${card === 1 ? "the spawn, " : ""}${where(card)}.`;
        },
    };
}

/** What a creator does after a reset stopped on `stoppedBy`: open ground
 *  for a rule of the land, and pieces taken down for a full valley, which
 *  no other ground frees. */
export function readStopAdvice(stoppedBy: string): string {
    return stoppedBy === CommandRefusal.WorldFull
        ? "The valley holds its most pieces: take some down, then press again."
        : "Press again from open ground to finish it.";
}

/** "State: ready for night <n>": the first hour's reset, then a home at
 *  level n minus 1 with a chest, the level's guns and rounds, the rise's
 *  stake and full health, through the game's own rules. The player rings
 *  it from the lantern's window at any hour, since every bell brings its own dusk. */
function createReadyNightAction(night: number): PlaytestAction {
    return {
        name: `State: ready for night ${night}`,
        run: async (context) => {
            const stood = await context.send(playtest.commands.readyNight, {
                night,
            });
            if (stood.status === CommandStatus.Refused) {
                const plantLine = (
                    plantRefusalLines as Partial<Record<string, string>>
                )[stood.reason];
                throw new Error(
                    plantLine
                        ? `${plantLine}.`
                        : (refusalLines[stood.reason] ??
                              `Refused: ${stood.reason}.`),
                );
            }
            if (stood.status !== CommandStatus.Accepted)
                throw new Error("The game did not answer: send it again.");
            if (stood.value.stoppedAtCard > 0)
                throw new Error(
                    `The reset ${formatRemoved(stood.value)}, but the home could not stand: ${stood.value.stoppedBy}. ${readStopAdvice(stood.value.stoppedBy)}`,
                );
            return `Your home stands at level ${night - 1} with the pieces its level opens, your guns loaded and your health full. Open the lantern with E and hold Start the night for the night to level ${night}.`;
        },
    };
}

/** "Night: help a neighbour's night": a neighbour's home stands beside the
 *  creator with its night rung and the creator enrolled on it as a helper,
 *  first holding the hour at the nightfall where the bell's window is
 *  shut. */
const helpNightAction: PlaytestAction = {
    name: "Night: help a neighbour's night",
    run: async (context) => {
        let helped = await context.send(playtest.commands.helpNight, {});
        if (
            helped.status === CommandStatus.Refused &&
            helped.reason === PlaytestRefusal.BellShut
        ) {
            await requireLanded(
                context.send(core.commands.holdTimeOfDay, {
                    hour: nightPhases[NightPhase.Night],
                    running: true,
                }),
            );
            helped = await context.send(playtest.commands.helpNight, {});
        }
        const { value } = await requireLanded(Promise.resolve(helped));
        return `You stand at a neighbour's home, its night rung, and help it: your fire is held to level ${value.level}, and its first wave comes when the bell's lead runs out.`;
    },
};

/** Metres ahead "Home: a neighbour's home ahead" stands it: an aim a few
 *  metres ahead lands about 45 m from its post, where two lands leave less
 *  than the woods the planting rule keeps and their rings do not touch. */
const neighbourAhead = 50;

/** "Home: a neighbour's home ahead": another group's home stands 50 m
 *  ahead with no night rung, to see what the plant tool shows beside it. */
const standNeighbourAction: PlaytestAction = {
    name: "Home: a neighbour's home ahead",
    run: async (context) => {
        await requireLanded(
            context.send(playtest.commands.standNeighbour, {
                metres: neighbourAhead,
            }),
        );
        return `A neighbour's home stands ${neighbourAhead} m ahead.`;
    },
};

/** "Home: take the neighbour's home away": the neighbour's home goes off
 *  the map, with no packed lantern left. */
const clearNeighbourAction: PlaytestAction = {
    name: "Home: take the neighbour's home away",
    run: async (context) => {
        const { value } = await requireLanded(
            context.send(playtest.commands.clearNeighbour, {}),
        );
        return value.wasStanding
            ? "The neighbour's home is gone."
            : "No neighbour's home stood.";
    },
};

/** "Night: <name>": steps the night under way at the home. */
function createNightStepAction(
    name: string,
    step: PlaytestNightStep,
    line: (wave: number, waves: number) => string,
): PlaytestAction {
    return {
        name: `Night: ${name}`,
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.stepNight, { step }),
            );
            return line(value.wave, value.waves);
        },
    };
}

/** Sends `stepNight` with `step`, once more where the night just rung
 *  has not stood yet: the siege start brings it up a step after the
 *  bell. */
async function sendNightStep(
    context: Parameters<PlaytestAction["run"]>[0],
    step: PlaytestNightStep,
) {
    const sent = await context.send(playtest.commands.stepNight, { step });
    return sent.status === CommandStatus.Refused &&
        sent.reason === PlaytestRefusal.NoNight
        ? context.send(playtest.commands.stepNight, { step })
        : sent;
}

/** "Night: the result card, <end>": ends the night under way at the home,
 *  or one rung for it with its first wave open, so its result card shows
 *  and waits for Space. */
function createResultCardAction(
    end: string,
    step: PlaytestNightStep,
    line: string,
): PlaytestAction {
    return {
        name: `Night: the result card, ${end}`,
        run: async (context) => {
            const ended = await context.send(playtest.commands.stepNight, {
                step,
            });
            if (
                ended.status === CommandStatus.Refused &&
                ended.reason === PlaytestRefusal.NoNight
            ) {
                await ringNowAction.run(context);
                await requireLanded(
                    sendNightStep(context, PlaytestNightStep.NextWave),
                );
                await requireLanded(sendNightStep(context, step));
            } else await requireLanded(Promise.resolve(ended));
            return line;
        },
    };
}

/** "Night: <name>": steps the Pine's event. */
function createPineAction(
    name: string,
    step: PlaytestPineStep,
    line: string,
): PlaytestAction {
    return createCommandAction({
        name: `Night: ${name}`,
        handle: playtest.commands.stepPine,
        payload: { step },
        line,
    });
}

/** "<group>: <name>": fills a board for the sender, the Pine's or a home
 *  night's. */
function createBoardAction(
    name: string,
    board: PlaytestBoard,
    line: string,
): PlaytestAction {
    return createCommandAction({
        name,
        handle: playtest.commands.showBoard,
        payload: { board, standIns: playtestStandIns },
        line,
    });
}

/** Each action under the group its name's prefix names, such as Place
 *  for "Place: the spawn". Its full name, which the refusal lines and
 *  `spawnite play action` use, stays as it was. */
function groupByPrefix(actions: PlaytestAction[]): PlaytestAction[] {
    return actions.map((action) => {
        const parts = /^([^:]+): (.+)$/.exec(action.name);
        return parts ? { ...action, group: parts[1], name: parts[2] } : action;
    });
}

/** In the order the Play tools draw them, each group under its heading:
 *  places, the hour, outfits, creatures, the home, the night, gifts, the stand
 *  checks, the character's state and the page's hitches. */
/** Seconds into the night the Hour: night preset holds: the sun most of
 *  the way to the 12.8 degrees under where the night is whole, with 30 s
 *  of the bell's window left. */
const nightLookSeconds = 90;

/** The hours the Hour: dusk and Hour: night presets hold, each where its
 *  phase looks like itself. A phase's start looks like the one before it:
 *  the dusk opens on the day's low sun, 2.2 degrees up, and the night on
 *  the sunset, its afterglow running 120 s on. So the dusk holds its
 *  middle, the sun setting, and the night holds 90 s in. */
const lookHours = {
    dusk: readCycleHour(
        readCycleSecond(nightPhases[NightPhase.Dusk]) + duskSeconds / 2,
    ),
    night: readCycleHour(
        readCycleSecond(nightPhases[NightPhase.Night]) + nightLookSeconds,
    ),
};

export const playtestActions = groupByPrefix([
    createPlaceAction(
        PlaytestPlace.Spawn,
        "the spawn",
        "Your character stands at the spawn.",
    ),
    createPlaceAction(
        PlaytestPlace.HomeChest,
        "the home chest",
        "Your character stands in front of your group's home chest.",
    ),
    createPlaceAction(
        PlaytestPlace.HomeLantern,
        "the home lantern",
        "Your character stands at your home lantern: its key opens the window.",
    ),
    createPlaceAction(
        PlaytestPlace.PineChest,
        "the Pine chest",
        "Your character stands in front of the Pine chest.",
    ),
    createPlaceAction(
        PlaytestPlace.PinePlaza,
        "the Pine's plaza",
        "Your character stands in the Pine's plaza, 2 m before the bell's post, in its reach.",
    ),
    createCommandAction({
        name: "Place: join as a newcomer during the Pine's event",
        handle: playtest.commands.stepPine,
        payload: { step: PlaytestPineStep.Newcomer },
        line: "Your character stands at the spawn, outside the event's dark, where a newcomer who joins during its event stands. The HUD offers the fight or the plot to a player in no group.",
    }),
    createPlaceAction(
        PlaytestPlace.DeepLineOutside,
        "the Deep's line, outside",
        "Your character stands on the south-east road 20 m before the Deep's line, facing out.",
    ),
    createPlaceAction(
        PlaytestPlace.DeepLineInside,
        "the Deep's line, inside",
        "Your character stands on the south-east road 15 m past the Deep's line, facing out.",
    ),
    createPlaceAction(
        PlaytestPlace.FirstBand,
        "depth 1",
        "Your character stands in depth 1, facing the Pine.",
    ),
    createPlaceAction(
        PlaytestPlace.SecondBand,
        "depth 2",
        "Your character stands in depth 2, facing the Pine.",
    ),
    createPlaceAction(
        PlaytestPlace.ThirdBand,
        "depth 3",
        "Your character stands in depth 3, facing the Pine.",
    ),
    createPlaceAction(
        PlaytestPlace.RoadPost,
        "the south-east road post",
        "Your character stands in the south-east road post's light, facing it.",
    ),
    createPlaceAction(
        PlaytestPlace.NorthWestPost,
        "the north-west road post",
        "Your character stands in the north-west road post's light, facing it. Its road leads into the PvP zone.",
    ),
    createPlaceAction(
        PlaytestPlace.FirstCamp,
        "the first camp",
        "Your character stands outside the first camp, facing its yard.",
    ),
    createPlaceAction(
        PlaytestPlace.WatchpostGate,
        "the watchpost's gate",
        "Your character stands outside the watchpost's gate, facing its yard.",
    ),
    createPlaceAction(
        PlaytestPlace.BandOneFort,
        "the depth-1 fort",
        "Your character stands outside the depth-1 fort's gate, facing its yard and its guardian.",
    ),
    createPlaceAction(
        PlaytestPlace.BandThreeFort,
        "a depth-3 fort",
        "Your character stands outside the east watch fort's gate, a depth-3 fort, facing its yard and its guardian.",
    ),
    createPlaceAction(
        PlaytestPlace.ZoneFort,
        "the PvP zone's fort",
        "Your character stands outside the PvP zone's watch fort's gate, facing its yard and its guardian.",
    ),
    createPlaceAction(
        PlaytestPlace.Heart,
        "the heart",
        "Your character stands outside the heart's open yard, facing its stump's hollow and its guardian.",
    ),
    createPlaceAction(
        PlaytestPlace.WorldEdge,
        "the world's edge",
        "Your character stands 10 m before the dark at the world's edge, facing out: walk on into it.",
    ),
    createPlaceAction(
        PlaytestPlace.SulfurWorking,
        "a sulfur working",
        "Your character stands outside depth 1's sulfur working, facing its yard.",
    ),
    createPlaceAction(
        PlaytestPlace.PvpCache,
        "the PvP zone's cache",
        "Your character stands beside the PvP zone's cache, facing it.",
    ),
    createPlaceAction(
        PlaytestPlace.HomeGround,
        "open ground for a home",
        "Your character stands 3 m before open ground a home may take, facing it: Home: plant here, with a chest plants there.",
    ),
    createPlaceAction(
        PlaytestPlace.DeepNode,
        "the nearest Deep node",
        "Your character stands within reach of the nearest gathering node past the line, facing it, so the first stroke lands with no step.",
    ),
    createPlaceAction(
        PlaytestPlace.Blackwood,
        "the nearest blackwood",
        "Your character stands within reach of the nearest standing blackwood, facing it: a thick glossy black trunk with embers round its foot.",
    ),
    createPlaceAction(
        PlaytestPlace.Heartwood,
        "the nearest heartwood",
        "Your character stands within reach of the nearest standing heartwood, facing it: a thick pale trunk with red veins rising from its roots.",
    ),
    createPlaceAction(
        PlaytestPlace.RichTree,
        "the nearest rich tree",
        "Your character stands within reach of the nearest whole rich tree, facing it, so the first stroke lands with no step: it pays three times a plain tree's yield, and each stroke's gain line shows the larger take.",
    ),
    createPlaceAction(
        PlaytestPlace.OreRock,
        "the nearest ore rock",
        "Your character stands 3 m before the nearest ore rock with health left, facing it, to walk into it and mine it.",
    ),
    createPlaceAction(
        PlaytestPlace.SulfurVein,
        "the nearest sulfur vein",
        "Your character stands 3 m before the nearest sulfur vein with health left, facing it, to walk into it and mine it.",
    ),
    createPlaceAction(
        PlaytestPlace.RichNode,
        "the nearest rich node",
        "Your character faces the nearest whole rich node within reach. Its base yield is three times a plain node's. When some of the pay fits in the bag, the gain line shows how much went in.",
    ),
    createCommandAction({
        name: "Hour: dawn",
        handle: core.commands.holdTimeOfDay,
        payload: { hour: nightPhases[NightPhase.Dawn], running: true },
        line: "The clock runs from dawn.",
    }),
    createCommandAction({
        name: "Hour: day",
        handle: core.commands.holdTimeOfDay,
        payload: { hour: nightPhases[NightPhase.Day], running: true },
        line: "The clock runs from day.",
    }),
    createCommandAction({
        name: "Hour: dusk",
        handle: core.commands.holdTimeOfDay,
        payload: { hour: lookHours.dusk, running: true },
        line: "The clock runs from the dusk's middle, the sun setting.",
    }),
    createCommandAction({
        name: "Hour: night",
        handle: core.commands.holdTimeOfDay,
        payload: { hour: lookHours.night, running: true },
        line: "The clock runs from 90 s into the night, with most of the sunset's afterglow gone and the bell still open.",
    }),
    createCommandAction({
        name: "Hour: the game's clock",
        handle: core.commands.releaseTimeOfDay,
        payload: {},
        line: "The game's clock is running again.",
    }),
    createCommandAction({
        name: "Outfit: wear the Pine Warden",
        handle: outfits.commands.tryOn,
        payload: { outfit: TryOnOutfit.PineWarden },
        line: "Your character wears the Pine Warden, for this play check only: nothing is bought or owned, and every page draws it.",
    }),
    createCommandAction({
        name: "Outfit: wear the Trapper",
        handle: outfits.commands.tryOn,
        payload: { outfit: TryOnOutfit.Trapper },
        line: "Your character wears the Trapper, for this play check only: nothing is bought or owned, and every page draws it.",
    }),
    createCommandAction({
        name: "Outfit: the default",
        handle: outfits.commands.tryOn,
        payload: { outfit: TryOnOutfit.Own },
        line: "Your character wears what you wear again: the default coat and pack unless you put on an outfit you own.",
    }),
    createCreatureAction({
        name: "a common Ashen at 3 m",
        creature: PlaytestCreature.CommonAshen,
        distance: 3,
        line: "A common Ashen stands 3 m ahead.",
    }),
    createCreatureAction({
        name: "a common Ashen at 8 m",
        creature: PlaytestCreature.CommonAshen,
        distance: 8,
        line: "A common Ashen stands 8 m ahead.",
    }),
    createCreatureAction({
        name: "a common Ashen at 25 m",
        creature: PlaytestCreature.CommonAshen,
        distance: 25,
        line: "A common Ashen stands 25 m ahead.",
    }),
    createCreatureAction({
        name: "four common Ashen at 8 m",
        creature: PlaytestCreature.CommonAshen,
        distance: 8,
        count: 4,
        line: "Four common Ashen stand side by side 8 m ahead.",
    }),
    createCreatureAction({
        name: "four common Ashen at 25 m",
        creature: PlaytestCreature.CommonAshen,
        distance: 25,
        count: 4,
        line: "Four common Ashen stand side by side 25 m ahead.",
    }),
    createCreatureAction({
        name: "a thrower at 20 m",
        creature: PlaytestCreature.Thrower,
        distance: 20,
        line: "A thrower stands 20 m ahead.",
    }),
    createCreatureAction({
        name: "a heavy at 20 m",
        creature: PlaytestCreature.Heavy,
        distance: 20,
        line: "A heavy stands 20 m ahead.",
    }),
    createCreatureAction({
        name: "a guardian at 20 m",
        creature: PlaytestCreature.Guardian,
        distance: 20,
        line: "A guardian stands 20 m ahead, at depth 1's health for one player.",
    }),
    createCreatureAction({
        name: "a siege's crowd round me",
        creature: PlaytestCreature.CommonAshen,
        distance: 7,
        count: 12,
        isRing: true,
        line: "Twelve common Ashen stand in a ring 7 m round you.",
    }),
    {
        name: "Creature: clear all near me",
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.clearCreatures, {}),
            );
            return `${value.count} creatures within 100 m are gone; the Deep stands its own again out of sight, and a landmark its guards.`;
        },
    },
    {
        name: "Site: strike the nearest guard",
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.strikeGuard, { clear: false }),
            );
            return `Your strike of 1 landed on a site's guard ${Math.round(value.metres)} m away, as your own blow: the site is in a fight.`;
        },
    },
    {
        name: "Site: clear the nearest guarded site",
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.strikeGuard, { clear: true }),
            );
            return `Every guard of the site whose guard stood ${Math.round(value.metres)} m away fell to your blows: the site is cleared to your credit. A camp stands its chest now, and a fort stands its chest at its guardian's fall.`;
        },
    },
    {
        name: "Creature: strike the nearest siege creature",
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.strikeCreature, {}),
            );
            return `Your strike landed on the siege's creature ${Math.round(value.metres)} m away, as a shot's hit lands: the night counts you active in its wave.`;
        },
    },
    plantHomeAction,
    furnishHomeAction,
    takeDownPieceAction,
    ...bigHomeCounts.map(createBigHomeAction),
    ...Object.values(RoofHome).map(createRoofHomeAction),
    createLevelAction(0),
    createLevelAction(3),
    createLevelAction(4),
    createLevelAction(6),
    createLevelAction(7),
    createCommandAction({
        name: "Home: tank full",
        handle: playtest.commands.setFuel,
        payload: { fuel: PlaytestFuel.Full },
        line: "Your home's tank is full.",
    }),
    createCommandAction({
        name: "Home: tank at the first warning",
        handle: playtest.commands.setFuel,
        payload: { fuel: PlaytestFuel.Quarter },
        line: "Your home's tank stands just under a quarter.",
    }),
    createCommandAction({
        name: "Home: tank at the second warning",
        handle: playtest.commands.setFuel,
        payload: { fuel: PlaytestFuel.Last },
        line: "Your home's tank stands just under 12 h, or a quarter below level 4.",
    }),
    createCommandAction({
        name: "Home: tank dry",
        handle: playtest.commands.setFuel,
        payload: { fuel: PlaytestFuel.Dry },
        line: "Your home's tank is dry.",
    }),
    createSparkAction(Spark.BandOne, "a depth-1"),
    createSparkAction(Spark.BandTwo, "a depth-2"),
    createSparkAction(Spark.BandThree, "a depth-3"),
    createSparkAction(Spark.BandFour, "a depth-4"),
    createSparkAction(Spark.Any, "a Pine"),
    ringNowAction,
    helpNightAction,
    standNeighbourAction,
    clearNeighbourAction,
    createNightStepAction(
        "next wave now",
        PlaytestNightStep.NextWave,
        (wave, waves) =>
            waves > 0
                ? `Wave ${wave + 1} of ${waves} comes now.`
                : "The first wave comes now.",
    ),
    createNightStepAction(
        "show the wave's timer now",
        PlaytestNightStep.ShowTimer,
        (wave, waves) =>
            `Wave ${wave} of ${waves} now ends in 2:05: its countdown shows in 5 s, and the night is lost half a second past 0:00 unless the wave is cleared.`,
    ),
    createNightStepAction(
        "hold the night now",
        PlaytestNightStep.Hold,
        () =>
            "The night is held: it pays as a held night does, and a rising night raises the home.",
    ),
    createNightStepAction(
        "end the night unfinished",
        PlaytestNightStep.EndUnfinished,
        () =>
            "The night ends unfinished, as at a dawn's retreat: half the pot, the stake back.",
    ),
    createNightStepAction(
        "lose the night now",
        PlaytestNightStep.Lose,
        () =>
            "The night is lost, as when the creatures drain the flame: the pot lost, a tenth of the stake kept and the rest back, and from the night to level 4 the bell rests.",
    ),
    createResultCardAction(
        "held",
        PlaytestNightStep.Hold,
        "The night ends held and opens its result. Continue closes it, and G opens it again.",
    ),
    createResultCardAction(
        "lost",
        PlaytestNightStep.LoseToRunners,
        "The night ends lost to the flame, with the runners named as its cause: its card waits for Space, over the cold world.",
    ),
    ...[8, 10].map((places) => {
        const [second, third, fourth] = [2, 3, 4].map((level) =>
            readNightAliveCap(level, 1, { soloAlive: places }),
        );
        return createCommandAction({
            name: `Night: solo cap ${places}, levels 2 to 4 hold ${second}, ${third} and ${fourth}`,
            handle: playtest.commands.soloAlive,
            payload: { places },
            line: `A solo home night holds ${places} creatures alive at once from its next wave${places === 8 ? ", as the game ships" : ""}, and the nights to levels 2, 3 and 4 hold ${second}, ${third} and ${fourth}.`,
        });
    }),
    createCommandAction({
        name: "Night: room's bound full",
        handle: playtest.commands.fillBound,
        payload: { isFull: true },
        line: "A stand-in night holds every place under the room's bound. Start a home's night to see it wait.",
    }),
    createCommandAction({
        name: "Night: room's bound free",
        handle: playtest.commands.fillBound,
        payload: { isFull: false },
        line: "The stand-in night's places are free.",
    }),
    createPineAction(
        "ring the Pine's bell now",
        PlaytestPineStep.Ring,
        "The Pine's bell is rung past its rests. The world gathers for 8 game minutes, then the first wave opens.",
    ),
    createPineAction(
        "finish the Pine's gather",
        PlaytestPineStep.FirstWave,
        "The Pine's gather ends now, and its first wave opens on the next step.",
    ),
    createPineAction(
        "the Pine's first wave now",
        PlaytestPineStep.ForceFirstWave,
        "The Pine's first wave opens now for the defenders in the plaza.",
    ),
    createPineAction(
        "the Pine's second wave now",
        PlaytestPineStep.SecondWave,
        "The Pine's second wave opens now for the active defenders.",
    ),
    createPineAction(
        "the Pine's third wave now",
        PlaytestPineStep.ThirdWave,
        "The Pine's third wave opens now for the active defenders.",
    ),
    createPineAction(
        "the Pine's boss now",
        PlaytestPineStep.Boss,
        "The third wave is cleared. The Warden starts to rise at the tree for the last round.",
    ),
    createPineAction(
        "the Pine's boss at its next kneel",
        PlaytestPineStep.BossKneel,
        "The Warden kneels now, through the wave that runs or the next, and strikes nothing until that wave is held.",
    ),
    createPineAction(
        "the Pine's event held now",
        PlaytestPineStep.Hold,
        "The Pine's event ends held, and its bell rests 120 minutes.",
    ),
    createPineAction(
        "the Pine's event lost now",
        PlaytestPineStep.Lose,
        "The Pine's event ends lost, and its bell rests 30 minutes.",
    ),
    createBoardAction(
        "Night: the Pine's results, a win",
        PlaytestBoard.PineWin,
        "The Pine's event ends held at once: the board fills with the room's players and seven stand-ins, and pays.",
    ),
    createBoardAction(
        "Night: the Pine's results, a loss",
        PlaytestBoard.PineLoss,
        "The Pine's event ends lost after two waves: the board fills with the room's players and seven stand-ins, and pays a loss's share.",
    ),
    createPineAction(
        "bleed out at the Pine",
        PlaytestPineStep.BleedOut,
        "You fall 30 m from the Pine, inside the fight. Give up or wait out the 180 s bleed-out. Ten seconds later, you rise at the Pine with 50 health and your bag.",
    ),
    createGiftAction({
        gift: PlaytestGift.Revolver,
        noun: "revolver",
        roundsNoun: "crafted revolver rounds",
    }),
    createGiftAction({
        gift: PlaytestGift.DoubleActionRevolver,
        noun: "double-action revolver",
        roundsNoun: "crafted revolver rounds",
    }),
    createGiftAction({
        gift: PlaytestGift.BlackwoodRevolver,
        noun: "blackwood revolver",
        roundsNoun: "crafted revolver rounds",
    }),
    createGiftAction({
        gift: PlaytestGift.HeartwoodRevolver,
        noun: "heartwood revolver",
        roundsNoun: "crafted revolver rounds",
    }),
    createGiftAction({
        gift: PlaytestGift.Rifle,
        noun: "rifle",
        roundsNoun: "crafted rifle rounds",
    }),
    createGiftAction({
        gift: PlaytestGift.SingleShotRifle,
        noun: "first rifle",
        roundsNoun: "crafted rifle rounds",
    }),
    createGiftAction({
        gift: PlaytestGift.RifledSingleShot,
        noun: "straight-pull rifle",
        roundsNoun: "crafted rifle rounds",
    }),
    createGiftAction({
        gift: PlaytestGift.HeartwoodRifle,
        noun: "heartwood rifle",
        roundsNoun: "crafted rifle rounds",
    }),
    createGiftAction({ gift: PlaytestGift.Hatchet, noun: "hatchet" }),
    createGiftAction({ gift: PlaytestGift.Pick, noun: "pick" }),
    createGiftAction({
        gift: PlaytestGift.SecondTools,
        name: "the second axe and pick",
        noun: "blackwood axe and the blackwood pick",
        isPlural: true,
    }),
    createGiftAction({
        gift: PlaytestGift.ThirdTools,
        name: "the third axe and pick",
        noun: "heartwood axe and the heartwood pick",
        isPlural: true,
    }),
    createGiftAction({
        gift: PlaytestGift.Wood,
        name: "a stack of wood",
        noun: "whole stack of wood",
    }),
    {
        name: "Give: a builder's load",
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.giveLoad, {}),
            );
            return value.isWhole
                ? `Your bag holds ${readAmountWords({ ...builderLoad, [Material.Ember]: builderHaul })} to bank.`
                : "Your bag took only part of the builder's load: make room and press it again.";
        },
    },
    {
        name: "Give: heals",
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.giveHeals, {}),
            );
            return value.isWhole
                ? "Added 5 bandages and 3 tonics to your bag. Press Q to take one in hand, then hold the left mouse button."
                : "Your bag took only part of the heals: make room and press it again.";
        },
    },
    {
        name: "Give: the next rise's materials",
        run: async (context) => {
            const { value } = await requireLanded(
                context.send(playtest.commands.giveRiseCost, {}),
            );
            return value.isWhole
                ? "Your bag holds the materials of your group's next rise."
                : "Your bag took only part of the next rise's materials: make room and press it again.";
        },
    },
    createStandCheckAction({
        name: "Stand check: start rim",
        stage: GunCheckStage.StartRim,
        line: "The start rim stand check is ready.",
    }),
    createStandCheckAction({
        name: "Stand check: revolver rim",
        stage: GunCheckStage.RevolverRim,
        line: "The revolver rim stand check is ready.",
    }),
    createStandCheckAction({
        name: "Stand check: rifle range",
        stage: GunCheckStage.RifleRange,
        line: "The rifle range stand check is ready.",
    }),
    createStandCheckAction({
        name: "Stand check: night rim",
        stage: GunCheckStage.NightRim,
        line: "The night rim stand check is ready.",
    }),
    createStandCheckAction({
        name: "Stand check: common Ashen strike",
        stage: GunCheckStage.ShadeStrike,
        line: "The common Ashen strike stand check is ready.",
    }),
    createStandCheckAction({
        name: "Stand check: clear",
        stage: GunCheckStage.Clear,
        line: "The stand-ins are cleared and the clock is running.",
    }),
    createCommandAction({
        name: "Shooter: a keeper bot beside me",
        handle: playtest.commands.keeperBot,
        payload: { act: PlaytestKeeperBotAct.Stand },
        line: "A keeper bot stands 3 m to your right with the start revolver drawn. It aims on a press and does not fire.",
    }),
    createCommandAction({
        name: "Shooter: aim",
        handle: playtest.commands.keeperBot,
        payload: { act: PlaytestKeeperBotAct.Aim },
        line: "The keeper bot raises its revolver.",
    }),
    createCommandAction({
        name: "Shooter: lower",
        handle: playtest.commands.keeperBot,
        payload: { act: PlaytestKeeperBotAct.Lower },
        line: "The keeper bot lowers its revolver.",
    }),
    createCommandAction({
        name: "Shooter: dismiss",
        handle: playtest.commands.keeperBot,
        payload: { act: PlaytestKeeperBotAct.Dismiss },
        line: "The keeper bot has left the room.",
    }),
    ...(
        [
            [PlaytestKeeperBotAct.KnockedOutAhead, "20 m ahead", "in sight"],
            [
                PlaytestKeeperBotAct.KnockedOutFar,
                "90 m ahead",
                "past the page's 60 m reach",
            ],
            [
                PlaytestKeeperBotAct.KnockedOutBehind,
                "12 m behind",
                "behind the camera",
            ],
        ] as const
    ).map(([act, where, seen]) =>
        createCommandAction({
            name: `Group: a knocked-out member ${where}`,
            handle: playtest.commands.keeperBot,
            payload: { act },
            line: `A keeper bot in your group lies knocked out ${where}, ${seen}: its row, the compass and the world mark it with its distance.`,
        }),
    ),
    createCommandAction({
        name: "Group: join the nearest home",
        handle: playtest.commands.joinHome,
        payload: {},
        line: "Your character joins the group of the nearest home but your own and stands 3 m from its lantern, inside its ring.",
    }),
    ...(
        [
            [8, "eight"],
            [5, "five"],
        ] as const
    ).map(([members, words]) =>
        createCommandAction({
            name: `Group: ${words} players at the lantern`,
            handle: playtest.commands.seatMembers,
            payload: { members },
            line: `Bot players join your group until it holds ${words}, each standing in your lantern's ring with a share of the next rise put in. Open the lantern with E to read their spots.`,
        }),
    ),
    createCommandAction({
        name: "Group: send the seated players away",
        handle: playtest.commands.seatMembers,
        payload: { members: 1 },
        line: "The bot players this playtest seated leave your group and the room.",
    }),
    ...Array.from({ length: firstHourCards }, (_, index) =>
        createFirstHourAction(index + 1),
    ),
    //  The home nights to levels 2 to 12.
    ...Array.from({ length: 11 }, (_, index) =>
        createReadyNightAction(index + 2),
    ),
    {
        name: "State: reset",
        run: async (context) => {
            await requireLanded(context.send(playtest.commands.reset, {}));
            await requireLanded(
                context.send(core.commands.releaseTimeOfDay, {}),
            );
            return "Full health, your home's tank full unless its night is under way, the creatures within 100 m gone and the game's clock running.";
        },
    },
    createCommandAction({
        name: "State: another group's signal",
        handle: playtest.commands.raiseSignal,
        payload: {},
        line: "Another group signalled for help at the fort, camp, working or heart nearest you: its mark shows on your map and compass for 3 min.",
    }),
    createCommandAction({
        name: "State: invulnerable on",
        handle: playtest.commands.invulnerable,
        payload: { on: true },
        line: "Your character is invulnerable.",
    }),
    createCommandAction({
        name: "State: invulnerable off",
        handle: playtest.commands.invulnerable,
        payload: { on: false },
        line: "Playtest invulnerability is off.",
    }),
    createPlaceAction(
        PlaytestPlace.PineAcrossLake,
        "the Pine from across the lake",
        "Your character stands on the lake's far shore, 550 m west of the Pine, facing it over the water.",
    ),
    {
        name: "Place: under the Pine at night",
        run: async (context) => {
            await requireLanded(
                context.send(playtest.commands.teleportTo, {
                    place: PlaytestPlace.UnderPine,
                }),
            );
            await requireLanded(
                context.send(core.commands.holdTimeOfDay, {
                    hour: nightPhases[NightPhase.Night],
                    running: true,
                }),
            );
            return "Your character stands under the Pine's crown, 12 m from its trunk, facing it, and the clock runs from night.";
        },
    },
    //  Page-side alone: the page's own thread held while the room runs on.
    {
        name: "Hitch: one 400 ms frame",
        run: () => {
            holdPage(400);
            return "The page held one frame for 400 ms: a walk skips ahead, with no slow stretch or fast slide after.";
        },
    },
    {
        name: "Hitch: 3 s at 5 fps",
        run: async () => {
            await runSlowFrames(3, 5);
            return "The page drew 5 frames a second for 3 s: a walk steps ahead in skips, then walks on at its own speed.";
        },
    },
    //  Page-side alone: a look on this page's guns, with no purchase, or
    //  back to the finish each player wears.
    ...(
        [
            [null, "as worn", "in the finish their player equipped"],
            [GunFinish.Plain, "plain", "as their tier dresses them"],
            [
                GunFinish.EmberLine,
                "Ember Line",
                "in the Ember Line: blackened steel, charred oak and one copper line",
            ],
            [
                GunFinish.Bone,
                "Bone",
                "in the Bone: antler panels with a carved pine on charred oak and blue-grey steel",
            ],
        ] as const
    ).flatMap(([finish, label, look]): PlaytestAction[] => [
        {
            name: `Looks: guns ${label}`,
            run: () => {
                setLocalGunFinish(finish);
                return `Your guns draw ${look} on this page alone, at every tier.`;
            },
        },
        {
            name: `Looks: other keepers' guns ${label}`,
            run: () => {
                setOthersGunFinish(finish);
                return `Every other keeper's guns draw ${look} on this page alone, at every tier.`;
            },
        },
    ]),
]);
