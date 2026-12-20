// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    addOrSetTrait,
    CharacterTrait,
    readPlayerId,
    readUnixSeconds,
    requireAuthority,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { readWritableWorld, setTraitForTest } from "@spawnite/engine/testing";
import { combatMarkSeconds, CombatMarkTrait } from "../../src/pvp/mark";
import {
    findRefusedPass,
    formatPvpRefusalLine,
} from "../../src/pvp/refusalLine";
import { PvpRefusal } from "../../src/pvp/rule";
import { spawnTestGroup } from "../group/fixtures";
import { openDeep } from "../deep/scene";

//  The line a shot at a player who cannot be fought shows the shooter:
//  which player the shot passed, and why, in the game's words. The zone is
//  the rule's stand-in: every x from 20, past the home line every x from
//  -20.
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { x: number }) => at.x >= 20,
    isPastHomeLine: (at: { x: number }) => at.x >= -20,
}));

/** A shot from 1.4 m over `from`'s feet through 1.4 m over `to`'s, run
 *  10 m on past it, and the same shot turned 30 degrees aside. */
function shotAt(from: Entity, to: Entity) {
    const feet = (character: Entity) => {
        const at = character.get(TransformTrait)?.position;
        if (!at) throw new Error("The character has no place.");
        return new Vector3(at.x, at.y + 1.4, at.z);
    };
    const origin = feet(from);
    const along = feet(to).sub(origin);
    const end = origin.clone().addScaledVector(along, 1 + 10 / along.length());
    const aside = origin
        .clone()
        .add(along.applyAxisAngle(new Vector3(0, 1, 0), Math.PI / 6));
    return { origin, end, aside };
}

describe("the PvP refusal line", () => {
    it("names the player a refused shot passed, and why", async () => {
        const deepScene = await openDeep();
        //  Ada, outside the zone and unmarked, shoots at Bo in the zone:
        //  her own side is the reason.
        const ada = deepScene.join("ada", 10, 0);
        const bo = deepScene.join("bo", 30, 0);
        const { origin, end, aside } = shotAt(ada.character, bo.character);
        expect(
            findRefusedPass(deepScene.world, ada.character, origin, end),
        ).toEqual({
            target: bo.character,
            refusal: PvpRefusal.OutsidePvp,
            isOwnSide: true,
        });
        //  Bo crouched to a 1 m capsule: the shot at chest height passes
        //  over him, so no line names a pass.
        setTraitForTest(bo.character, CharacterTrait, { height: 1 });
        expect(
            findRefusedPass(deepScene.world, ada.character, origin, end),
        ).toBeNull();
        setTraitForTest(bo.character, CharacterTrait, { height: 0 });
        //  Marked, she may fight Bo in the zone: no refused pass.
        addOrSetTrait(
            requireAuthority(deepScene.world),
            ada.player,
            CombatMarkTrait,
            {
                untilSeconds:
                    readUnixSeconds(deepScene.world) + combatMarkSeconds,
            },
        );
        expect(
            findRefusedPass(deepScene.world, ada.character, origin, end),
        ).toBeNull();
        //  Bo in her group: the group is the reason.
        spawnTestGroup(readWritableWorld(deepScene.world), {
            leader: readPlayerId(ada.player),
            members: [readPlayerId(ada.player), readPlayerId(bo.player)],
        });
        expect(
            findRefusedPass(deepScene.world, ada.character, origin, end),
        ).toMatchObject({
            target: bo.character,
            refusal: PvpRefusal.SameGroup,
        });
        //  A shot that passes nobody shows none.
        expect(
            findRefusedPass(deepScene.world, ada.character, origin, aside),
        ).toBeNull();
    });

    it("words each refusal as a player reads it, naming nobody", () => {
        const line = (refusal: PvpRefusal, isOwnSide = false) =>
            formatPvpRefusalLine({ refusal, isOwnSide });
        expect(line(PvpRefusal.SameGroup)).toBe("That player is in your group");
        expect(line(PvpRefusal.InLight)).toBe(
            "Nobody is hurt in a lantern's light",
        );
        expect(line(PvpRefusal.InsideLine)).toBe(
            "Nobody is hurt inside the home line",
        );
        expect(line(PvpRefusal.OutsidePvp)).toBe(
            "That player is outside the PvP zone and unmarked",
        );
        expect(line(PvpRefusal.OutsidePvp, true)).toBe(
            "You are outside the PvP zone and unmarked",
        );
    });
});
