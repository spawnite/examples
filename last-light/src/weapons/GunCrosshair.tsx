import {
    SpreadVisibility,
    WeaponCrosshair,
    type CrosshairProps,
} from "@spawnite/engine";
import { weaponData, WeaponId } from "./arms";
import { useBuildWheel } from "../home/wheel";

//  Last Light's crosshair, after Arc Raiders': a steady dot, and the gun's
//  real cone as a solid white ring round it once it aims, draws or fires. Each value
//  names the frame of the Anvil's gameplay video it was read off, at 1080
//  rows, as mm:ss:ff.

/** The ring's line and the dot's width, in pixels at 1080 rows, which the
 *  player's rows start at: a 2.5 px aimed ring, as Arc Raiders' reference
 *  frame shows, and the Anvil's 2 px dot (01:04:20). */
const thickness = 2.5;
const dotSize = 2;

/** No dark edge round the dot and the ring, as Arc Raiders' reference
 *  frame shows none; the player's Outline row still adds one. */
const outline = 0;

/** The ring and the dot at full white, as the Anvil's draw near 255 on
 *  dark ground (12:24:00). The dot keeps full white in a sprint and while
 *  empty, as the Anvil's does in a sprint (01:04:20). */
const spreadOpacity = 1;
const idleOpacity = 1;
const dimOpacity = 1;

/** No least ring: the ring is the true cone at any lens, so a narrow cone
 *  at a wide field of view draws close round the dot rather than wider than
 *  the shot can land. */
const minGapPixels = 0;

/** Seconds the ring takes to close onto a narrower cone, and how far a
 *  shot throws it past the cone, as a share of the shot's bloom. Fitted to
 *  the Anvil's aimed shot within 1.6 px: 79 px across at the shot, 51 at
 *  +0.15 s, 49 to +0.35 s, then 7 by +1.0 s (00:34:41 and five more). */
const closeSeconds = 0.33;
const pulseShare = 0.9;

/** Seconds a hip shot's pulse takes to its widest, eased in and out: the
 *  Anvil's hip ring holds 0.1 s at its cone, then swells to its widest at
 *  +0.33 s (12:22:06). Its aimed shot throws at once (00:34:41). */
const hipPulseRiseSeconds = 0.3;

/** The crosshair's opacity the player's row starts at, 10 to 100: whole,
 *  as the Anvil's dot reads 255 on every ground (01:04:20, 12:24:00), where
 *  the engine's 85 drew our ring grey on lit grass. */
const opacity = 100;

/** Seconds the ring fades out over as it hides, such as into a sprint: the
 *  Anvil cuts its ring within two frames (04:46:10, 11:40:36). */
const fadeSeconds = 0.03;

/** The reload ring, in pixels at 1080 rows: the Anvil's is 26 px across
 *  and 3 px wide, with no dot inside (01:09:40, 11:04:00). */
const reloadRadiusPixels = 13;
const reloadThickness = 3;

/** No clamp: the ring draws the whole cone, such as the rifle's 278 px
 *  across at its most in a jump, so it never promises less spread than a
 *  bullet has. The engine's 7% clamp would cut it at 151 px across. */
const maxRadiusShare = Infinity;

/** When the ring shows: aimed, and from a shot
 *  until its bloom recovers and the gun is ready. At the hip, standing or
 *  moving, the dot shows alone, as Arc Raiders' does with the gun carried
 *  (its Kettle at 07:10:00, its Anvil at 00:29:20) and on the move. */
const spreadVisibility = SpreadVisibility.Engaged;

/** The dot stays inside the ring, aimed and through a hip shot's ring, so
 *  the aimed revolver and rifle keep a centre a head shot is laid on,
 *  which the ring alone does not give. */
const isDotInsideRing = true;

/** Seconds a gun quicker than the start revolver pulses and closes its
 *  ring over, so the ring follows the cone home before its next shot, as
 *  `test/weapons/gunSettle.test.tsx` holds for every gun. The cone's own
 *  bloom is what the player reads on such a gun. */
const quickRingSeconds = 0.05;

/** Whether `gun` fires quicker than the start revolver the ring's timing
 *  was fitted on; false for no gun or a name the table lacks. */
function isQuickGun(gun: string | null | undefined) {
    if (!gun || !Object.hasOwn(weaponData, gun)) return false;
    const { cycleSeconds } = weaponData[gun as WeaponId];
    return cycleSeconds < weaponData[WeaponId.Revolver].cycleSeconds;
}

/** The engine's crosshair with Last Light's values, which every scene's
 *  camera draws. */
export function GunCrosshair(props: CrosshairProps) {
    const isQuick = isQuickGun(props.weapon?.weapon);
    //  The hammer's open wheel stands where the crosshair is, with its
    //  own pointer.
    const isWheelOpen = useBuildWheel((state) => state.isOpen);
    if (isWheelOpen) return null;
    return (
        <WeaponCrosshair
            {...props}
            spreadVisibility={spreadVisibility}
            spreadOpacity={spreadOpacity}
            idleOpacity={idleOpacity}
            dimOpacity={dimOpacity}
            minGapPixels={minGapPixels}
            closeSeconds={isQuick ? quickRingSeconds : closeSeconds}
            pulseShare={pulseShare}
            hipPulseRiseSeconds={
                isQuick ? quickRingSeconds : hipPulseRiseSeconds
            }
            opacity={opacity}
            thickness={thickness}
            dotSize={dotSize}
            outline={outline}
            fadeSeconds={fadeSeconds}
            maxRadiusShare={maxRadiusShare}
            reloadRadiusPixels={reloadRadiusPixels}
            reloadThickness={reloadThickness}
            reloadDot={false}
            dot={isDotInsideRing}
        />
    );
}
