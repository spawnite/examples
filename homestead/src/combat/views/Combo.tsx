import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { down, shatter, upgrade } from "@spawnite/assets/sounds";
import {
    Emitter,
    Hud,
    Image,
    Panel,
    PanelVariant,
    playSound,
    readTrait,
    Slot,
    Text,
    useCharacter,
    useWorldRead,
    type CharacterViewProps,
    type Entity,
} from "@spawnite/engine";
import {
    CharacterSprite,
    SpriteBlendMode,
    SpriteShadowCasting,
    type CharacterSpriteProps,
} from "@spawnite/engine/2d";
import { comboColors, ComboTrait, comboTuning, readComboLevel } from "../combo";
import { hitEffects } from "../hitFeel";
import { Color, Quaternion, type Group } from "three";
import { particles } from "../kits/diorama-village";
import { isReduced } from "./Rootcleaver";
import { useNumberFace } from "./numberFace";
import { WeaponTrait } from "../weapons";
import {
    findSwing,
    SwingName,
    SwordTrait,
    type SwordState,
} from "../swordplay";
import { bottomOrder } from "../../farm/prompt";
import "../combo.css";

/** How the count leaves: not at all, broken by a blow, or run out. */
export enum ComboExit {
    None = "",
    Broken = "combo-broken",
    RunOut = "combo-run-out",
    /** Spent by a skill, such as the burst, which plays its own moment. */
    Spent = "combo-spent",
}

/** What the count shows: the stacks, and how it leaves, if it does. */
export interface ComboShown {
    stacks: number;
    exit: ComboExit;
}

/** The combo as the counter last read it; `breaks` below 0 before the
 *  first read, so a loss from before the page opened never shows. */
export interface ComboSeen {
    stacks: number;
    /** The blows landed, which start the moment over at the lock's last
     *  stack too, where the stacks hold still. */
    blows: number;
    breaks: number;
    runOuts: number;
    spends: number;
}

/** What the counter shows after reading `combo`, or null where nothing
 *  it draws changed. Writes the read into `seen`. */
export function trackCombo(
    seen: ComboSeen,
    combo: ComboSeen,
): ComboShown | null {
    if (seen.breaks < 0) {
        seen.breaks = combo.breaks;
        seen.runOuts = combo.runOuts;
        seen.spends = combo.spends;
    }
    const isBroken = combo.breaks > seen.breaks;
    const isRunOut = combo.runOuts > seen.runOuts;
    const isSpent = combo.spends > seen.spends;
    let shown: ComboShown | null = null;
    if (
        combo.stacks > 0 &&
        (combo.stacks !== seen.stacks ||
            combo.blows !== seen.blows ||
            isBroken ||
            isRunOut)
    )
        shown = { stacks: combo.stacks, exit: ComboExit.None };
    else if (isBroken) shown = { stacks: seen.stacks, exit: ComboExit.Broken };
    else if (isRunOut) shown = { stacks: seen.stacks, exit: ComboExit.RunOut };
    else if (isSpent) shown = { stacks: seen.stacks, exit: ComboExit.Spent };
    seen.stacks = combo.stacks;
    seen.blows = combo.blows;
    seen.breaks = combo.breaks;
    seen.runOuts = combo.runOuts;
    seen.spends = combo.spends;
    return shown;
}

/** The adventurer's blade beside the count at `stacks`, under the public
 *  folder: its spark a step brighter at each level. Its source is
 *  `art/combo.px.js`. */
export const readComboIcon = (stacks: number) =>
    `combo/blade-${readComboLevel(stacks)}.png`;

/** The count's colour when a blow breaks it. */
const brokenColor = "#8a8378";

/** What the count sounds like as it grows, breaks and runs out. */
export const comboSounds: readonly string[] = [down, shatter, upgrade];

function playComboSound(shown: ComboShown, levelBefore: number) {
    if (!hitEffects.sound) return;
    if (shown.exit === ComboExit.Broken)
        playSound(shatter, { pitch: [0.8, 0.9], volume: 0.5 });
    else if (shown.exit === ComboExit.RunOut)
        playSound(down, { pitch: [0.95, 1.05], volume: 0.3 });
    else {
        const level = readComboLevel(shown.stacks);
        if (level > levelBefore)
            playSound(upgrade, { pitch: 0.9 + level * 0.12, volume: 0.45 });
    }
}

//  Devil May Cry's and Arkham's counts stand apart from the health and
//  leave with the combo; here it stands low in the screen's middle, under
//  the fight: a monster's numbers rise from its head over the middle of
//  the screen, so a count lower down sits under them.
//  ponytail: the farm's hook in the combat code, kept to the Panel: the
//  count stands first in the bottom slot's stack, over the skill bar the
//  farm lifts above a phone's move stick, rather than at a share of the
//  screen's height, which landed on the bar's buttons.
/** The combo's count low in the middle of the screen, above the bottom
 *  slot's stack: a pop on each blow,
 *  a line under it that shortens as the moment runs out, the level's
 *  colour, a quick break when a blow takes it and a fade when it runs out.
 *  It draws again only when a blow lands or a loss comes, and the line
 *  shortens by a CSS animation started at each blow. */
export function ComboCounter() {
    const character = useCharacter();
    const combo = useWorldRead(() => {
        const read = character && readTrait(character, ComboTrait);
        return {
            stacks: read?.stacks ?? 0,
            blows: read?.landed ?? 0,
            breaks: read?.breaks ?? 0,
            runOuts: read?.runOuts ?? 0,
            spends: read?.spends ?? 0,
        };
    });
    const seenRef = useRef<ComboSeen>({
        stacks: 0,
        blows: 0,
        breaks: -1,
        runOuts: -1,
        spends: -1,
    });
    const [shown, setShown] = useState<ShownCount | null>(null);
    useNumberFace();
    useEffect(() => {
        const levelBefore = readComboLevel(seenRef.current.stacks);
        const next = trackCombo(seenRef.current, combo);
        if (!next) return;
        playComboSound(next, levelBefore);
        setShown({ ...next, blows: combo.blows });
    }, [combo]);
    //  Gone with the exit's last frame: it holds its end, unseen, until the
    //  next combo.
    if (!shown) return null;
    return <ComboCount shown={shown} />;
}

/** What the count draws: the stacks, how it leaves and the blows, whose
 *  change pops it again. */
export type ShownCount = ComboShown & Pick<ComboSeen, "blows">;

/** What `ComboCount` takes. */
interface ComboCountProps {
    shown: ShownCount;
}

/** The count as `ComboCounter` draws it, first in the bottom slot's stack:
 *  its digits and blade, and the line that shortens under them. */
export function ComboCount({ shown }: ComboCountProps) {
    const popKey = `${shown.stacks}-${shown.blows}`;
    const isBroken = shown.exit === ComboExit.Broken;
    const color = isBroken
        ? brokenColor
        : comboColors[readComboLevel(shown.stacks)];
    return (
        <Hud>
            <Panel
                slot={Slot.Bottom}
                variant={PanelVariant.Bare}
                order={bottomOrder.combo}
                className="pointer-events-none relative h-0"
            >
                <Text
                    as="div"
                    className={`combo-counter${isReduced() ? " combo-still" : ""}`}
                >
                    <Text as="div" className={shown.exit}>
                        <Text
                            as="div"
                            key={popKey}
                            className="combo-count combo-pop"
                            style={{ color }}
                        >
                            <Image
                                src={`${import.meta.env.BASE_URL}${readComboIcon(shown.stacks)}`}
                                label=""
                                className={
                                    isBroken
                                        ? "combo-icon combo-dim"
                                        : "combo-icon"
                                }
                            />
                            {shown.stacks}
                        </Text>
                        <Text
                            as="div"
                            key={`line${popKey}`}
                            className="combo-time combo-drain"
                            style={{
                                background: color,
                                animationDuration: `${comboTuning.stackSeconds}s`,
                            }}
                        >
                            {null}
                        </Text>
                    </Text>
                </Text>
            </Panel>
        </Hud>
    );
}

//  Monster Hunter's long sword glows white, yellow then red as its spirit
//  gauge climbs, and Devil May Cry's Red Queen burns brighter at each
//  level it is revved (from memory). The adventurer's blade is a warm
//  cream, so a cue in the count's own pale colours vanished into it at
//  play size: the weapon takes deep, saturated ones instead, a cool blue
//  below the first level, beating faster and raising more embers at each.
/** The weapon's colour at each level: the levels' hues made deep, and
 *  an ice blue below the first, all far from the lit blade's cream. */
export const weaponCueColors = ["#6fc8ff", "#ffa514", "#ff5522", "#a86bff"];
/** The weapon's beat: seconds between beats at each level, and the share
 *  of the way a beat moves the tinted blade's colour toward the level's,
 *  a few percent of its brightness, seen only when looked for. */
export const weaponCueBeat = {
    beatSeconds: [2.4, 2, 1.6, 1.2],
    flashShare: 0.06,
};
const { beatSeconds } = weaponCueBeat;
/** The embers rising off the character at each level, as a share of the
 *  kit's ember rate: about 3, 6, 10 and 17 a second. */
const emberRates = [0.15, 0.3, 0.5, 0.8];
/** The embers' colours, past white so the bloom lifts them as the kit's
 *  own embers are lifted. */
const emberColors = weaponCueColors.map((color) =>
    new Color(color).multiplyScalar(2.5),
);

//  ponytail: a smaller, unprimed copy of the kit's embers; an Emitter
//  option for the start size would drop the copy.
const weaponEmbers = structuredClone(particles.embers);
weaponEmbers.object.ps.prewarm = false;
weaponEmbers.object.ps.startSize = { type: "IntervalValue", a: 0.06, b: 0.1 };

/** Every effect the combo plays that the kit's own list lacks, which the
 *  scene's `Particles` must hold. */
export const comboEffects: readonly object[] = [weaponEmbers];

/** The beat of the combo's moment, counted from its last stack, at
 *  `level` with `secondsLeft`: a number, so a frame's read allocates
 *  nothing. */
const readBeat = (level: number, secondsLeft: number) =>
    Math.floor(
        Math.max(0, comboTuning.stackSeconds - secondsLeft) /
            beatSeconds[level],
    );

/** The weapon's cue at `stacks` with `secondsLeft` of the moment: its
 *  colour, how much of it shows between beats, the seconds of each beat,
 *  which beat it is on and the embers rising off the character; null
 *  with no combo. */
export function readWeaponCue(stacks: number, secondsLeft: number) {
    if (stacks <= 0) return null;
    const level = readComboLevel(stacks);
    return {
        color: weaponCueColors[level],
        flashColor: flashColors[level],
        opacity: 0.3 + level * 0.1,
        pulseSeconds: beatSeconds[level],
        pulse: readBeat(level, secondsLeft),
        embers: emberRates[level],
    };
}

/** The sword layer's mean opaque texel, read off its sheet.
 *  ponytail: one mean for every weapon layer; the staff's own once its
 *  cue should differ. */
const bladeMean = new Color("#8c847c");
/** Each level's beat colour: the tinted blade, a share of the way to the
 *  level's colour. */
const flashColors = weaponCueColors.map((color) =>
    bladeMean
        .clone()
        .multiply(new Color(color))
        .lerp(new Color(color), weaponCueBeat.flashShare),
);
const luminance = ({ r, g, b }: Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** How much a beat lifts the weapon's mean brightness, as a share of its
 *  brightness between beats: the cue's copy, tinted and drawn at its
 *  opacity over the blade, mixed to its flash colour at the beat. */
export function measureWeaponCueSwing(
    cue: NonNullable<ReturnType<typeof readWeaponCue>>,
) {
    const tinted = luminance(bladeMean.clone().multiply(new Color(cue.color)));
    const blade = luminance(bladeMean) * (1 - cue.opacity);
    const rest = blade + tinted * cue.opacity;
    const peak = blade + luminance(cue.flashColor) * cue.opacity;
    return (peak - rest) / rest;
}

/** The cue's level and beat in one number, -1 with no combo or with the
 *  weapon put away. */
export function readWeaponCueKey(entity: Entity) {
    const combo = readTrait(entity, ComboTrait);
    if (!combo || combo.stacks <= 0) return -1;
    if (!readTrait(entity, WeaponTrait)?.isDrawn) return -1;
    const level = readComboLevel(combo.stacks);
    return level * 1e4 + readBeat(level, combo.secondsLeft);
}

/** The held weapon while a combo runs: its own frames again over it in
 *  the level's deep colour, a beat that floods it with that colour and
 *  fades, and embers rising off the character, more at each level. React
 *  draws it again only on a beat, a stack or a level; `layer` picks the
 *  frame as the weapon layer the character holds does, and the engine
 *  starts it on that layer's frame. */
export function WeaponCue({
    entity,
    layer,
}: Pick<CharacterViewProps, "entity"> & {
    layer: Pick<CharacterSpriteProps<string>, "sheet" | "directions" | "clips">;
}) {
    const key = useWorldRead(() => readWeaponCueKey(entity));
    //  The flash plays on each beat after a combo's first, so the count
    //  only climbs. Kept in state, so a render run twice counts once.
    const [beats, setBeats] = useState({ key, plays: 0 });
    if (beats.key !== key)
        setBeats({
            key,
            plays: beats.plays + (key >= 0 && beats.key >= 0 ? 1 : 0),
        });
    const { plays } = beats;
    const combo = key < 0 ? null : readTrait(entity, ComboTrait);
    const cue = combo && readWeaponCue(combo.stacks, combo.secondsLeft);
    const reduced = isReduced();
    if (!combo || !cue) return null;
    return (
        <>
            <CharacterSprite
                entity={entity}
                {...layer}
                upright
                lean={0}
                blend={SpriteBlendMode.Alpha}
                lit
                tint={cue.color}
                opacity={cue.opacity}
                flash={
                    reduced
                        ? undefined
                        : {
                              color: cue.flashColor,
                              durationSeconds: cue.pulseSeconds * 0.8,
                              plays,
                          }
                }
                castShadow={SpriteShadowCasting.Layer}
                sortingOrder={2}
            />
            {!reduced && (
                <group position={[0, 0.5, 0]}>
                    <Emitter
                        effect={weaponEmbers}
                        color={emberColors[readComboLevel(combo.stacks)]}
                        rateMultiplier={cue.embers}
                        scale={0.8}
                    />
                </group>
            )}
        </>
    );
}

//  A Link to the Past's blade glints and Hades' charged specials draw
//  light to the fighter while held (from memory). The body's rows draw
//  the sword through the hold, so the spin's charge, its build-up, is
//  gold embers rising off the character, thickening as it fills, until
//  the ready flash.
/** The spin's charge: the embers' colour, past white so the bloom lifts
 *  them, metres over the feet, their rate at the ready as a share of the
 *  kit's ember rate, about 60 a second, their size, and the steps the rate
 *  rises in, each a draw. */
export const spinChargeLook = {
    color: new Color("#ffcf3a").multiplyScalar(2.5),
    height: 0.5,
    rate: 3,
    scale: 1.3,
    steps: 6,
};

/** The share of the spin's charge for `sword`, 0 to 1 at the ready: 0
 *  outside a charge or while a move still plays. */
export function readSpinChargeShare(
    sword: Pick<SwordState, "isCharging" | "swing" | "heldSeconds">,
) {
    if (!sword.isCharging || sword.swing > 0) return 0;
    const charge = findSwing(SwingName.Spin)?.chargeSeconds ?? 1;
    return Math.min(1, sword.heldSeconds / charge);
}

/** The step of the spin's charge for `sword`: 0 outside a charge or while
 *  a move still plays, else 1 up to `spinChargeLook.steps` at the ready. */
export function readSpinChargeStep(
    sword: Pick<SwordState, "isCharging" | "swing" | "heldSeconds">,
) {
    if (!sword.isCharging || sword.swing > 0) return 0;
    const { steps } = spinChargeLook;
    return 1 + Math.floor(readSpinChargeShare(sword) * (steps - 1) + 1e-6);
}

/** The embers' rate at charge `step`, a share of the kit's, rising with
 *  each step, and half that when the player asked for fewer effects. */
export function readSpinChargeRate(step: number, isReduced: boolean) {
    if (step === 0) return 0;
    const { rate, steps } = spinChargeLook;
    return ((isReduced ? 0.5 : 1) * rate * step) / steps;
}

//  Hades II rings its Omega moves' charge round Melinoe and Lost Ark fills
//  a bar at the fighter (from memory): the ring at the feet says how close
//  the spin is, which the embers alone did not. A cue, so fewer effects keeps
//  it whole.
/** The spin's ring at the feet: its radii and its lift over the feet in
 *  metres, the segments a whole
 *  ring holds, which its arc fills in, the gold arc's colour, past white
 *  so the bloom lifts it, and the dark track under it that shows the
 *  empty share and keeps the gold apart from sand. */
export const spinChargeRingLook = {
    inner: 0.5,
    outer: 0.62,
    segments: 64,
    lift: 0.04,
    color: new Color("#ffcf3a").multiplyScalar(2),
    track: "#1a1206",
    trackOpacity: 0.45,
};

/** The name of the ring's gold fill, as a test finds it beside the track. */
export const spinChargeFillName = "spin-charge-fill";

//  One rather than one per frame.
const bodyTurn = new Quaternion();

/** Gold embers off the character while the spin charges, more at each
 *  step, over a ring at the feet whose gold arc fills clockwise from the
 *  top as the charge does. */
export function SpinChargeCue({ entity }: Pick<CharacterViewProps, "entity">) {
    const step = useWorldRead(() => {
        const sword = readTrait(entity, SwordTrait);
        return sword ? readSpinChargeStep(sword) : 0;
    });
    const { segments } = spinChargeRingLook;
    const holderRef = useRef<Group>(null);
    //  The ring lies in the world's axes, its start at the top of the
    //  screen, whichever way the body the view hangs under faces.
    useFrame(() => {
        const holder = holderRef.current;
        if (holder?.parent)
            holder.quaternion
                .copy(holder.parent.getWorldQuaternion(bodyTurn))
                .invert();
    });
    const filled = useWorldRead(() => {
        const sword = readTrait(entity, SwordTrait);
        return sword ? Math.round(readSpinChargeShare(sword) * segments) : 0;
    });
    if (step === 0) return null;
    const { color, height, scale } = spinChargeLook;
    const ring = spinChargeRingLook;
    const arc = (2 * Math.PI * filled) / segments;
    return (
        <>
            <group position={[0, height, 0]}>
                <Emitter
                    effect={weaponEmbers}
                    color={color}
                    rateMultiplier={readSpinChargeRate(step, isReduced())}
                    scale={scale}
                />
            </group>
            {/* ponytail: a ring filled from a share belongs beside the
                engine's SpellRing and can move there once that support exists. */}
            <group ref={holderRef}>
                {/* In the transparent pass the track draws first, then the
                    gold, whatever their depths; the character's frame drew
                    before them, so depth keeps its feet over the ring. */}
                <group position={[0, ring.lift, 0]} rotation-x={-Math.PI / 2}>
                    <mesh renderOrder={-2}>
                        <ringGeometry
                            args={[ring.inner, ring.outer, segments]}
                        />
                        <meshBasicMaterial
                            color={ring.track}
                            transparent
                            opacity={ring.trackOpacity}
                            depthWrite={false}
                        />
                    </mesh>
                    {filled > 0 && (
                        //  Laid flat, an angle's start at a quarter turn is the
                        //  ring's top on screen, and its end walks clockwise.
                        <mesh name={spinChargeFillName} renderOrder={-1}>
                            <ringGeometry
                                args={[
                                    ring.inner,
                                    ring.outer,
                                    filled,
                                    1,
                                    Math.PI / 2 - arc,
                                    arc,
                                ]}
                            />
                            <meshBasicMaterial
                                color={ring.color}
                                toneMapped={false}
                                transparent
                                depthWrite={false}
                            />
                        </mesh>
                    )}
                </group>
            </group>
        </>
    );
}
