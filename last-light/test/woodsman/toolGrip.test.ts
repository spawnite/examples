// @vitest-environment node
import {
    ClipSlot,
    Hand,
    playClip,
    readCurrentClip,
    requireAuthority,
    stopClip,
} from "@spawnite/engine";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Tool } from "../../src/gathering/tool";
import {
    readMountedTool,
    readToolInView,
    type DrawnTool,
    ToolCarryAction,
    type ToolReturn,
} from "../../src/woodsman/toolCarry";
import {
    keeperToolItemHolds,
    toolClips,
    toolTakenSeconds,
} from "../../src/woodsman/toolPose";
import { dressKeeper } from "../keeperPoses";

//  The hatchet's equip and stow open his right hand where the hatchet is
//  still on his belt, before its equip takes it and after its stow lets go,
//  and grip it between. Read as his index knuckle with the hatchet's hold
//  drawn against the same frame with none: one where the clip draws the
//  fingers, apart where the grip does.

let keeper: Awaited<ReturnType<typeof dressKeeper>>;
beforeAll(async () => {
    keeper = await dressKeeper();
}, 120_000);
afterAll(() => {
    keeper.body.undress();
    keeper.world.destroy();
});

/** Radians between his right index knuckle at each of `seconds` into
 *  `clip` with the hatchet's hold drawn and with none. */
function readGripAngles(clip: string, seconds: number[]) {
    const { character, body } = keeper;
    const knuckle =
        body.vrm.humanoid.getNormalizedBoneNode("rightIndexProximal");
    if (!knuckle) throw new Error("The keeper has no right index finger.");
    const read = (hold: boolean) => {
        body.drawHold(Hand.Right, hold ? keeperToolItemHolds[Tool.Axe] : null);
        body.step(10);
        playClip(requireAuthority(keeper.world), character, clip, {
            slot: ClipSlot.UpperBody,
            fadeSeconds: 0,
        });
        let at = 0;
        return seconds.map((wanted) => {
            const frames = Math.round((wanted - at) * 60);
            body.step(frames, 1 / 60);
            at += frames / 60;
            return knuckle.quaternion.clone();
        });
    };
    const held = read(true);
    stopClip(requireAuthority(keeper.world), character, {
        slot: ClipSlot.UpperBody,
    });
    const open = read(false);
    stopClip(requireAuthority(keeper.world), character, {
        slot: ClipSlot.UpperBody,
    });
    return held.map((turn, index) => turn.angleTo(open[index]));
}

it("opens his hand on the hatchet's equip until it takes the haft at 0.26 s, and grips from there", () => {
    const [early, gripped] = readGripAngles(
        toolClips[Tool.Axe].equip,
        [0.15, 0.5],
    );
    expect(early).toBeLessThan(1e-3);
    expect(gripped).toBeGreaterThan(0.05);
});

//  In play the room stops the stow at the let-go and the empty hand opens
//  by the grip's own fade; the clip run on shows the release alone.
it("grips the hatchet through its stow until it lets go at 0.44 s, and releases his hand wholly where the stow runs on to 0.68 s", () => {
    const [gripped, letGo, late] = readGripAngles(
        toolClips[Tool.Axe].unequip,
        [0.2, 0.43, 0.68],
    );
    expect(gripped).toBeGreaterThan(0.05);
    //  Still closed on the haft a frame before it leaves his hand.
    expect(letGo).toBeGreaterThan(0.05);
    expect(late).toBeLessThan(1e-3);
});

/** Radians between his right index knuckle at each of `seconds` into the
 *  hatchet's equip, played as the room plays it with its default fade,
 *  with the hatchet's hold drawn as `WoodsmanTool` draws it, through
 *  `readMountedTool`, and with none. The view mounts the hold a frame
 *  after it first shows the hatchet in his hand, and the carry record reaches the page
 *  `leadSeconds` before the clip does. */
function readViewedEquip(seconds: number[], leadSeconds: number) {
    const { character, body } = keeper;
    const knuckle =
        body.vrm.humanoid.getNormalizedBoneNode("rightIndexProximal");
    if (!knuckle) throw new Error("The keeper has no right index finger.");
    const read = (isViewed: boolean) => {
        body.drawHold(Hand.Right, null);
        body.step(10);
        let follow: ToolReturn | null = null;
        let mounted: Tool | null = null;
        let drawn: DrawnTool | null = null;
        let carry: Parameters<typeof readToolInView>[0] = {
            tool: Tool.Axe,
            action: ToolCarryAction.Equip,
            play: 0,
        };
        const frame = () => {
            body.step(1, 1 / 60);
            const view = readToolInView(
                carry,
                readCurrentClip(character, { slot: ClipSlot.UpperBody }),
                follow,
            );
            follow = view.follow;
            //  As the view draws it: the tool its last pose drew, by the
            //  record's play, mounted a render later.
            const shown = readMountedTool(drawn, carry, follow);
            drawn =
                isViewed && view.shown !== null
                    ? { tool: view.shown, play: view.play }
                    : null;
            if (shown !== mounted)
                body.drawHold(
                    Hand.Right,
                    shown === null ? null : keeperToolItemHolds[shown],
                );
            mounted = shown;
        };
        for (let lead = 0; lead < Math.round(leadSeconds * 60); lead++) frame();
        const play = playClip(
            requireAuthority(keeper.world),
            character,
            toolClips[Tool.Axe].equip,
            {
                slot: ClipSlot.UpperBody,
                hold: true,
            },
        );
        carry = { ...carry, play };
        let at = 0;
        const turns = seconds.map((wanted) => {
            for (; at < Math.round(wanted * 60); at++) frame();
            return knuckle.quaternion.clone();
        });
        stopClip(requireAuthority(keeper.world), character, {
            slot: ClipSlot.UpperBody,
        });
        return turns;
    };
    const viewed = read(true);
    const open = read(false);
    return viewed.map((turn, index) => turn.angleTo(open[index]));
}

it("opens his hand on the view's hatchet through the equip's fade and while the record leads the clip, and grips from the grab", () => {
    const taken = toolTakenSeconds[Tool.Axe];
    const [ahead, fading, early, gripped] = readViewedEquip(
        [0, 0.05, taken - 0.05, taken + 0.2],
        0.2,
    );
    expect(ahead).toBeLessThan(1e-3);
    expect(fading).toBeLessThan(1e-3);
    expect(early).toBeLessThan(1e-3);
    expect(gripped).toBeGreaterThan(0.05);
});
