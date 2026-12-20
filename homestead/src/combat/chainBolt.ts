import {
    addSpeedModifier,
    addTrait,
    buttonInput,
    createQuery,
    definePlugin,
    defineSpeedModifier,
    defineSystem,
    defineTrait,
    measureLength,
    Phase,
    playClip,
    TransformTrait,
    turnTo,
    type Entity,
    type PredictedEntity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    cooldowns,
    defineCooldown,
    startCooldown,
} from "@spawnite/engine/cooldowns";
import {
    findNearestMonster,
    measureSkillDamage,
    readSkillPress,
    SkillName,
    strikeBody,
} from "./skillHits";
import {
    CastName,
    findCast,
    readCastClip,
    readStaffAim,
    StaffClip,
} from "./staff";
import { findPickedMonster } from "./mouseGuide";
import {
    handSwordToSkill,
    HurtTrait,
    isHurtOrDown,
    swordplay,
    type SwordState,
    SwordTrait,
} from "./swordplay";
import { tripleSlash } from "./tripleSlash";
import { WeaponName, WeaponTrait, weapons } from "./weapons";

//  The staff's crowd skill on E: a bolt that strikes the nearest monster,
//  then jumps to the nearest it has not struck, each jump weaker, as
//  Path of Exile's Arc, Diablo IV's Chain Lightning and Risk of Rain 2's
//  Ukulele chain (from memory). Each link lands a beat after the last, so
//  the eye follows it, and each is its own hit, number and stack, so a
//  bunched crowd pays it back.

/** The chain bolt's numbers, in metres and seconds, which the devtools'
 *  skill row tunes live. */
export const chainBoltTuning = {
    /** Metres to the first monster it strikes. */
    range: 8,
    /** Bodies it jumps to after the first, at most 7. */
    jumps: 3,
    /** Metres from the last body struck to the next it jumps to. */
    jumpRange: 3.5,
    /** Health the first strike takes before the combo's stacks add
     *  theirs, and the share each jump keeps of the strike before it. */
    damage: 2,
    jumpShare: 0.75,
    /** Seconds the gem gathers before the first strike: its build-up. */
    gatherSeconds: 0.3,
    /** Seconds between one link's strike and the next. */
    jumpSeconds: 0.08,
    /** Seconds after the last link before control comes back. */
    recoverySeconds: 0.2,
    /** Metres each strike knocks its body along the jump, and the seconds
     *  it holds it still. */
    knock: 0.2,
    pauseSeconds: 2 / 60,
    /** The share of the walk's speed left while it casts. */
    speedShare: 0.5,
    /** Seconds before the next, from the press. */
    cooldownSeconds: 2.5,
};

/** The most bodies one chain strikes. */
export const chainLinkCap = 8;

/** What the chain bolt is doing. */
export enum ChainAct {
    Idle = "idle",
    /** The gem gathers: no strike yet. */
    Gather = "gather",
    /** The links strike, one a beat. */
    Chain = "chain",
    /** The last has struck: the body stands until control comes back. */
    Recover = "recover",
}

//  ponytail: the orb's cast, which gathers at the gem and throws the head
//  toward the aim; a row of its own would raise the staff high through
//  the gather and hold it out while the chain runs.
/** The row the body plays, its release frame drawn on the first strike. */
export const chainBoltClip = StaffClip.Orb;

/** The pace the chain's row plays at, so its release frame lands as the
 *  gather ends. */
const chainRowSpeed = () =>
    findCast(CastName.Orb).windupSeconds / chainBoltTuning.gatherSeconds;

/** The cooldown the chain bolt starts at its press. */
export const chainBoltCooldown = defineCooldown("chainBolt");

/** One body a chain struck, and where it stood as it was struck. */
export interface ChainLink {
    entity: Entity | 0;
    x: number;
    y: number;
    z: number;
}

/** The bodies one chain has struck, in order, made once and written in
 *  place. A class, so the engine hands it as itself. */
export class ChainLinks {
    readonly links: readonly ChainLink[] = Array.from(
        { length: chainLinkCap },
        () => ({ entity: 0 as const, x: 0, y: 0, z: 0 }),
    );
}

const chainBoltDefaults = {
    act: ChainAct.Idle as ChainAct,
    /** Seconds since the press. */
    seconds: 0,
    aimX: 0,
    aimZ: -1,
    /** The way its row is drawn, from the press. */
    rowAimX: 0,
    rowAimZ: -1,
    /** Bodies struck so far, the first `links` of `chain`. */
    links: 0,
    /** Whether the chain found no next body and stops short. */
    isSpent: false,
    chain: () => new ChainLinks(),
    /** Casts made, so a view plays each one's gather once. */
    count: 0,
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

/** A chain bolt's record, its links made once. */
export type ChainBoltState = Omit<typeof chainBoltDefaults, "chain"> & {
    chain: ChainLinks;
};

/** A character's chain bolt: its act, the links struck and its kept
 *  press. */
export const ChainBoltTrait = defineTrait("chainBolt", chainBoltDefaults, {
    predicted: true,
});

const casters = createQuery(
    ChainBoltTrait,
    SwordTrait,
    HurtTrait,
    WeaponTrait,
    TransformTrait,
);
const castSlow = defineSpeedModifier("chainBolt");
const aimed = { x: 0, z: 0 };
const startRow = { x: 0, z: -1 };
const facingPoint = { x: 0, y: 0, z: 0 };
const knockWay = { x: 0, z: 0 };
const linkFrom = { x: 0, z: 0 };
//  The first strike takes a monster ahead of the aim, within this cosine
//  of it, so a hand's aim picks what it points at.
const firstConeCosine = Math.cos(Math.PI / 3);
let searched: ChainBoltState | undefined;

/** Whether `entity` is no candidate for `searched`'s next link: struck
 *  already, or, for the first, off the aim's cone. */
function isPassedOver(entity: Entity) {
    if (!searched) return true;
    const { chain, links } = searched;
    for (let index = 0; index < links; index += 1)
        if (chain.links[index].entity === entity) return true;
    if (links > 0) return false;
    const at = entity.get(TransformTrait)?.position;
    if (!at) return true;
    const x = at.x - linkFrom.x;
    const z = at.z - linkFrom.z;
    const length = measureLength(x, z);
    return (
        length > 1e-3 &&
        (x * searched.aimX + z * searched.aimZ) / length < firstConeCosine
    );
}

/** Starts the cast along the staff's aim: the body turns to it and gathers. */
function startChain(
    step: PredictedStep,
    character: PredictedEntity,
    states: { bolt: ChainBoltState; sword: SwordState },
) {
    const { bolt, sword } = states;
    const at = character.get(TransformTrait)?.position;
    if (!at) return;
    readStaffAim(step, character, aimed, chainBoltTuning.range);
    Object.assign(bolt, {
        act: ChainAct.Gather,
        seconds: 0,
        aimX: aimed.x,
        aimZ: aimed.z,
        links: 0,
        isSpent: false,
        count: bolt.count + 1,
        isKept: false,
    });
    handSwordToSkill(sword);
    facingPoint.x = at.x + aimed.x;
    facingPoint.y = at.y;
    facingPoint.z = at.z + aimed.z;
    turnTo(step, character, facingPoint, { seconds: 0 });
    //  Its row faces the aim whichever way the body walks, as a cast's.
    startRow.x = aimed.x;
    startRow.z = aimed.z;
    bolt.rowAimX = startRow.x;
    bolt.rowAimZ = startRow.z;
    //  It plays on over a walk, as a cast does, a tick in, as a cast's
    //  row starts, so its release frame shows as the first link strikes.
    playClip(step, character, readCastClip(chainBoltClip, startRow), {
        start: step.deltaSeconds * chainRowSpeed(),
        speed: chainRowSpeed(),
    });
    startCooldown(step, character, {
        key: chainBoltCooldown,
        seconds: chainBoltTuning.cooldownSeconds,
    });
}

/** Strikes the chain's next link: the first monster along the aim from
 *  the body, or the nearest unstruck one within a jump of the last link.
 *  Marks the chain spent where none stands there. */
function strikeLink(
    step: PredictedStep,
    character: PredictedEntity,
    states: { bolt: ChainBoltState; sword: SwordState },
) {
    const { bolt, sword } = states;
    const { chain } = bolt;
    const index = bolt.links;
    const at = character.get(TransformTrait)?.position;
    if (!at) return;
    linkFrom.x = index === 0 ? at.x : chain.links[index - 1].x;
    linkFrom.z = index === 0 ? at.z : chain.links[index - 1].z;
    searched = bolt;
    const next =
        index === 0
            ? findPickedMonster(step.world, character, {
                  range: chainBoltTuning.range,
                  isSkipped: isPassedOver,
              })
            : findNearestMonster(step, {
                  from: linkFrom,
                  range: chainBoltTuning.jumpRange,
                  isSkipped: isPassedOver,
              });
    searched = undefined;
    const body = next?.get(TransformTrait)?.position;
    if (!next || !body) {
        bolt.isSpent = true;
        return;
    }
    const link = chain.links[index];
    link.entity = next;
    link.x = body.x;
    link.y = body.y;
    link.z = body.z;
    bolt.links += 1;
    const length = measureLength(body.x - linkFrom.x, body.z - linkFrom.z);
    knockWay.x = length > 1e-3 ? (body.x - linkFrom.x) / length : bolt.aimX;
    knockWay.z = length > 1e-3 ? (body.z - linkFrom.z) / length : bolt.aimZ;
    if (index === 0) {
        facingPoint.x = body.x;
        facingPoint.y = at.y;
        facingPoint.z = body.z;
        turnTo(step, character, facingPoint, { seconds: 0 });
    }
    const share = chainBoltTuning.jumpShare ** index;
    const isLanded = strikeBody(step, next, {
        skill: SkillName.ChainBolt,
        by: character,
        aim: knockWay,
        //  At least 1, so a far jump's share never rounds to nothing.
        damage: Math.max(
            1,
            measureSkillDamage(character, chainBoltTuning.damage * share),
        ),
        knock: chainBoltTuning.knock,
        pauseSeconds: chainBoltTuning.pauseSeconds,
        hit: index,
    });
    if (isLanded) sword.landed += 1;
}

/** Steps each character's chain bolt on the player's press. */
function stepChains(step: PredictedStep) {
    step.updateEachPredicted(
        casters,
        ([bolt, sword, hurt, weapon], character) => {
            const isHurt = isHurtOrDown(character, hurt);
            if (bolt.act === ChainAct.Idle) {
                const isPressed = readSkillPress(step, character, {
                    skill: SkillName.ChainBolt,
                    kept: bolt,
                    input: tripleSlash.inputs.slash,
                    namedInput: chainBolt.inputs.chain,
                    cooldown: chainBoltCooldown,
                    sword,
                    isHurt,
                });
                if (isPressed) startChain(step, character, { bolt, sword });
                return;
            }
            const tuning = chainBoltTuning;
            //  A blow taken, or a swap, ends it where it stands.
            if (isHurt || weapon.held !== WeaponName.Staff) {
                bolt.act = ChainAct.Idle;
                sword.isLocked = false;
                return;
            }
            bolt.seconds += step.deltaSeconds;
            addSpeedModifier(step, character, {
                key: castSlow,
                more: tuning.speedShare - 1,
                seconds: 2 * step.deltaSeconds,
            });
            if (bolt.seconds < tuning.gatherSeconds - 1e-6) return;
            if (bolt.act === ChainAct.Gather) bolt.act = ChainAct.Chain;
            const linkCap = Math.min(chainLinkCap, tuning.jumps + 1);
            while (
                bolt.act === ChainAct.Chain &&
                !bolt.isSpent &&
                bolt.links < linkCap &&
                bolt.seconds >=
                    tuning.gatherSeconds +
                        bolt.links * tuning.jumpSeconds -
                        1e-6
            )
                strikeLink(step, character, { bolt, sword });
            if (
                bolt.act === ChainAct.Chain &&
                (bolt.isSpent || bolt.links >= linkCap)
            ) {
                bolt.act = ChainAct.Recover;
                bolt.seconds = 0;
                return;
            }
            if (
                bolt.act === ChainAct.Recover &&
                bolt.seconds >= tuning.recoverySeconds - 1e-6
            ) {
                bolt.act = ChainAct.Idle;
                sword.isLocked = false;
            }
        },
    );
}

/** The staff's chain bolt: E, a gamepad's right shoulder or the bar's
 *  button, while the staff is in hand. */
export const chainBolt = definePlugin(() => ({
    name: "chain-bolt",
    requires: [characters, swordplay, weapons, tripleSlash, cooldowns],
    inputs: {
        //  E and the right shoulder are the multi slash's input, which one
        //  key may fill: the chain reads it while the staff is in hand, as
        //  the fire bolt reads Q. This one, with no key, is for the bar and
        //  the wheel, so their press casts the chain and nothing else.
        chain: buttonInput({ edge: true }),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, ChainBoltTrait);
    },
    systems: [
        defineSystem({
            name: "chain",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            run: stepChains,
        }),
    ],
}));
