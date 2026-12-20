import { type ParticleHandle, type ParticleSpawner } from "@spawnite/engine";
import { Color, Group, Object3D, Vector3 } from "three";
import {
    brandAsh,
    brandEmbers,
    brandFlash,
    brandSmoke,
    brandCore,
    brandHalo,
    brandWake,
} from "../effects/effectFiles";
import { tellSeconds } from "../night/claw";

//  What a thrower's hand charges that a player sees: the brand its throw
//  charges in the hand through the room's tell, which leaves the hand at
//  the release as the engine's projectile (`BrandLook.tsx`). It is a cue
//  under the art rule's parity: it gives the caster away and warns the
//  player, so no quality level draws it differently. Each rides an object of its own under
//  the herd's group through the scene's `Particles`, which the scene's
//  `<Particles effects>` holds as `casterEffects`. What the room judges,
//  the blow's moment and the zones, is the room's; these follow it.

/** The effects a caster plays, its brand's flight among them, for a
 *  scene's `<Particles effects>`. */
export const casterEffects = [
    brandFlash,
    brandEmbers,
    brandAsh,
    brandSmoke,
    brandCore,
    brandHalo,
    brandWake,
];

/** Seconds into its throw's clip the brand starts to charge in the hand:
 *  at once, as the arm lifts with its aim held from the wind-up's start. */
export const chargeStartSeconds = 0;
/** Seconds into its throw's clip the brand leaves the hand: the clip's
 *  release, where the room launches the projectile. The herd plays the
 *  clip's wind-up stretched over the throw's (`readBlowClipSeconds`). */
export const brandReleaseSeconds = tellSeconds;

/** Where a brand stands in its throw. */
export enum ChargeStage {
    /** None: after the release, or outside a throw. */
    None = "none",
    /** Charging in the hand, through the wind-up. */
    Charging = "charging",
}

/** Where a brand stands `seconds` into its thrower's throw's clip, and how
 *  far through that stage, 0 to 1: 1 from the release on. */
export function readChargeStage(seconds: number): {
    stage: ChargeStage;
    share: number;
} {
    if (seconds < chargeStartSeconds)
        return { stage: ChargeStage.None, share: 0 };
    if (seconds < brandReleaseSeconds)
        return {
            stage: ChargeStage.Charging,
            share:
                (seconds - chargeStartSeconds) /
                (brandReleaseSeconds - chargeStartSeconds),
        };
    return { stage: ChargeStage.None, share: 1 };
}

/** The charge in the hand, drawn with the brand's own view in flight
 *  (`BrandLook.tsx`): its core and its drawn halo, each grown from `from`
 *  of its size in flight at the wind-up's start to `to` at the release, so
 *  the throw reads as the same thing leaving the hand. The flight's dark
 *  smoke stays off the hand: drawn over the glows, it hid them there. Its
 *  core and halo are authored a pure ember orange, the lowest channel at
 *  most 0.0017 of the highest, as the ember glows are; `core` and `halo`
 *  are their light, and `haloSize` and `haloGrown` a scale on the halo's
 *  effect's size at the wind-up's start and its release. The halo is a
 *  drawn glow so Low shows what High shows. Between throws the hand holds a small brand, `rest` of the flight's size, so a
 *  thrower reads at a glance; after a throw or a flinch it stays empty for
 *  `refillSeconds`, as it takes another from its sack.
 *  A development page's tune script may write these between shots. */
export const brandCharge = {
    rest: 0.2,
    from: 0.25,
    to: 0.9,
    core: 2.2,
    halo: 0.8,
    haloSize: 0.8,
    haloGrown: 1.5,
    /** The charge's light through the wind-up, a share of `core` and
     *  `halo`: `start` at the wind-up's start rising to `release` on the
     *  square of its share, so it keeps swelling and climbs fastest in the
     *  last stretch, as the throw comes. */
    swell: { start: 0.6, release: 1.8 },
    /** A hit that leaves the throw going flares the charge: its seconds,
     *  and the most it scales the charge's size and its light. The cue
     *  that the shot did not stop it; estimates for the play check. */
    shrugSeconds: 0.15,
    shrugSize: 1.5,
    shrugLight: 2.5,
    /** Metres the charge stands off the palm toward the eye, as Niagara's
     *  camera offset stands a glow off its surface, at most half the way:
     *  the palm is a point on the hand's skin, and the glow drawn there sat
     *  inside the hand, hidden from every side. Along the eye's ray it
     *  stands where it stood on screen. 0.3 m clears the thrower's fingers
     *  (measured from the page; 0.12 m did not). */
    toEye: 0.3,
    /** Metres the charge stands short of cover on the eye's line, such as
     *  a trunk, a wall or the ground, so a palm hidden behind it stays
     *  hidden. */
    coverGap: 0.05,
};
/** Seconds a thrower's hand stays empty after its brand leaves or goes out. */
export const refillSeconds = 1;
/** The ember orange of the charge's core and halo, at a light of 1: pure,
 *  its blue none, so the tone curve never pales it to pink. */
export const chargeRed = new Color(1, 0.3, 0);

/** What the herd reads of one caster this frame for its cues. */
export interface CasterCueRead {
    /** Its palm, in the world, as the page draws it. */
    palm: Vector3;
    /** The camera's place, in the world, which the charge stands toward. */
    eye: Vector3;
    /** Metres the line from the palm toward the eye runs before it meets
     *  cover, Infinity where it meets none within `brandCharge.toEye`. */
    clear: number;
    /** Seconds into its hurl's clip on the room's clock, or -1. */
    hurlSeconds: number;
    isDying: boolean;
    /** Whether it flinches from a hit this frame, which drops its brand. */
    isFlinching: boolean;
    /** Seconds since the room said its throw went on through a hit, -1
     *  long after one. */
    shrugSeconds: number;
}

/** One thrower's charge. */
interface CasterCue {
    charge: Object3D | null;
    /** The charge's core and drawn halo, riding the charge. */
    coreHandle: ParticleHandle | null;
    haloHandle: ParticleHandle | null;
    /** The halo's rider, a child of the charge, which its growth scales
     *  past the core's. */
    halo: Object3D | null;
    /** Whether the charge in the hand is a throw's, and the clock's
     *  seconds the hand stays empty until, after one goes. */
    isCharging: boolean;
    emptyUntil: number;
    /** Seconds its steps have run. */
    clockSeconds: number;
    /** The hurl's seconds it last stood at, -1 outside one. */
    hurlSeconds: number;
    /** The frame it was last read on, and whether a step has read it. */
    frame: number;
    isStepped: boolean;
}

/** A herd's throwers' charges, each riding an object in `group`,
 *  which stands at the scene's origin as the herd's draws do, so each
 *  object's place is the world's. */
export class CasterCues {
    readonly group = new Group();
    private readonly cues = new Map<object, CasterCue>();
    private frame = 0;

    constructor(private readonly particles: ParticleSpawner) {
        this.group.name = "caster cues";
    }

    /** Starts a frame: a caster no `step` reads before `end` loses its
     *  cues. */
    begin() {
        this.frame++;
    }

    /** Steps the cues of the caster `key` names, `seconds` on. */
    step(key: object, read: CasterCueRead, seconds: number) {
        const cue = this.readCue(key);
        cue.frame = this.frame;
        cue.isStepped = true;
        cue.clockSeconds += seconds;
        this.stepCharge(cue, read);
    }

    /** The cues of the caster `key` names, new where it has none. */
    private readCue(key: object) {
        let cue = this.cues.get(key);
        if (!cue) {
            cue = {
                charge: null,
                coreHandle: null,
                haloHandle: null,
                halo: null,
                isCharging: false,
                emptyUntil: 0,
                clockSeconds: 0,
                hurlSeconds: -1,
                frame: this.frame,
                isStepped: false,
            };
            this.cues.set(key, cue);
        }
        return cue;
    }

    /** Ends a frame: the cues of every caster no `step` read go. */
    end() {
        for (const [key, cue] of this.cues) {
            if (cue.frame === this.frame) continue;
            this.stopCharge(cue);
            this.cues.delete(key);
        }
    }

    /** Stops every cue. */
    dispose() {
        for (const cue of this.cues.values()) this.stopCharge(cue);
        this.cues.clear();
    }

    private stepCharge(cue: CasterCue, read: CasterCueRead) {
        const before = cue.hurlSeconds;
        const hurl = read.isDying ? -1 : read.hurlSeconds;
        cue.hurlSeconds = hurl;
        //  A new throw, as a held clip plays its throw again, charges anew.
        if (hurl >= 0 && before >= 0 && hurl < before) this.stopCharge(cue);
        const { stage, share } = readChargeStage(hurl);
        if (stage === ChargeStage.Charging) {
            const charge = this.startCharge(cue);
            standToEye(charge.position, read);
            cue.isCharging = true;
            const { from, to, shrugSize, shrugLight, swell } = brandCharge;
            //  A hit the throw went on through, by the room's verdict.
            const shrug = readShrug(read.shrugSeconds);
            this.sizeCharge(
                cue,
                (from + (to - from) * share) * (1 + (shrugSize - 1) * shrug),
                (swell.start + (swell.release - swell.start) * share * share) *
                    (1 + (shrugLight - 1) * shrug),
            );
            return;
        }
        //  Released, as the projectile leaves, or a throw the room
        //  cancelled on a flinch or a death cut short: the charge goes
        //  out, its embers in the air finishing where they stand, and the
        //  hand stays empty a while.
        //  A flinch drops the small brand it holds too.
        if (cue.isCharging || (read.isFlinching && cue.charge)) {
            cue.isCharging = false;
            cue.emptyUntil = cue.clockSeconds + refillSeconds;
            this.stopCharge(cue);
        }
        //  Between throws, the small brand it holds.
        if (
            hurl < 0 &&
            !read.isDying &&
            !read.isFlinching &&
            cue.clockSeconds >= cue.emptyUntil
        ) {
            standToEye(this.startCharge(cue).position, read);
            this.sizeCharge(cue, brandCharge.rest);
            return;
        }
        this.stopCharge(cue);
    }

    private startCharge(cue: CasterCue) {
        if (cue.charge) return cue.charge;
        const charge = new Object3D();
        charge.name = "brand charge";
        this.group.add(charge);
        cue.charge = charge;
        cue.coreHandle = this.particles.follow(brandCore, charge, {
            color: chargeScratch
                .copy(chargeRed)
                .multiplyScalar(brandCharge.core),
        });
        const halo = new Object3D();
        halo.name = "brand charge halo";
        charge.add(halo);
        cue.halo = halo;
        cue.haloHandle = this.particles.follow(brandHalo, halo, {
            color: chargeScratch
                .copy(chargeRed)
                .multiplyScalar(brandCharge.halo),
        });
        return charge;
    }

    /** Sizes the charge at `size` of the brand in flight. Its effects draw
     *  in their rider's space, so the rider's scale sizes its core and its
     *  halo alike. */
    private sizeCharge(cue: CasterCue, size: number, light = 1) {
        const core = brandCharge.core * light;
        const halo = brandCharge.halo * light;
        cue.charge?.scale.setScalar(size);
        cue.coreHandle?.setColor(
            chargeScratch.copy(chargeRed).multiplyScalar(core),
        );
        cue.haloHandle?.setColor(
            chargeScratch.copy(chargeRed).multiplyScalar(halo),
        );
        //  The halo outgrows the core, so the glow keeps swelling to the
        //  release: from `haloSize` at the wind-up's start to `haloGrown`.
        const { from, to, haloSize, haloGrown } = brandCharge;
        const share = Math.min(1, Math.max(0, (size - from) / (to - from)));
        cue.halo?.scale.setScalar(haloSize + (haloGrown - haloSize) * share);
    }

    private stopCharge(cue: CasterCue) {
        for (const handle of [cue.coreHandle, cue.haloHandle]) handle?.stop();
        cue.coreHandle = null;
        cue.haloHandle = null;
        cue.halo = null;
        if (cue.charge) this.group.remove(cue.charge);
        cue.charge = null;
    }
}

const chargeScratch = new Color();
const towardEye = new Vector3();

/** Writes into `at` the charge's place: `read`'s palm, stood
 *  `brandCharge.toEye` toward its eye, or half the way to a nearer eye,
 *  and `brandCharge.coverGap` short of the cover the line meets. */
function standToEye(at: Vector3, read: CasterCueRead) {
    towardEye.subVectors(read.eye, read.palm);
    const away = towardEye.length();
    at.copy(read.palm);
    const { toEye, coverGap } = brandCharge;
    const stand = Math.min(toEye, away / 2, read.clear - coverGap);
    if (away > 0 && stand > 0) at.addScaledVector(towardEye, stand / away);
}

/** How strongly a charge flares `seconds` after a hit its throw went on
 *  through, 1 at the hit to 0 at `brandCharge.shrugSeconds`: out at once,
 *  home on a falling curve. */
export function readShrug(seconds: number) {
    const { shrugSeconds } = brandCharge;
    if (seconds < 0 || seconds >= shrugSeconds) return 0;
    const left = 1 - seconds / shrugSeconds;
    return left * left;
}
