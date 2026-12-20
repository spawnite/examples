// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { InputType, RespawningTrait, type InputHandle } from "@spawnite/engine";
import { comboBurst } from "../../../src/combat/comboBurst";
import { dashCut } from "../../../src/combat/dashCut";
import { hopStrike } from "../../../src/combat/hopStrike";
import { SkillName } from "../../../src/combat/skillHits";
import { skillRows } from "../../../src/combat/skills";
import { skillWheel } from "../../../src/combat/skillWheel";
import { skyfall } from "../../../src/combat/skyfall";
import { skillsSwitch, swordplay } from "../../../src/combat/swordplay";
import { tripleSlash } from "../../../src/combat/tripleSlash";
import { WeaponName, weapons } from "../../../src/combat/weapons";
import { SkillBar, slashSlotClass } from "../../../src/combat/views/SkillBar";
//  Read from disk, since the test run empties an imported sheet.
const skillBarCss = readFileSync(
    new URL("../../../src/combat/skillBar.css", import.meta.url),
    "utf8",
);

/** The switch the bar met, put back after each test. */
const farmSkills = skillsSwitch.isOn;

//  The engine's primitives draw into its HUD's portal, which this page
//  has none of: here each is the element it stands for, and a Tap is a
//  plain box, since its own tests hold its press.
const held: unknown[] = [];
//  The input in hand, and the weapon a stand-in character holds, which the
//  bar's frame reads once `frame` runs it; no weapon, no character.
//  The stand-in's every trait reads as its weapon, which leaves the
//  combo's stacks out, so the burst stays unused.
const { preferred, readStandInTrait } = vi.hoisted(() => {
    const preferred = {
        input: "keyboard-and-mouse",
        weapon: undefined as string | undefined,
        //  `has` answers for the traits the stand-in holds, which a test
        //  sets: none by default.
        character: {} as { has?: (trait: unknown) => boolean },
        frame: undefined as (() => void) | undefined,
    };
    //  `readTrait` is generic over the trait, which a wrapper cannot keep,
    //  so each mock passes it cast to this untyped shape.
    const readStandInTrait =
        (readTrait: (entity: never, trait: never) => unknown) =>
        (entity: never, trait: never) =>
            entity === preferred.character
                ? { held: preferred.weapon }
                : readTrait(entity, trait);
    return { preferred, readStandInTrait };
});
vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return { ...core, readTrait: readStandInTrait(core.readTrait as never) };
});
vi.mock("@spawnite/engine/cooldowns", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/cooldowns")>()),
    findCooldown: () => undefined,
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    type Props = { className?: string; children?: ReactNode };
    const element =
        (tag: string) =>
        ({ className, children }: Props) =>
            createElement(tag, { className }, children);
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        Hud: element("div"),
        Panel: element("div"),
        //  As the engine's Tap: a press holds its skill's input, and a
        //  hidden one stays mounted, holding its input's place.
        Tap: ({
            className,
            input,
            hidden,
            children,
        }: Props & { input: InputHandle; hidden?: boolean }) =>
            createElement(
                "button",
                { className, hidden, onClick: () => held.push(input) },
                children,
            ),
        Text: element("span"),
        Image: ({ src, className }: Props & { src: string }) =>
            createElement("img", { src, className }),
        Button: ({
            className,
            onPress,
            children,
        }: Props & { onPress: () => void }) =>
            createElement("button", { className, onClick: onPress }, children),
        InputPrompt: ({
            input,
            className,
        }: {
            input: InputHandle;
            className?: string;
        }) => createElement("span", { className, "data-input": input.name }),
        usePreferredInput: () => preferred.input,
        useWorld: () => ({}),
        //  The world reads run on the stand-in world: the bench's sword,
        //  the dash's switch and each skill's.
        useWorldRead: (read: () => unknown) => read(),
        readLocalCharacter: () => preferred.weapon && preferred.character,
        readTrait: readStandInTrait(engine.readTrait as never),
        readTickIndex: () => 0,
        readWorldTick: () => 0,
        setInput: (handle: unknown, isDown: boolean) => {
            if (isDown) held.push(handle);
        },
    };
});
vi.mock("../../../src/farm/benchWeapons", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/farm/benchWeapons")
    >()),
    isSwordCrafted: () => true,
}));
vi.mock("@react-three/fiber", () => ({
    extend: () => undefined,
    useFrame: (frame: () => void) => {
        preferred.frame = frame;
    },
}));

(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
    //  Every skill on, as Gatewick turns them on.
    skillsSwitch.isOn = () => true;
    preferred.input = InputType.KeyboardAndMouse;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<SkillBar />));
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
    held.length = 0;
    preferred.weapon = undefined;
    delete preferred.character.has;
    skillsSwitch.isOn = farmSkills;
});

//  The farm's dodge is the dash with its cut off, so its button stays.
it("draws the dash alone while every skill's switch is off", () => {
    skillsSwitch.isOn = () => false;
    act(() => root.render(<SkillBar />));
    const slots = Array.from(host.querySelectorAll(".skill-slot"));
    expect(slots).toHaveLength(1);
    expect(slots[0].classList.contains("skill-slot-dash")).toBe(true);
});

//  The farm switches the slash and the spin on and keeps its dash a
//  dodge, whose cut is off.
it("draws the skills switched on beside the dash while its cut is off", () => {
    skillsSwitch.isOn = (_world, skill) => skill !== SkillName.DashCut;
    act(() => root.render(<SkillBar />));
    expect(readCaps()).toEqual([{ key: "Shift" }, { key: "F" }, { key: "R" }]);
    expect(host.querySelector(".skill-slot-dash")).not.toBeNull();
    expect(host.querySelector(".skill-slot-slash")).not.toBeNull();
});

//  A Tap's keyboard or switch press lets go at once and drops a charge, so
//  the spin keeps a button of its own for them, which holds R as the wheel
//  does until the charge is ready.
it("holds the spin's input from the spin's own button", () => {
    const buttons = host.querySelectorAll("button.skill-slot-cast");
    expect(buttons).toHaveLength(1);
    //  The spin's picture, as the held slot beside it draws it.
    const spin = skillRows.find((row) => row.name === SkillName.Spin);
    expect(buttons[0].querySelector("img")?.getAttribute("src")).toContain(
        spin?.icon,
    );
    act(() => (buttons[0] as HTMLButtonElement).click());
    expect(held).toEqual([swordplay.inputs.spin]);
});

/** The bar's stylesheet's rules, as the browser parses them. jsdom
 *  matches no media query, so a test reads a touch screen's rules here. */
function readSkillBarRules() {
    const style = document.createElement("style");
    //  Read from disk: the test run turns a stylesheet's import into
    //  nothing.
    style.textContent = readFileSync(
        new URL("../../../src/combat/skillBar.css", import.meta.url),
        "utf8",
    );
    document.head.append(style);
    const rules = Array.from(style.sheet?.cssRules ?? []);
    style.remove();
    return rules;
}

/** The declarations of the rule for exactly `selector`, at the sheet's top
 *  or under the media query `media`. */
function readRuleStyle(selector: string, media?: string) {
    const rules = readSkillBarRules();
    const scope = media
        ? rules
              .filter(
                  (rule): rule is CSSMediaRule => rule instanceof CSSMediaRule,
              )
              .filter((rule) => rule.conditionText === media)
              .flatMap((rule) => Array.from(rule.cssRules))
        : rules;
    return scope
        .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
        .find((rule) => rule.selectorText === selector)?.style;
}

//  A touch screen swaps the held spin's Tap for its cast button, a plain
//  button with a least width of its own, which large text grew past the
//  slot's: the slot's rule holds it to the dash's square.
it("shows the spin's cast button on a touch screen, sized by the slot's rule as the dash's Tap is", () => {
    const cast = host.querySelector("button.skill-slot-cast");
    const dash = host.querySelector(".skill-slot-dash");
    expect(cast?.classList.contains("skill-slot")).toBe(true);
    expect(dash?.classList.contains("skill-slot")).toBe(true);
    expect(
        readRuleStyle(
            ':root:not([data-input="gamepad"]) .skill-slot.skill-slot-cast',
            "(pointer: coarse)",
        )?.display,
    ).toBe("flex");
    const slot = readRuleStyle(".skill-slot");
    expect(slot?.width).toBe(slot?.height);
    expect(slot?.minWidth).toMatch(/^0(px)?$/);
});

//  A press while the farmer is down does nothing, so the bar leaves the
//  fall's card to read alone, as Hades' and Diablo IV's death screens do.
//  Each Tap stays mounted, hidden, so the engine's own touch button for
//  its input stays away too.
it("hides every tile while the player's character waits to come back", () => {
    preferred.weapon = WeaponName.Sword;
    preferred.character.has = (trait) => trait === RespawningTrait;
    act(() => root.render(<SkillBar />));
    const slots = Array.from(
        host.querySelectorAll<HTMLButtonElement>(".skill-slot"),
    );
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.filter((slot) => !slot.hidden)).toEqual([]);
});

it("holds the multi slash's input from its slot on the bar, and no other skill's", () => {
    const slot = host.querySelector<HTMLButtonElement>(`.${slashSlotClass}`);
    act(() => slot?.click());
    expect(held).toEqual([tripleSlash.inputs.slash]);
});

const readCaps = () =>
    Array.from(host.querySelectorAll(".skill-key"), (cap) =>
        cap instanceof HTMLElement && cap.dataset.input !== undefined
            ? { pad: cap.dataset.input }
            : { key: cap.textContent },
    );

//  Hades and Diablo IV swap their skill prompts to the pad's buttons once a
//  pad is in hand, so each cap names what casts its skill on the pad.
//  The farm binds the bench card's three sword skills alone, and the
//  wheel's slot stands where its view does, as Gatewick mounts it.
it("names each of the farm's sword skills' pad control while a pad is in hand", () => {
    preferred.input = InputType.Gamepad;
    act(() => root.render(<SkillBar />));
    const withoutWheel = readCaps();
    act(() => root.render(<SkillBar isWheelShown />));
    const skills = [
        dashCut.inputs.dash,
        tripleSlash.inputs.slash,
        swordplay.inputs.spin,
    ];
    expect(withoutWheel).toEqual(skills.map((input) => ({ pad: input.name })));
    expect(readCaps()).toEqual(
        [...skills, skillWheel.inputs.open].map((input) => ({
            pad: input.name,
        })),
    );
});

//  G already switches the stance and C the walk, so the dash, the slash
//  and the spin sit on Shift, F and R.
it("keeps each skill's farm key on the keyboard", () => {
    expect(readCaps()).toEqual([{ key: "Shift" }, { key: "F" }, { key: "R" }]);
});

//  The staff's skills share the sword's pad buttons, so each row's cap
//  names the input the pad presses for it, which holds a pad button.
it("names the pad input that casts each skill, the staff's among them", () => {
    const padInputs = Object.fromEntries(
        skillRows.map((row) => [row.name, row.padInput ?? row.input]),
    );
    expect(padInputs).toEqual({
        [SkillName.DashCut]: dashCut.inputs.dash,
        [SkillName.Blink]: dashCut.inputs.dash,
        [SkillName.Rootcleaver]: weapons.inputs.skill,
        [SkillName.TripleSlash]: tripleSlash.inputs.slash,
        [SkillName.FireBolt]: weapons.inputs.skill,
        [SkillName.RuneCircle]: swordplay.inputs.spin,
        [SkillName.ChainBolt]: tripleSlash.inputs.slash,
        [SkillName.Spin]: swordplay.inputs.spin,
        [SkillName.Skyfall]: skyfall.inputs.fall,
        [SkillName.HopStrike]: hopStrike.inputs.strike,
        [SkillName.ComboBurst]: comboBurst.inputs.burst,
    });
    for (const input of Object.values(padInputs))
        expect(input.gamepad?.length, input.name).toBeGreaterThan(0);
});

//  The engine's Tap draws its cooldown rim after its children, so a cap
//  with no stacking order of its own lies under the rim's frame. Each of
//  the bar's own caps is read, with a rim put after it as the Tap puts it.
it("stands each key's cap over the cooldown rim", () => {
    const style = document.createElement("style");
    style.textContent = skillBarCss;
    document.head.append(style);
    onTestFinished(() => style.remove());
    const slots = [...host.querySelectorAll(".skill-slot")].filter((slot) =>
        slot.querySelector(".skill-key"),
    );
    const readZ = (part: Element) => Number(getComputedStyle(part).zIndex) || 0;
    const stacking = slots.map((slot) => {
        const rim = document.createElement("span");
        rim.dataset.cooldown = "";
        rim.className = "cooldown-rim absolute inset-0";
        slot.append(rim);
        const cap = slot.querySelector(".skill-key") ?? rim;
        return readZ(cap) > readZ(rim);
    });

    expect(stacking).toEqual([true, true, true]);
});
