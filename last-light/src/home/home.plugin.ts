import {
    anchorIfPresent,
    core,
    createQuery,
    defineCommand,
    definePlugin,
    defineSystem,
    entity,
    isEvery,
    findCharacterPlayer,
    pageAction,
    Phase,
    readEach,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { isRoomScanDue } from "../rules/roomCadences";
import { building } from "@spawnite/engine/building";
import { readStandingCommands } from "../deep/downed";
import { behaviours } from "@spawnite/engine/behaviours";
import { characters } from "@spawnite/engine/characters";
import {
    addItem,
    countItem,
    inventory,
    InventoryTrait,
} from "@spawnite/engine/inventory";
import {
    markHomeAllowance,
    showHomeAllowance,
    watchPieceAllowance,
} from "./allowance";
import {
    isRecordKnownReadable,
    watchDormantEntries,
    watchRecordsReadable,
} from "./dormant";
import {
    reserveReturningHomes,
    sleepHomes,
    sleepPassSave,
    wakeHomes,
} from "./sleep";
import { openPressedChests, ruleRestoredChests, settleChests } from "./chest";
import {
    openPressedKilns,
    readyKilns,
    ruleRestoredKilns,
    settleKilns,
    showKilnIron,
} from "./kiln";
import { takeDoorPresses } from "./doors";
import { doorRefusals, fitDoor, takeDoorOut } from "./doorFit";
import { returnHomes, sweepHomes, takePlacedPieces } from "./fade";
import { tellHomesStanding } from "./dawn";
import { hammerItem } from "./materials";
import { linkPlacedPieces, settleHomes } from "./settle";
import { HomeViews } from "./PieceWarmth";
import { settleRoofOwners, watchRoofOwners } from "./roofOwner";
import { settleTableTiers, watchTableTiers } from "./tableTier";
import {
    markTableShelters,
    settleTableShelters,
    watchTableShelters,
} from "./tables";
import { openPressedTables } from "./tableOpen";
import { readyTables, settleTables, showTableCrafts } from "./tableWork";

//  The home: the hammer every keeper carries, the
//  doors that open for the lantern's group, and what falls when what held
//  it up goes. The pieces and their placement are the building kit's, in
//  `homeBuilding`, which the game lists beside this plugin.

/** Answers each fit of a door into a doorway and each take-out, in the
 *  order the room took them. */
function takeDoorSwaps(step: AuthoritativeStep) {
    for (const command of readStandingCommands(step, [
        homes.commands.fitDoor,
        homes.commands.takeDoorOut,
    ])) {
        const result =
            command.key === "fitDoor"
                ? fitDoor(step, command.player, command.payload.doorway)
                : takeDoorOut(step, command.player, command.payload.door);
        if (result.refusal !== undefined)
            command.refuse(result.refusal, result.detail);
        else command.accept({ piece: result.entity });
    }
}

const bags = createQuery(InventoryTrait);
/** Seconds between two looks for a keeper without a hammer. */
const hammerIntervalSeconds = 1;

/** Gives each player's character with a bag and no hammer one: the
 *  starting kit's tool, which a keeper never goes without. */
export function giveHammers(step: AuthoritativeStep) {
    if (!isEvery(step, hammerIntervalSeconds)) return;
    const wanting: Entity[] = [];
    readEach(step.world, bags, (_traits, character) => {
        if (
            countItem(character, hammerItem) === 0 &&
            findCharacterPlayer(step.world, character)
        )
            wanting.push(character);
    });
    for (const character of wanting)
        addItem(step, character, { item: hammerItem, count: 1 });
}

const wakeHomesSystem = defineSystem({
    name: "wakeHomes",
    phase: Phase.Physics,
    // Rules can join or respawn a character, or teleport one into
    // a saved piece's path. Read those feet before anyone moves.
    before: [
        anchorIfPresent(characters.systems.movement),
        anchorIfPresent(characters.systems.npcMovement),
    ],
    description:
        "Stands each sleeping home a member returned to, a few pieces a step, each once what holds it stands.",
    run: wakeHomes,
});

const takePlacedPiecesSystem = defineSystem({
    name: "takePlacedPieces",
    phase: Phase.Physics,
    //  After every rule's placements, a play tool's and a night's
    //  restoration's included, and before the return, listed after
    //  it, and the players' characters and the creatures move, so a
    //  piece placed inside a standing sweep meets nobody and blocks
    //  no way out.
    after: [wakeHomesSystem],
    before: [
        anchorIfPresent(characters.systems.movement),
        anchorIfPresent(characters.systems.npcMovement),
    ],
    description:
        "Takes each home piece placed this step inside its lantern's standing sweep.",
    run: takePlacedPieces,
});

const returnHomesSystem = defineSystem({
    name: "returnHomes",
    phase: Phase.Physics,
    //  After every rule's respawn and teleport, and before the players'
    //  characters and the creatures move, so one that arrived inside a
    //  returning piece this step is moved clear of it, and one that walks
    //  or falls onto it meets it solid.
    before: [
        anchorIfPresent(characters.systems.movement),
        anchorIfPresent(characters.systems.npcMovement),
    ],
    description:
        "Returns each home piece no standing sweep holds, moving each character a returning piece would meet clear of it first.",
    run: returnHomes,
});

/** Last Light's home: the hammer, the doors and what falls. */
export const homes = definePlugin(() => ({
    name: "homes",
    description:
        "A keeper's home inside the lantern's light: the hammer that builds it, doors for the group, and pieces that fall with what held them.",
    saves: { sleepPass: sleepPassSave },
    commands: {
        /** Puts a door into the standing doorway `doorway`, for the
         *  door's share. */
        fitDoor: defineCommand(
            { doorway: entity() },
            {
                refusals: doorRefusals,
                returns: { piece: entity() },
                perSecond: 8,
                burst: 8,
            },
        ),
        /** Takes the door `door` out, leaving its doorway standing, and
         *  gives the door's share back. */
        takeDoorOut: defineCommand(
            { door: entity() },
            {
                refusals: doorRefusals,
                returns: { piece: entity() },
                perSecond: 8,
                burst: 8,
            },
        ),
    },
    actions: {
        hammer: pageAction({
            //  No key: the hammer holds a hotbar slot, on 5, and a phone
            //  taps this.
            keys: [],
            touch: { label: "Hammer" },
            description: "Takes the hammer out to build, or puts it away.",
        }),
        place: pageAction({
            //  No key: a left click acts, as building()'s place does.
            keys: [],
            touch: { label: "Place" },
            description: "Places or takes down where the hammer aims.",
        }),
        rotate: pageAction({
            //  No key: the guns' reload holds R and the engine binds a key
            //  once, so with the hammer out, where no gun reloads, the
            //  reload's press turns the piece (`HomeView.tsx`).
            keys: [],
            touch: { label: "Rotate" },
            description: "Turns the piece in hand a quarter.",
        }),
        turnHinge: pageAction({
            //  No key: R turns a door or a gate as it turns any piece. A
            //  phone taps this, named as the strip names R for them.
            keys: [],
            touch: { label: "Turn the hinge" },
            description:
                "Moves the hinge of a door or a gate, in hand or aimed at in take-down, to its other end.",
        }),
        turnPlaced: pageAction({
            //  No key: R turns the aimed piece in take-down as it turns the
            //  piece in hand. A phone taps this, named as the strip names R.
            keys: [],
            touch: { label: "Turn" },
            description:
                "Turns the placed piece the hammer aims at in take-down, where it stands.",
        }),
        takeDown: pageAction({
            keys: ["KeyY"],
            touch: { label: "Take down" },
            description:
                "Switches the hammer between placing the piece in hand and taking down the aimed piece.",
        }),
        pieces: pageAction({
            //  No key: a mouse holds the right button for the wheel
            //  (`WheelPresses.tsx`), and a phone taps this for the sheet.
            keys: [],
            touch: { label: "Pieces" },
            description: "Opens the pieces to pick one to build.",
        }),
        cancel: pageAction({
            //  T, under the left hand: it steps back from the take-down,
            //  then puts the hammer away, as its hotbar key does. Escape
            //  is the platform's menu, and the engine's `cancel` closes
            //  the wheel and the sheet.
            keys: ["KeyT"],
            touch: { label: "Done" },
            description:
                "Steps back from taking a piece down, else puts the hammer away.",
        }),
        //  The brackets step the menu's pieces, a fallback beside the wheel
        //  the right button holds open, as Rust picks from its radial menu
        //  (from memory). The digits are the hotbar's while the wheel is
        //  shut, and its tabs' while it is open.
        previousPiece: pageAction({
            keys: ["BracketLeft"],
            description: "Takes the palette's piece before the one in hand.",
        }),
        nextPiece: pageAction({
            keys: ["BracketRight"],
            description: "Takes the palette's piece after the one in hand.",
        }),
    },
    setup: (world, writer) => {
        const stopAllowance = watchPieceAllowance(world, writer);
        const stopRoofOwners = watchRoofOwners(world, writer);
        const stopTableTiers = watchTableTiers(world, writer);
        const stopShelters = watchTableShelters(world, writer, (record) =>
            isRecordKnownReadable(world, record),
        );
        const stopReadable = watchRecordsReadable(world, () =>
            markTableShelters(world),
        );
        const stopDormant = watchDormantEntries(world);
        return () => {
            stopAllowance();
            stopRoofOwners();
            stopTableTiers();
            stopShelters();
            stopReadable();
            stopDormant();
        };
    },
    //  A seat that changes hands writes the new player's count in the
    //  step, whatever the count of seats.
    onPlayerJoin: ({ step }) => markHomeAllowance(step.world),
    onPlayerLeave: ({ step }) => markHomeAllowance(step.world),
    systems: [
        defineSystem({
            name: "sweepHomes",
            phase: Phase.Rules,
            //  Before the presses, so a piece the edge took this step
            //  takes none.
            before: [anchorIfPresent(behaviours.systems.takeInteracts)],
            description:
                "Runs each rung night's sweep: takes each home piece its edge passes for the night, sends the edge back at the night's end, and marks the step's return for returnHomes.",
            run: sweepHomes,
        }),
        wakeHomesSystem,
        takePlacedPiecesSystem,
        returnHomesSystem,
        defineSystem({
            name: "tellHomesStanding",
            phase: Phase.Physics,
            after: [returnHomesSystem],
            description:
                "Tells each home's members in the room, once, when the last piece its night took has returned.",
            run: tellHomesStanding,
        }),
        defineSystem({
            name: "sleepHomes",
            phase: Phase.Rules,
            description:
                "While the valley's room is short, folds the longest-absent home's pieces into its sleeping record, a batch a step.",
            run: sleepHomes,
        }),
        defineSystem({
            name: "reserveReturningHomes",
            phase: Phase.Motion,
            after: [core.systems.move],
            description:
                "Reserves room for returning homes before the building and bell rules run.",
            run: reserveReturningHomes,
        }),
        defineSystem({
            name: "giveHammers",
            phase: Phase.Rules,
            description:
                "Gives each keeper without a hammer the starting kit's.",
            run: giveHammers,
        }),
        defineSystem({
            name: "ruleChests",
            phase: Phase.Rules,
            before: [anchorIfPresent(inventory.systems.takeStorageCommands)],
            description:
                "Gives each chest a checkpoint brought back its keepers' rule again, before the storage commands read it.",
            run: ruleRestoredChests,
        }),
        defineSystem({
            name: "settleChests",
            phase: Phase.Rules,
            //  After the window's moves, so the copy the record keeps holds
            //  this step's.
            after: [anchorIfPresent(inventory.systems.takeStorageCommands)],
            description:
                "Gives each chest its storage at its lantern's size, and keeps the copy of its stacks the world's record reads.",
            run: settleChests,
        }),
        defineSystem({
            name: "ruleKilns",
            phase: Phase.Rules,
            //  After the bag's own commands, so what a bag loses between
            //  this note and the settle went into a kiln.
            after: [anchorIfPresent(inventory.systems.takeItemCommands)],
            before: [anchorIfPresent(inventory.systems.takeStorageCommands)],
            description:
                "Gives each kiln a checkpoint brought back its group's rule again, lays its INPUT from its queue, and notes the bags of those who have one open, before the storage commands run.",
            run: (step) => {
                ruleRestoredKilns(step);
                readyKilns(step);
            },
        }),
        defineSystem({
            name: "settleKilns",
            phase: Phase.Rules,
            //  After the window's moves, so what a member put in burns and
            //  the copy the record keeps holds this step's.
            after: [anchorIfPresent(inventory.systems.takeStorageCommands)],
            description:
                "Gives each kiln its storage, queues what a member put in and drops what they took out, lays what its queue has burnt by the clock, and keeps the copy the world's record reads.",
            run: settleKilns,
        }),
        defineSystem({
            name: "readyTables",
            phase: Phase.Rules,
            before: [anchorIfPresent(inventory.systems.takeStorageCommands)],
            description:
                "Gives each crafting table a checkpoint brought back its group's rule again, and notes who has none of the rounds ready on it, before the storage commands run.",
            run: readyTables,
        }),
        defineSystem({
            name: "settleTables",
            phase: Phase.Rules,
            //  After the window's takes, so the copy the record keeps holds
            //  this step's.
            after: [anchorIfPresent(inventory.systems.takeStorageCommands)],
            description:
                "Gives each crafting table its storage, lays what its orders have made by the clock, and keeps the copy the world's record reads.",
            run: settleTables,
        }),
        defineSystem({
            name: "showKilnIron",
            phase: Phase.Rules,
            description:
                "Four times a second: writes each seated player's count of the iron their group's kilns burn or hold, and their orders at its crafting tables and what stands ready there, where each changed.",
            run: (step) => {
                if (!isRoomScanDue(step, "showKilnIron")) return;
                showKilnIron(step);
                showTableCrafts(step);
            },
        }),
        defineSystem({
            name: "openKilns",
            phase: Phase.Rules,
            after: [anchorIfPresent(behaviours.systems.takeInteracts)],
            description:
                "Opens each kiln a member of its home's group pressed E on, in the inventory window.",
            run: openPressedKilns,
        }),
        defineSystem({
            name: "takeDoorSwaps",
            phase: Phase.Rules,
            //  Beside the kit's own commands, and before the settle links
            //  the new piece to its lantern.
            after: [anchorIfPresent(building.systems.takeCommands)],
            description:
                "Puts a door into a member's doorway, or takes one out and leaves its doorway, for the door's share.",
            answers: ["fitDoor", "takeDoorOut"],
            run: takeDoorSwaps,
        }),
        defineSystem({
            name: "openChests",
            phase: Phase.Rules,
            //  After the presses, so this step's E opens it.
            after: [anchorIfPresent(behaviours.systems.takeInteracts)],
            description:
                "Opens each chest a keeper of its lantern pressed E on, in the inventory window.",
            run: openPressedChests,
        }),
        defineSystem({
            name: "settle",
            phase: Phase.Rules,
            //  After the kit's commands and the presses, so this step's
            //  placements and door presses are read in it.
            after: [
                anchorIfPresent(building.systems.takeCommands),
                anchorIfPresent(behaviours.systems.takeInteracts),
            ],
            description:
                "Links a new piece to its lantern, opens a group's doors, and takes down what stood only on a piece that went.",
            run: (step) => {
                linkPlacedPieces(step);
                //  A hammer's placements, as soon as they name their
                //  lantern; the physics phase's pass takes the rest.
                takePlacedPieces(step);
                takeDoorPresses(step);
                settleHomes(step);
            },
        }),
        defineSystem({
            name: "showHomeAllowance",
            phase: Phase.Physics,
            after: [takePlacedPiecesSystem],
            description:
                "Writes each player's home count after the step's build, fall and wake.",
            run: showHomeAllowance,
        }),
        defineSystem({
            name: "openTables",
            phase: Phase.Rules,
            //  After the presses, so this step's E opens it.
            after: [anchorIfPresent(behaviours.systems.takeInteracts)],
            description:
                "Opens each crafting table a member of its home's group pressed E on, in the inventory window.",
            run: openPressedTables,
        }),
        defineSystem({
            name: "settleTableShelters",
            phase: Phase.Rules,
            //  After the links and the night's takes, so this step's
            //  pieces are read in it.
            after: [anchorIfPresent(building.systems.takeCommands)],
            description:
                "Reads each crafting table's cover and return again where a home's pieces changed, for every page.",
            run: settleTableShelters,
        }),
        defineSystem({
            name: "settleRoofOwners",
            phase: Phase.Physics,
            //  After every Phase.Rules writer (building, homes, playtest,
            //  lanterns) and after `takePlacedPieces` links late placements,
            //  so each gable roof carries its resolved owner in the same step.
            after: [takePlacedPiecesSystem],
            description:
                "Writes each gable roof's resolved owner onto RoofOwnerTrait when roofs or lanterns change, for every page.",
            run: settleRoofOwners,
        }),
        defineSystem({
            name: "settleTableTiers",
            phase: Phase.Physics,
            //  After every Phase.Rules writer and `takePlacedPieces`, so each
            //  crafting table carries its resolved tier in the same step.
            after: [takePlacedPiecesSystem],
            description:
                "Writes each crafting table's resolved tier onto TableTierTrait when tables or lanterns change, for every page.",
            run: settleTableTiers,
        }),
    ],
    component: HomeViews,
}));
