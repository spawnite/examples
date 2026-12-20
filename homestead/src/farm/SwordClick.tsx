import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { Raycaster, Vector2 } from "three";
import {
    findInteractableUnderRay,
    Hud,
    isInputTaken,
    Image,
    InputPrompt,
    InputType,
    Panel,
    PanelVariant,
    readLocalCharacter,
    readTrait,
    registerClickClaim,
    RespawningTrait,
    setInput,
    Slot,
    Tap,
    Text,
    usePreferredInput,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { swordplay } from "../combat/swordplay";
import { findWeapon, WeaponName } from "../combat/weapons";
import { isSwordCrafted, SwordStanceTrait } from "./benchWeapons";
import { create } from "zustand";
import { farmPromptClass } from "./prompt";
//  The skill bar's look, which Homestead's own sheet lacks.
import "../combat/skillBar.css";

/** Whether a skill bar holds the Attack button beside the dash, so
 *  `SwordClick` stands none of its own, and whether a `SwordClick` is
 *  mounted, without which a bar draws no Attack: a scene that mounts the
 *  skill wheel in its place shows none. */
export const useAttackInBar = create<{
    isInBar: boolean;
    isClickMounted: boolean;
}>(() => ({
    isInBar: false,
    isClickMounted: false,
}));

interface SwordClickProps {
    /** Whether a click on a thing to press, a person, a door or a board,
     *  walks to it and presses it rather than swinging: on a map where
     *  nothing fights, where the same button talks. */
    clickPresses?: boolean;
}

/** Whether a pointer press may swing: the left mouse button, and not
 *  while a panel such as the Book holds the input, as the engine's own
 *  click refuses then. */
export function isSwordPress({
    pointerType,
    button,
}: Pick<PointerEvent, "pointerType" | "button">) {
    return pointerType === "mouse" && button === 0 && !isInputTaken();
}

//  Written in place on each press.
const caster = new Raycaster();
const pointer = new Vector2();

/** The left button's press swings the sword while the click's stance is
 *  on, and walks and presses as ever while it is off. The skill wheel
 *  holds the attack on the same button where a map mounts it; the farm
 *  mounts no wheel, so this holds it alone. On a touch screen, once the bench has made the
 *  sword, an Attack button at the bottom centre, the weapon's picture,
 *  swings it. A mouse swings on the left button alone, so a computer
 *  draws no button. A pad swings it on its West button. With
 *  `clickPresses`, a click on a thing to press leaves it to the engine's
 *  click, which walks to it and presses it, and swings nothing, as the
 *  engine's `findInteractableUnderRay` picks it. */
export function SwordClick({ clickPresses = false }: SwordClickProps) {
    const world = useWorld();
    const canvas = useThree((state) => state.gl.domElement);
    const camera = useThree((state) => state.camera);
    const hasSword = useWorldRead(() => isSwordCrafted(world));
    useEffect(() => {
        const isReady = () => {
            const character = readLocalCharacter(world);
            return (
                !!character && !!readTrait(character, SwordStanceTrait)?.isReady
            );
        };
        //  Whether the last press went down on a thing to press, which
        //  the click after it reads, so the press and the claim agree.
        let isOnThing = false;
        const press = (event: PointerEvent) => {
            isOnThing = false;
            if (!isSwordPress(event) || !isReady()) return;
            if (clickPresses) {
                const box = canvas.getBoundingClientRect();
                pointer.set(
                    ((event.clientX - box.left) / box.width) * 2 - 1,
                    -((event.clientY - box.top) / box.height) * 2 + 1,
                );
                caster.setFromCamera(pointer, camera);
                isOnThing = !!findInteractableUnderRay(world, caster.ray, {
                    camera,
                });
            }
            if (!isOnThing) setInput(swordplay.inputs.attack, true);
        };
        const release = (event: PointerEvent) => {
            if (event.pointerType === "mouse" && event.button === 0)
                setInput(swordplay.inputs.attack, false);
        };
        canvas.addEventListener("pointerdown", press);
        window.addEventListener("pointerup", release);
        const dispose = registerClickClaim(
            world,
            (_ray, { pointerType }) =>
                pointerType === "mouse" && isReady() && !isOnThing,
        );
        return () => {
            canvas.removeEventListener("pointerdown", press);
            window.removeEventListener("pointerup", release);
            dispose();
        };
    }, [canvas, camera, world, clickPresses]);
    //  A finger's press turns to the nearest enemy in reach, a mouse's to
    //  its pointer and a pad's along its stick, as swordplay reads it.
    const isTouch = usePreferredInput() === InputType.Touch;
    useEffect(() => {
        setInput(swordplay.inputs.nearestAim, isTouch);
        return () => setInput(swordplay.inputs.nearestAim, false);
    }, [isTouch]);
    useEffect(() => {
        useAttackInBar.setState({ isClickMounted: true });
        return () => useAttackInBar.setState({ isClickMounted: false });
    }, []);
    const isInBar = useAttackInBar((state) => state.isInBar);
    const isRespawning = useIsRespawning();
    const shownClass = useAttackShownClass();
    if (!hasSword || isInBar) return null;
    //  At the bottom centre, where the right thumb reaches from the stick
    //  on the left without covering the character.
    return (
        <Hud>
            <Panel
                slot={Slot.Bottom}
                variant={PanelVariant.Bare}
                className={shownClass}
            >
                <AttackTap className="skill-slot" hidden={isRespawning} />
            </Panel>
        </Hud>
    );
}

/** Whether this page's player's character waits to come back after a
 *  fall, as the engine's fall card reads it. A press does nothing then, so
 *  the bar's buttons hide and leave the card to read alone. */
export function useIsRespawning() {
    const world = useWorld();
    return useWorldRead(
        () => !!readLocalCharacter(world)?.has(RespawningTrait),
    );
}

/** The Attack tile's classes that say where it shows: on a touch screen,
 *  and on any screen while a pad is in hand, whose West button it names. A
 *  mouse swings on its own button, so a computer draws no tile for it. */
function useAttackShownClass() {
    return usePreferredInput() === InputType.Gamepad
        ? "flex"
        : "hidden pointer-coarse:flex";
}

interface AttackTapProps {
    className?: string;
    /** Fades the tile out while it keeps its input from the engine's own
     *  touch button, as the engine's `Tap` does with `hidden`. */
    hidden?: boolean;
}

/** What `AttackInBar` takes. */
type AttackInBarProps = Pick<AttackTapProps, "hidden">;

/** The Attack button in a skill bar, after its dash, on a touch screen or
 *  with a pad in hand. */
export function AttackInBar({ hidden = false }: AttackInBarProps) {
    const isClickMounted = useAttackInBar((state) => state.isClickMounted);
    const shownClass = useAttackShownClass();
    useEffect(() => {
        if (!isClickMounted) return;
        useAttackInBar.setState({ isInBar: true });
        return () => useAttackInBar.setState({ isInBar: false });
    }, [isClickMounted]);
    if (!isClickMounted) return null;
    return <AttackTap className={`skill-slot ${shownClass}`} hidden={hidden} />;
}

/** The Attack button's picture, the sword's, which a call under a finger
 *  shows too. */
export const attackPicture = `${import.meta.env.BASE_URL}${findWeapon(WeaponName.Sword).icon}`;

/** The plate a touch screen's bar tile stands its picture on: the farm's
 *  wooden plate the bottom right's tiles take, which keeps a thin picture
 *  such as the sword's blade from vanishing into the grass. A span inside the tile,
 *  since the bar's unlayered `.skill-slot` rule wins over a class on the
 *  Tap. `skillBar.css` takes it away where a mouse is the pointer. */
export const skillPlateClass = `skill-plate ${farmPromptClass} flex size-full items-center justify-center p-0`;

/** The Attack button, the weapon's picture on the farm's wooden plate,
 *  which swings the sword, with the pad's swing on its corner while a pad
 *  is in hand, as the bar's other tiles name theirs. */
export function AttackTap({ className, hidden = false }: AttackTapProps) {
    const isPad = usePreferredInput() === InputType.Gamepad;
    return (
        <Tap
            input={swordplay.inputs.attack}
            inline
            label="Attack"
            hidden={hidden}
            className={className}
        >
            <Text as="span" className={skillPlateClass}>
                {/*  The bar's icon size, so a mouse with a pad in hand
                     draws it as large as the skills beside it. */}
                <Image src={attackPicture} label="" className="skill-icon" />
            </Text>
            {isPad && (
                <InputPrompt
                    input={swordplay.inputs.attack}
                    className="skill-key"
                />
            )}
        </Tap>
    );
}
