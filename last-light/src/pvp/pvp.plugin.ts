import {
    addTrait,
    anchorIfPresent,
    CharacterTrait,
    ControlledTrait,
    core,
    createQuery,
    definePlugin,
    defineSystem,
    HitZonesTrait,
    Phase,
    readEach,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { behaviours } from "@spawnite/engine/behaviours";
import { characters } from "@spawnite/engine/characters";
import { PvpView } from "./CombatMarkHud";
import { recordDowners } from "./knockout";
import {
    clearCombatMark,
    combatMarkSave,
    holdMarkedOutsideLight,
    keepCombatMarks,
    noteMarkedStarts,
} from "./mark";
import { gameHitRule } from "../rules/hitRule";
import { playerHeadZone } from "./rule";

//  The PvP rules: the game's hit rule, which says where players hurt each
//  other and for how much, and carries the night roster's refusal while a
//  game declares one hit rule. Also the head every player's character is
//  hit on, the combat mark with its hold outside the light, and the downer
//  a knockout records. The game lists `teams({ freeForAll: true })` beside
//  it, so no player is another's ally and this rule alone decides; with no
//  `teams()` every player's hit on another is spared before the rule is
//  asked.

const heads = createQuery(CharacterTrait, ControlledTrait);

/** Gives each player's character its head, the weak spot a shot strikes,
 *  where it has no zones yet. */
function giveHeads(step: AuthoritativeStep) {
    readEach(step.world, heads, (_traits, character) => {
        if (!character.has(HitZonesTrait))
            addTrait(step, character, HitZonesTrait, [playerHeadZone]);
    });
}

/** The PvP rules. */
export const pvp = definePlugin(() => ({
    name: "pvp",
    description:
        "Where one player's hit on another lands and what it deals, who may hurt a called night's creatures, the 30 s combat mark on both players of a landing hit, which bars a claim's light, and who knocked a player out.",
    requires: [characters, behaviours],
    component: PvpView,
    hitRule: gameHitRule,
    onCharacterRespawn: ({ writer, player }) => clearCombatMark(writer, player),
    saves: { mark: combatMarkSave },
    systems: [
        defineSystem({
            name: "heads",
            phase: Phase.Rules,
            description:
                "Gives each player's character its head, the weak spot a shot strikes for 1.5x.",
            run: giveHeads,
        }),
        defineSystem({
            name: "marks",
            phase: Phase.Rules,
            description:
                "Marks both players of each landing hit between players for 30 s, and clears each mark whose time is over.",
            run: keepCombatMarks,
        }),
        defineSystem({
            name: "downers",
            phase: Phase.Rules,
            after: [anchorIfPresent(behaviours.systems.reapDead)],
            description:
                "Records who knocked out each player another player downed, and forgets it as the player stands again.",
            run: recordDowners,
        }),
        defineSystem({
            name: "holdStarts",
            phase: Phase.Physics,
            predicted: true,
            after: [characters.systems.outOfWorld, characters.systems.aim],
            before: [characters.systems.movement],
            description:
                "Notes where each marked character stands before the characters' move, for the hold.",
            run: noteMarkedStarts,
        }),
        defineSystem({
            name: "hold",
            phase: Phase.Physics,
            predicted: true,
            after: [characters.systems.movement],
            before: [core.systems.physics],
            description:
                "Stands each marked character that stepped into a claim's light back at its rim, on the player's page and the room alike.",
            run: holdMarkedOutsideLight,
        }),
    ],
}));
