import { useFrame } from "@react-three/fiber";
import { isMotionReduced, useSettings } from "@spawnite/engine";
import { type ReactNode, useRef } from "react";
import type { Group } from "three";
import { readTapKey, useHud } from "../hud/hudStore";
import type { TapKind } from "../controls/tap";

/** Seconds a tapped thing's squash lasts. */
const squashSeconds = 0.4;
/** The share it squashes by at first, and its bounces a second, as Hay
 *  Day's and Township's buildings answer a tap. */
const squash = 0.12;
const bouncesPerSecond = 2.5;

/** Seconds an upgrade's pop lasts, the share it squashes by at first,
 *  and its bounces a second: deeper and longer than a tap's, so it reads
 *  as the thing growing rather than answering a finger. */
const popSeconds = 0.8;
const pop = 0.22;
const popBouncesPerSecond = 2;

/** A tapped thing's width and height against its own. */
export interface TapSquashResult {
    width: number;
    height: number;
}

/** The squash of a tapped thing at `seconds`: it dips squat at once,
 *  springs up past its height and settles. Null once it is over. */
export function readTapSquash(seconds: number): TapSquashResult | null {
    if (seconds >= squashSeconds) return null;
    const wave =
        Math.cos(seconds * bouncesPerSecond * 2 * Math.PI) *
        squash *
        (1 - seconds / squashSeconds);
    return { width: 1 + wave / 2, height: 1 - wave };
}

/** The pop of an upgraded thing at `seconds`: it dips squat, springs up
 *  well past its height and settles. Null once it is over. */
export function readUpgradePop(seconds: number): TapSquashResult | null {
    if (seconds >= popSeconds) return null;
    const wave =
        Math.cos(seconds * popBouncesPerSecond * 2 * Math.PI) *
        pop *
        (1 - seconds / popSeconds);
    return { width: 1 + wave / 2, height: 1 - wave };
}

/** Whether a tap's squash plays: not while motion is reduced, by the
 *  player's Reduced motion row or the device's own setting, where the lit
 *  mark on the thing tapped stays as the tap's still answer. */
export function useIsSquashShown() {
    return !useSettings(isMotionReduced);
}

/** A count that rises with each tap that lands on `kind` `index`, 0
 *  before the first. */
export function useTapCount(kind: TapKind, index: number) {
    return useHud(({ taps }) => taps[readTapKey({ kind, index })] ?? 0);
}

interface TapSquashProps {
    kind: TapKind;
    index: number;
    /** The spot on the ground it squashes onto. */
    foot: [x: number, y: number, z: number];
    /** Whether a tap on it squashes it now; true unless set. */
    isTappable?: boolean;
    /** A count that rises with each upgrade it wears, each rise a pop;
     *  none for a thing no upgrade changes. */
    popCount?: number;
    children: ReactNode;
}

/** Its children, squashed onto `foot` once each time a tap lands on
 *  `kind` `index`. */
export function TapSquash({
    kind,
    index,
    foot,
    isTappable = true,
    popCount,
    children,
}: TapSquashProps) {
    const group = useRef<Group>(null);
    const count = useTapCount(kind, index);
    const isShown = useIsSquashShown();
    const played = useRef(count);
    const popped = useRef(popCount);
    const clock = useRef(0);
    const length = useRef(0);
    const read = useRef(readTapSquash);
    useFrame((_state, deltaSeconds) => {
        if (count !== played.current) {
            played.current = count;
            //  A tap lets an upgrade's pop finish: its ring and order
            //  answer the tap meanwhile.
            const isPopping =
                read.current === readUpgradePop &&
                clock.current < length.current;
            if (isShown && isTappable && !isPopping) {
                clock.current = 0;
                length.current = squashSeconds;
                read.current = readTapSquash;
            }
        }
        //  The count's first read is the island's record arriving, which
        //  pops nothing.
        if (popCount !== popped.current) {
            const was = popped.current;
            popped.current = popCount;
            if (
                isShown &&
                was !== undefined &&
                popCount !== undefined &&
                popCount > was
            ) {
                clock.current = 0;
                length.current = popSeconds;
                read.current = readUpgradePop;
            }
        }
        if (clock.current >= length.current) return;
        clock.current += deltaSeconds;
        const { width, height } = read.current(clock.current) ?? {
            width: 1,
            height: 1,
        };
        group.current?.scale.set(width, height, width);
    });
    return (
        <group ref={group} position={foot}>
            <group position={[-foot[0], -foot[1], -foot[2]]}>{children}</group>
        </group>
    );
}
