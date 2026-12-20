// @vitest-environment node
import { expect, it } from "vitest";
import { characters } from "@spawnite/engine/characters";
import { game } from "../src/game";
import { groups } from "../src/group/groups.plugin";
import { homes } from "../src/home/home.plugin";
import { inventory } from "@spawnite/engine/inventory";
import { lanterns } from "../src/lantern/lanterns.plugin";
import { engineActions } from "@spawnite/engine/core";
import { arms } from "../src/weapons/arms.plugin";
import { night } from "../src/night/night.plugin";
import { quickUse } from "../src/quickUse/quickUse.plugin";
import { keySections } from "../src/hud/controlsList";

//  The game's key table, which the engine makes as the game is defined and
//  refuses where two bindings take one key.
const byKey = game.composition.bindings.byKey;

it("selects the weapons on 1 and 2 and the tools on 3 to 5, the hotbar's slots, and leaves the rest of the number row free", () => {
    const slots = [
        inventory.actions.slot1,
        inventory.actions.slot2,
        inventory.actions.slot3,
        inventory.actions.slot4,
        inventory.actions.slot5,
    ];
    slots.forEach((action, index) =>
        expect(byKey.get(`Digit${index + 1}` as "Digit1")?.name).toBe(
            action.name,
        ),
    );
    for (const key of ["Digit6", "Digit7", "Digit8"] as const)
        expect(byKey.get(key)).toBeUndefined();
});

it("cycles the weapons on the wheel and opens the bag on Tab", () => {
    expect(byKey.get("WheelDown")?.name).toBe(inventory.actions.nextSlot.name);
    expect(byKey.get("WheelUp")?.name).toBe(
        inventory.actions.previousSlot.name,
    );
    expect(byKey.get("Tab")?.name).toBe(inventory.actions.toggleInventory.name);
});

it("takes the quick item on Q, binds nothing to F, since the lamp is always lit, and turns the hammer's piece with the reload's R", () => {
    expect(byKey.get("KeyQ")?.name).toBe(quickUse.actions.item.name);
    expect(byKey.get("KeyF")).toBeUndefined();
    const labels = keySections.flatMap(({ rows }) =>
        rows.map(({ displayName }) => displayName),
    );
    expect(labels).not.toContain("Lamp");
    expect(byKey.get("KeyR")?.name).toBe(arms.actions.reload.name);
});

it("gets a friend up on E, the Interact key, and opens the chat on Enter", () => {
    expect(byKey.get("KeyE")?.name).toBe(engineActions.interact.name);
    expect(byKey.get("Enter")?.name).toBe(engineActions.textChat.name);
    expect(byKey.get("Slash")).toBeUndefined();
});

it("talks on V and B, the engine's own talk keys, with no game key on either", () => {
    expect(byKey.get("KeyV")?.name).toBe(engineActions.pushToTalk.name);
    expect(byKey.get("KeyB")?.name).toBe(engineActions.pushToTalkGroup.name);
});

it("leaves H and O free", () => {
    for (const key of ["KeyH", "KeyO"] as const)
        expect(byKey.get(key)).toBeUndefined();
});

it("steps the hammer's palette on the brackets and leaves the number row past 5 free", () => {
    expect(byKey.get("BracketLeft")?.name).toBe(
        homes.actions.previousPiece.name,
    );
    expect(byKey.get("BracketRight")?.name).toBe(homes.actions.nextPiece.name);
    for (const key of [
        "Digit9",
        "Digit0",
        "Minus",
        "Equal",
        "Backslash",
    ] as const)
        expect(byKey.get(key)).toBeUndefined();
});

it("opens the group's window on J, as a game's guild or group window often is", () => {
    expect(byKey.get("KeyJ")?.name).toBe(groups.actions.open.name);
});

it("invites or accepts on I and declines on P, the group's invitation keys", () => {
    expect(byKey.get("KeyI")?.name).toBe(groups.actions.invite.name);
    expect(byKey.get("KeyP")?.name).toBe(groups.actions.decline.name);
});

it("crouches on C, held, and leaves both Ctrl keys free", () => {
    expect(byKey.get("KeyC")?.name).toBe(characters.inputs.crouch.name);
    expect(byKey.get("ControlLeft")).toBeUndefined();
    expect(byKey.get("ControlRight")).toBeUndefined();
});

it("runs on by itself on Z, a row of the Controls list's Moving section", () => {
    expect(byKey.get("KeyZ")?.name).toBe(characters.actions.autoRun.name);
    const moving = keySections.find(({ heading }) => heading === "Moving");
    expect(
        moving?.rows.some(({ handles }) =>
            handles?.some(
                ({ name }) => name === characters.actions.autoRun.name,
            ),
        ),
    ).toBe(true);
});

it("reopens a held night's full result on G", () => {
    expect(byKey.get("KeyG")?.name).toBe(night.actions.result.name);
});

it("opens the lantern's levels on U", () => {
    expect(byKey.get("KeyU")?.name).toBe(lanterns.actions.ladder.name);
});

it("takes the hammer's take-down on Y, and leaves K free, since the wheel's hub holds the facing", () => {
    expect(byKey.get("KeyY")?.name).toBe(homes.actions.takeDown.name);
    expect(byKey.get("KeyK")).toBeUndefined();
});

it("names every key a player presses in a section of the Controls list, and leaves the menu, its Back, the overlays and the play check's lens switch to Other", () => {
    const listed = new Set(
        keySections.flatMap(({ rows }) =>
            rows.flatMap(({ handles }) =>
                (handles ?? []).map(({ name }) => name),
            ),
        ),
    );
    const flying = ["forward", "back", "left", "right", "climbUp", "climbDown"];
    const other = game.composition.bindings.bindings
        .filter(({ name, keys }) => keys.length > 0 && !listed.has(name))
        .map(({ name }) => name)
        .filter((name) => !flying.includes(name));

    expect(other.sort()).toEqual(
        [
            engineActions.menu.name,
            engineActions.cancel.name,
            engineActions.performanceStats.name,
            engineActions.orbitLeft.name,
            engineActions.orbitRight.name,
        ].sort(),
    );
});

it("lays the Controls list out as the game's controls() gives it, the mouse's buttons and R's two uses in Hands", () => {
    //  What `controls()` recorded for the page, off its public fields.
    const listed = game.composition.listed.find(
        ({ name }) => name === "controls",
    ) as
        | Record<
              symbol,
              {
                  keySections: {
                      heading: string;
                      rows: { displayName?: string; keys?: string[] }[];
                  }[];
              }
          >
        | undefined;
    const layout = listed?.[Symbol.for("spawnite.pluginPageOptions")];
    expect(layout?.keySections.map(({ heading }) => heading)).toEqual(
        keySections.map(({ heading }) => heading),
    );
    const hands = layout?.keySections.find(
        ({ heading }) => heading === "Hands",
    );
    expect(
        hands?.rows.flatMap((row) =>
            row.keys ? [[row.displayName, ...row.keys].join(" ")] : [],
        ),
    ).toEqual([
        "Fire MouseLeft",
        "Aim MouseRight",
        "Use the item in hand, held MouseLeft",
    ]);
    expect(hands?.rows.map(({ displayName }) => displayName)).toContain(
        "Reload, held for the next round, or turn the hammer's piece",
    );
});

it.each([
    ["Quick item, held for the wheel", "KeyQ"],
    ["Reload, held for the next round, or turn the hammer's piece", "KeyR"],
    ["Interact, open your lantern, and get a friend up", "KeyE"],
    ["Inventory", "Tab"],
    ["Lantern levels", "KeyU"],
] as const)("names the row %s for the binding that holds %s", (label, key) => {
    const row = keySections
        .flatMap(({ rows }) => rows)
        .find(({ displayName }) => displayName === label);
    expect(row?.handles?.map(({ name }) => name)).toEqual([
        byKey.get(key)?.name,
    ]);
});
