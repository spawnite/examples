import { useFrame, useThree } from "@react-three/fiber";
import { useCallback } from "react";
import { Vector3 } from "three";
import {
    playSound,
    readTrait,
    TransformTrait,
    useCharacter,
    useClipMark,
    useEvent,
    useFloatingText,
    useParticles,
    UpperBodyClipTrait,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import { hammerKnock } from "@spawnite/assets/sounds";
import {
    isChoppedTrunk,
    isStruckStone,
    placeBite,
    readSwingTool,
    toolBites,
} from "./bite";
import { gatherChips } from "./chips";
import { dryStoneSounds, readHitSound, stoneStrikePitch } from "./hitSounds";
import { treeFallMovement, treeFallReach } from "./treeFallSounds";
import {
    noteShownGain,
    predictStrokeGain,
    readShownLine,
    withdrawLapsedGains,
} from "./ownGain";
import { showStrokeGain, writeTakenText } from "./TakeResponses";
import { readStoneContact } from "./stoneFace";
import { findSite, readPageScatter } from "./scatter";
import {
    GatherTrait,
    NodeHitEvent,
    readGatherRate,
    StrokeTargetTrait,
} from "./gather";
import { readDryPoint } from "./SwingClick";
import { refuseSmallGrowth } from "./smallGrowth";
import { findBladeEdge, findStrikeEdge } from "../woodsman/bladeEdge";
import { isStrokeMark } from "../woodsman/strokeLegs";
import {
    noteEarlyHit,
    noteFellingStrike,
    noteNodeHit,
    takeEarlyHit,
} from "./motion";
import { GatherNodeTrait } from "./nodes";
import {
    readBarkRadius,
    readStoneFaceRadius,
    readStoneSite,
} from "./forestSites";
import {
    NodeKind,
    nodeGathers,
    nodeHealth,
    readHitDamage,
    readHitsLeft,
    readStrokeTool,
    Tool,
} from "./resources";

//  What a page shows and plays as a hit lands: the chips thrown from the
//  bite, the chop or the crack heard from there in the same frame, and the
//  hit noted for the tree's shake and fall. The bite is the bark's face
//  toward the chopper, at the height the chop's blade meets it, or the
//  stone's face toward him at the height the pick's point meets it.
//
//  The player's own page draws his body on its own clock, ahead of the
//  room by its lead, so the room's hit reaches it after his blade has
//  bitten. It answers his own swing as his drawn chop crosses its strike
//  mark, as Rust's, Valheim's and Fortnite's own screens answer a hit
//  before the server does, and the room's hit then confirms it and is not
//  answered twice: only a felling one starts the fall, which the room's
//  hit alone decides. Every other hit, another player's among them, is
//  answered as the room's hit arrives, as the room landed it.

/** Metres past which a hit is not heard. */
const heardWithin = 45;
/** Metres within which a hit plays at its full volume. */
const fullWithin = 3;

/** Plays `sound` from `at`, heard to `heardWithin`. */
function playHitSound(
    sound: ReturnType<typeof readHitSound>,
    at: { x: number; y: number; z: number },
) {
    playSound(sound.url, {
        ...(sound.pitch && { pitch: sound.pitch }),
        position: { x: at.x, y: at.y, z: at.z },
        minDistance: fullWithin,
        maxDistance: heardWithin,
    });
}

/** One hit a page answers. */
interface Answer {
    node: Entity;
    kind: NodeKind;
    /** The node's foot. */
    at: { x: number; y: number; z: number };
    /** The way across the ground from the node toward its chopper. */
    toward: { x: number; z: number };
    /** The blade's edge or the pick's point as the page drew it, from a
     *  fresh sample of the striker; undefined where none was drawn. */
    drawn: { x: number; y: number; z: number } | undefined;
    /** The striker's feet, where the hit names a striker. */
    feet: { x: number; y: number; z: number } | undefined;
    /** Whether it fells the node, for its larger burst. */
    isLast: boolean;
}

/** What `placeHitBite` reads: the hit's node, its striker and what the
 *  page drew. */
export interface HitBiteOptions extends Pick<
    Answer,
    "kind" | "at" | "toward" | "drawn" | "feet"
> {
    /** The node's reach, which its bark or face is read back from. */
    reach: number;
    /** A stone's site, which its contact is read from. */
    site: Parameters<typeof readStoneSite>[0] | undefined;
    /** The node's health as the page holds it, which stands the stone in
     *  the stage its contact is read from. */
    health: number;
}

/** Writes into `out` where a hit's chips leave and its sound plays from.
 *  A stone's: the point the striker's body drew, which the warp laid on
 *  the stone's contact, where it stands there; else that contact, read toward his feet as the
 *  room's reach reads it; else its face from its reach. A trunk's: its
 *  bark toward `toward`, at the drawn edge's height or the stroke's own
 *  over his feet. */
export function placeHitBite(
    out: Vector3,
    { kind, reach, at, toward, drawn, feet, site, health }: HitBiteOptions,
) {
    const tool = readSwingTool(kind);
    if (isStruckStone(kind)) {
        const contact =
            site && feet
                ? readStoneContact(readStoneSite(site, health), feet)
                : null;
        if (drawn && (!contact || isDrawnAtContact(drawn, contact)))
            return out.set(drawn.x, drawn.y, drawn.z);
        if (contact) return out.set(contact.x, contact.y, contact.z);
    }
    return placeBite(out, {
        trunk: at,
        barkRadius: isChoppedTrunk(kind)
            ? readBarkRadius({ kind, reach })
            : readStoneFaceRadius({ kind, reach }),
        toward,
        height: drawn?.y ?? (feet?.y ?? at.y) + toolBites[tool].up,
    });
}

/** Metres the drawn point may stand from a stone's contact and still
 *  throw its chips: a stroke on his upper body alone takes no warp onto
 *  the stone, so its point can strike the air beside it. */
const drawnContactMetres = 0.15;

function isDrawnAtContact(
    drawn: { x: number; y: number; z: number },
    contact: { x: number; y: number; z: number },
) {
    return (
        Math.hypot(
            drawn.x - contact.x,
            drawn.y - contact.y,
            drawn.z - contact.z,
        ) <= drawnContactMetres
    );
}

//  Written in place for each hit.
const bite = new Vector3();

/** Chips a dry strike throws, fewer than a node's 16. */
const dryChips = 5;
/** Metres up a young tree's height its knock sounds at most: the blade's
 *  height on a tall one, and its middle on a sapling. */
const growthKnockHeight = 0.9;

/** Answers every hit this page hears with its chips and sound, and notes
 *  it for the struck tree's look. Mount it once in a scene's views. */
export function NodeResponses() {
    const world = useWorld();
    const particles = useParticles();
    const clock = useThree((state) => state.clock);
    const camera = useThree((state) => state.camera);
    const own = useCharacter();
    const floating = useFloatingText();
    //  A gain shown at his strike that the room's take never confirmed,
    //  as for a swing it refused at the strike, fades out.
    useFrame(() => withdrawLapsedGains(world));
    const answer = useCallback(
        ({ node, kind, at, toward, drawn, feet, isLast }: Answer) => {
            const isStone = isStruckStone(kind);
            const record = node.get(GatherNodeTrait);
            const scatter = isStone ? readPageScatter(world) : undefined;
            const site =
                scatter && record
                    ? findSite(scatter, record.siteId)
                    : undefined;
            placeHitBite(bite, {
                kind,
                reach: record?.reach ?? 0,
                at,
                toward,
                drawn,
                feet,
                site,
                health: record?.health ?? nodeHealth,
            });
            particles.spawn(gatherChips, {
                at: bite,
                count: isLast ? 28 : 16,
                ...(isStone && { color: "#9b9a93" }),
            });
            playHitSound(readHitSound({ kind, isLast }), bite);
        },
        [particles, world],
    );
    //  His own stroke's gain, from the bite its chips left, on the beat:
    //  the room's take confirms it, or it fades once the room's word that
    //  the strike is past comes with no take.
    const showOwnGain = useCallback(
        (
            character: Entity,
            { node, swingStartAtSeconds }: OwnHit,
            { item, count }: { item: string; count: number },
        ) => {
            const at = { x: bite.x, y: bite.y, z: bite.z };
            const line = showStrokeGain(floating, { at, item, count });
            noteShownGain(world, {
                node,
                swingStartAtSeconds,
                count,
                isStrikePending: () => {
                    const gather = character.get(GatherTrait);
                    return (
                        gather?.swingStartAtSeconds === swingStartAtSeconds &&
                        gather.strikeAtSeconds !== null
                    );
                },
                line: readShownLine(line, (taken) =>
                    writeTakenText(item, taken),
                ),
            });
        },
        [floating, world],
    );
    //  A stroke at no node, at its strike mark. The pick's at rock, such
    //  as a scenery boulder: steel on hard stone and a few grey chips, and no
    //  pay, so the stroke never passes into the rock in silence. The axe's
    //  at small growth: a wooden knock at the little tree, no chips, and
    //  the line that says it is too small to fell.
    const answerDry = useCallback(
        (tool: Tool) => {
            if (!own) return;
            if (tool === Tool.Axe) {
                const spot = refuseSmallGrowth(world, own);
                if (!spot) return;
                bite.set(
                    spot.x,
                    spot.y + Math.min(spot.height / 2, growthKnockHeight),
                    spot.z,
                );
                playHitSound({ url: hammerKnock }, bite);
                return;
            }
            const at = readDryPoint(world, own, camera);
            if (!at) return;
            bite.set(...at);
            particles.spawn(gatherChips, {
                at: bite,
                count: dryChips,
                color: "#8f8c85",
            });
            playHitSound(
                { url: dryStoneSounds, pitch: stoneStrikePitch },
                bite,
            );
        },
        [camera, own, particles, world],
    );
    useEvent(NodeHitEvent, ({ entity: node, record }) => {
        const kind = node?.get(GatherNodeTrait)?.kind;
        const at = node?.get(TransformTrait)?.position;
        if (!node || kind === undefined || !at) return;
        const now = clock.elapsedTime;
        //  Match the swing's identity even when its landing tick moved.
        const wasAnsweredEarly =
            !!own &&
            record.by === own &&
            takeEarlyHit(world, {
                node,
                swingStartAtSeconds: record.swingStartAtSeconds,
            });
        if (wasAnsweredEarly && record.health !== 0) return;
        noteNodeHit(world, node, record, now);
        // The confirmed felling starts both the drawn fall and its creak.
        if (record.health === 0 && isChoppedTrunk(kind))
            playSound(treeFallMovement, { position: at, ...treeFallReach });
        if (wasAnsweredEarly) return;
        //  The tree falls away from its chopper, whose blade stands at the
        //  bark on that side.
        const toward = { x: -record.fallX, z: -record.fallZ };
        //  The striker's own edge or point, which the hit names.
        const striker = record.by?.isAlive() ? record.by : undefined;
        const blade = findStrikeEdge(world, { nowSeconds: now, striker });
        answer({
            node,
            kind,
            at,
            toward,
            drawn: blade,
            feet: striker?.get(TransformTrait)?.position,
            isLast: record.health === 0,
        });
    });
    return own ? (
        <OwnStrike
            character={own}
            onStrike={(hit) => {
                const now = clock.elapsedTime;
                const fall = {
                    fallX: -hit.toward.x,
                    fallZ: -hit.toward.z,
                };
                //  A shake now, or for the blow that fells it a
                //  lean away. The fall waits for the room.
                if (hit.isLast) noteFellingStrike(world, hit.node, fall, now);
                else noteNodeHit(world, hit.node, { health: 1, ...fall }, now);
                noteEarlyHit(world, {
                    node: hit.node,
                    swingStartAtSeconds: hit.swingStartAtSeconds,
                });
                //  Read before the answer, as the room reads the node it
                //  lands on.
                const gain = predictStrokeGain(world, own, hit.node);
                answer(hit);
                if (gain) showOwnGain(own, hit, gain);
            }}
            onDryStroke={answerDry}
        />
    ) : null;
}

/** The player's own hit a page answers at his strike mark. */
interface OwnHit extends Answer {
    /** The swing's starting game seconds, identifying its early response. */
    swingStartAtSeconds: number;
}

/** What `OwnStrike` takes. */
interface OwnStrikeProps {
    character: Entity;
    onStrike: (hit: OwnHit) => void;
    /** Called as a stroke at no node crosses its strike mark, with the
     *  tool it swings. */
    onDryStroke?: (tool: Tool) => void;
}

/** Calls `onStrike` as the player's own chop crosses its strike mark on
 *  this page, with the node his swing's record names, while it has swings
 *  left, and `onDryStroke` as a stroke at no node crosses it: once a
 *  stroke, from his upper body's play. */
export function OwnStrike({
    character,
    onStrike,
    onDryStroke,
}: OwnStrikeProps) {
    const world = useWorld();
    const camera = useThree((state) => state.camera);
    const clock = useThree((state) => state.clock);
    useClipMark(character, "strike", (mark) => {
        const upper = character.get(UpperBodyClipTrait);
        if (!isStrokeMark(upper, mark)) return;
        //  The press's own record of what the stroke bites, so the page
        //  answers a stroke at nothing before the room's record of the
        //  swing reaches it.
        if (readTrait(character, StrokeTargetTrait)?.siteId === "") {
            const tool = readStrokeTool(mark.clip);
            if (tool) onDryStroke?.(tool);
            return;
        }
        const gather = character.get(GatherTrait);
        //  The room's strike already reached this page, whose hit it
        //  answered as it arrived.
        if (!gather || gather.strikeAtSeconds === null) return;
        const node = gather.node;
        const record = node?.isAlive() ? node.get(GatherNodeTrait) : undefined;
        const at = node?.get(TransformTrait)?.position;
        const feet = character.get(TransformTrait)?.position;
        if (!node || !record || !at || !feet) return;
        if (record.health <= 0) return;
        //  The bark's face toward the camera, under the crosshair the
        //  player aimed with, as his turn bites it (`woodsman/chopWarp.ts`).
        const towardX = camera.position.x - at.x;
        const towardZ = camera.position.z - at.z;
        const away = Math.hypot(towardX, towardZ);
        if (away < 1e-6) return;
        const blade = findBladeEdge(world, {
            nowSeconds: clock.elapsedTime,
            woodsman: character,
        });
        onStrike({
            node,
            swingStartAtSeconds: gather.swingStartAtSeconds,
            kind: record.kind,
            at,
            toward: { x: towardX / away, z: towardZ / away },
            drawn: blade,
            feet,
            isLast:
                readHitsLeft(
                    record.health,
                    readHitDamage(
                        nodeGathers[record.kind],
                        readGatherRate(character, nodeGathers[record.kind]),
                    ),
                ) === 1,
        });
    });
    return null;
}
