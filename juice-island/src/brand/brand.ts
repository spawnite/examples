import {
    defineCommand,
    definePlugin,
    editList,
    defineSystem,
    maxCommandBurst,
    maxCommandsPerSecond,
    oneOf,
    Phase,
    readCommands,
    readTrait,
    readWorldStanding,
    setTrait,
    WorldStanding,
    type AuthoritativeStep,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    filterSavedText,
    filterText,
    playerText,
} from "@spawnite/engine/player-text";
import { readBottleBook } from "../juice/bottleBook";
import { BrandTrait, findBrand } from "./brandRecord";
import { readJuicery } from "../juice/stations";
import { blendRecipes, blends, fruits } from "../juice/recipes";
import { isFeatureOpen } from "../juice/upgrades";
import { IslandFeature } from "../land/levels";
import { FestivalTrait, findFestival } from "../dock/festival";
import { IslandAction, writeIslandLog } from "../records/islandRecord";
import { Palette } from "./palettes";

//  The island's brand: a name through
//  the platform's word filter, a label a fair earned, and a signature juice
//  the bottle book has sold, which a member or the owner changes and a
//  visitor reads. Roblox's broadcast filter for a sign's text is the
//  precedent for the name.

/** The most characters a brand's name takes. */
export const brandNameLength = 24;
/** Seconds within which a player's next change replaces their log line. */
const foldSeconds = 60;

const juiceNames = [
    ...Object.values(fruits).map(({ juice }) => juice.name),
    ...Object.values(blends).map(({ juice }) => juice.name),
];

/** Why the room refuses a change from the brand sheet. */
export enum BrandRefusal {
    /** A visitor reads the brand and changes nothing, on a public island
     *  too, since a name is not a spend. */
    Visitor = "visitor",
    /** No fair has earned the island that label yet. */
    LabelLocked = "label-locked",
    /** The bottle book holds no sale of that juice yet. */
    Unsold = "unsold",
    /** The island's level does not open the brand yet. */
    Level = "level",
}

/** The model of each labelled bottle in `palette`: each fruit's labelled
 *  bottle in both glasses, and each blend's, read from the tables, so a
 *  new row asks for its models. */
export function readLabelledBottleModels(palette: Palette) {
    return [
        ...Object.keys(fruits).flatMap((fruit) => [
            `juice-bottle-${fruit}-labelled-${palette}`,
            `juice-bottle-${fruit}-premium-labelled-${palette}`,
        ]),
        ...blendRecipes.flatMap((recipe) => [
            `juice-bottle-${recipe}-${palette}`,
            `juice-bottle-${recipe}-premium-${palette}`,
        ]),
    ];
}

/** The model the sign stands for the signature `juice` in `palette`: a
 *  fruit's juice in its labelled bottle, a blend's own bottle, or null
 *  for a saved juice the tables no longer hold. */
export function nameSignatureModel(juice: string, palette: Palette) {
    const suffix = palette === Palette.Classic ? "" : `-${palette}`;
    const fruit = Object.entries(fruits).find(
        ([, row]) => row.juice.name === juice,
    )?.[0];
    if (fruit) return `juice-bottle-${fruit}-labelled${suffix}`;
    const recipe = blendRecipes.find(
        (each) => blends[each].juice.name === juice,
    );
    return recipe ? `juice-bottle-${recipe}${suffix}` : null;
}

/** Answers each change from the brand sheet: a member's or the owner's,
 *  of a name through the filter, a label earned or a juice sold, each
 *  logged with who made it, a run of one player's changes as one line. */
function answerChanges(step: AuthoritativeStep) {
    const { commands } = brand;
    const entity = findBrand(step.world);
    const change = (player: PlayerEntity, thing: string) =>
        writeIslandLog(step, step.world, {
            player,
            action: IslandAction.Branded,
            thing,
            foldSeconds,
        });
    const isVisitor = (player: PlayerEntity) =>
        readWorldStanding(player) === WorldStanding.Visitor;
    const isLevelOpen = isFeatureOpen(
        readJuicery(step.world),
        IslandFeature.Island,
    );
    //  Why `player` may change nothing of the brand now, or null.
    const readStandingRefusal = (player: PlayerEntity) =>
        isVisitor(player) || !entity
            ? BrandRefusal.Visitor
            : isLevelOpen
              ? null
              : BrandRefusal.Level;

    for (const command of readCommands(step, commands.setBrandName)) {
        const refusal = readStandingRefusal(command.player);
        if (refusal || !entity) {
            command.refuse(refusal ?? BrandRefusal.Visitor);
            continue;
        }
        const result = filterText(step, command.payload.name);
        if (!result.ok) {
            command.refuse(result.reason);
            continue;
        }
        setTrait(step, entity, BrandTrait, { name: result.text });
        change(command.player, "name");
        command.accept();
    }
    for (const command of readCommands(step, commands.clearBrandName)) {
        const refusal = readStandingRefusal(command.player);
        if (refusal || !entity) {
            command.refuse(refusal ?? BrandRefusal.Visitor);
            continue;
        }
        setTrait(step, entity, BrandTrait, { name: "" });
        change(command.player, "name");
        command.accept();
    }
    for (const command of readCommands(step, commands.setBrandLabel)) {
        const { palette } = command.payload;
        const festival = findFestival(step.world);
        const earned = festival && readTrait(festival, FestivalTrait)?.labels;
        const refusal = readStandingRefusal(command.player);
        if (refusal || !entity) command.refuse(refusal ?? BrandRefusal.Visitor);
        else if (palette !== Palette.Classic && !earned?.includes(palette))
            command.refuse(BrandRefusal.LabelLocked);
        else {
            setTrait(step, entity, BrandTrait, { palette });
            change(command.player, `label:${palette}`);
            command.accept();
        }
    }
    for (const command of readCommands(step, commands.setBrandSignature)) {
        const { juice } = command.payload;
        const filled = readBottleBook(step.world)?.filled ?? [];
        const refusal = readStandingRefusal(command.player);
        if (refusal || !entity) command.refuse(refusal ?? BrandRefusal.Visitor);
        else if (!filled.some((fill) => fill.slot === juice))
            command.refuse(BrandRefusal.Unsold);
        else {
            setTrait(step, entity, BrandTrait, { signature: juice });
            change(command.player, `signature:${juice}`);
            command.accept();
        }
    }
}

/** The worlds whose saved names the room has filtered since they opened. */
const filtered = new WeakSet<World>();

/** Filters the brand's saved name, the fair's crew and every plaque's
 *  names again once as the island opens, so a word the filter learned since reaches them. */
function filterSaved(step: AuthoritativeStep) {
    if (filtered.has(step.world)) return;
    const entity = findBrand(step.world);
    const festival = findFestival(step.world);
    const record = entity && readTrait(entity, BrandTrait);
    const saved = festival && readTrait(festival, FestivalTrait);
    if (!entity || !record || !festival || !saved) return;
    filtered.add(step.world);
    const name = filterSavedText(step, record.name);
    if (name !== record.name) setTrait(step, entity, BrandTrait, { name });
    const held = saved.fair;
    const crew = held?.crew.map((member) => ({
        ...member,
        name: filterSavedText(step, member.name),
    }));
    if (
        held &&
        crew?.some((member, index) => member.name !== held.crew[index].name)
    )
        setTrait(step, festival, FestivalTrait, {
            fair: {
                ...held,
                targets: [...held.targets],
                landed: [...held.landed],
                crew,
            },
        });
    const plaques = editList(step, festival, FestivalTrait.fields.plaques);
    for (let index = 0; index < plaques.length; index++) {
        const plaque = plaques.items[index];
        const names = plaque.names.map((each) => filterSavedText(step, each));
        if (names.some((each, at) => each !== plaque.names[at]))
            plaques.set(index, { ...plaque, names });
    }
}

export const brand = definePlugin(() => ({
    name: "brand",
    commands: {
        setBrandName: defineCommand(
            { name: playerText(brandNameLength, { perMinute: 2 }) },
            { refusals: Object.values(BrandRefusal) },
        ),
        clearBrandName: defineCommand(
            {},
            {
                refusals: Object.values(BrandRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
        setBrandLabel: defineCommand(
            { palette: oneOf(Object.values(Palette)) },
            {
                refusals: Object.values(BrandRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
        setBrandSignature: defineCommand(
            { juice: oneOf(juiceNames) },
            {
                refusals: Object.values(BrandRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "filterSaved",
            phase: Phase.Rules,
            description:
                "Filters the brand's saved name and the plaques' names once as the island opens.",
            run: filterSaved,
        }),
        defineSystem({
            name: "change",
            phase: Phase.Rules,
            answers: [
                "setBrandName",
                "clearBrandName",
                "setBrandLabel",
                "setBrandSignature",
            ],
            description:
                "Changes the brand's name, label or signature juice on a member's or the owner's word.",
            run: answerChanges,
        }),
    ],
}))();
