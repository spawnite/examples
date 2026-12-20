import { useRef, useState, type ReactNode, use } from "react";
import { useFrame } from "@react-three/fiber";
import {
    Entity,
    Faction,
    Health,
    playSound,
    readGameSeconds,
    readTrait,
    TargetableTrait,
    TransformTrait,
    useEntity,
    useParticles,
    useWorld,
    useWorldRead,
    Views,
    type EntityProps,
} from "@spawnite/engine";
import {
    defineSpriteSheet,
    Sprite,
    type SpriteSheetDataOptions,
} from "@spawnite/engine/2d";
import {
    EnemyTrait,
    isEnemyFallen,
    requireEnemyName,
    type EnemyName,
} from "../enemyGroups";
import {
    HayknotTrait,
    hayknotVariants,
    type HayknotState,
    type HayknotVariant,
} from "../hayknots";
import { isFlashShown, readFlashColor, readFlashSeconds } from "../hitFeel";
import { particles } from "../kits/diorama-village";
import { readRowFrame, type FrameRow } from "../scarecrowRows";
import { knotCollider } from "./Hayknot";
import { EnemyHealth } from "../views/EnemyHealth";
import { CharacterLightContext } from "../../views/characterLight";

/** A monster on a post: where the post stands, the way it faces as the map
 *  opens, and the group and id the farm names it by. */
export interface PostMonsterProps
    extends Pick<EntityProps, "position">, EnemyName {
    /** Radians it turns from facing north, -z, toward the west, as a yaw
     *  turns: 0 unless set. */
    facing?: number;
}

/** A sound and how it plays, as `playSound` takes them. */
interface MonsterSound {
    file: string;
    pitch: [number, number];
    volume: number;
}

/** What one kind of monster on a post looks and sounds like. */
export interface PostMonsterLook<Frame extends string> {
    name: string;
    variant: HayknotVariant;
    ai: EntityProps["ai"];
    sheet: FrameSheet<Frame>;
    /** The frame it shows, `sinceHurtSeconds` after its last cut. */
    readFrame: (knot: HayknotState, sinceHurtSeconds: number) => Frame;
    /** Its fall, whose last frame stays as what is left of it. */
    fall: FrameRow<Frame>;
    /** Metres its frame now draws it off the ground, as a hop does, which
     *  lifts its health bar with it: none unless set. */
    readLift?: (knot: HayknotState) => number;
    /** The colour of the puff a cut knocks out of it. */
    puffColour: string;
    tellSound: MonsterSound;
    blowSound: MonsterSound;
}

/** Pixels of a post monster's sheet to a metre. */
export const postMonsterPixelsPerMetre = 59;

/** A sheet and where each of its frames lies. */
interface FrameSheet<Frame extends string> {
    sheet: ReturnType<typeof defineSpriteSheet>;
    indices: Record<Frame, number>;
}

/** A sheet whose frames a monster's own clock picks by name, so a hit pause
 *  holds the picture with the blow. */
export function defineFrameSheet<Frame extends string>({
    image,
    data,
}: Pick<SpriteSheetDataOptions<string>, "image"> & {
    data: { frames: Record<Frame, unknown> };
}): FrameSheet<Frame> {
    return {
        sheet: defineSpriteSheet({
            image,
            data,
            pixelsPerMetre: postMonsterPixelsPerMetre,
            //  Started by the preload of the map that stands it, in app.tsx.
            preload: false,
        }),
        //  Object.fromEntries drops the keys' names, which are the data's own.
        indices: Object.fromEntries(
            Object.keys(data.frames).map((name, index) => [name, index]),
        ) as Record<Frame, number>,
    };
}

/** A monster on a post that fights by `HayknotTrait`, with its ground's
 *  tell as `children`. It falls for good. */
export function PostMonster<Frame extends string>({
    look,
    position = [0, 0, 0],
    facing = 0,
    group,
    id,
    children,
}: PostMonsterProps & { look: PostMonsterLook<Frame>; children: ReactNode }) {
    requireEnemyName({ group, id });
    const { name, variant, ai } = look;
    const isFallen = useWorldRead((world) => isEnemyFallen(world, group, id));
    //  One fallen in a save lies as it was left; one felled now falls.
    const wasFallen = useRef(isFallen).current;
    //  The engine takes the felled one's entity away, so a cosmetic one
    //  holds what is left, which blocks nothing and no cut meets.
    if (isFallen)
        return (
            <Views>
                <Entity cosmetic position={position}>
                    <FallenMonster look={look} isFalling={!wasFallen} />
                </Entity>
            </Views>
        );
    return (
        <Entity
            name={name}
            position={position}
            traits={[
                HayknotTrait({
                    variant,
                    facingX: -Math.sin(facing),
                    facingZ: -Math.cos(facing),
                }),
                EnemyTrait({ group, id }),
                TargetableTrait({ faction: Faction.Hostile }),
            ]}
            collider={knotCollider}
            ai={ai}
        >
            <Health maximum={hayknotVariants[variant].health} />
            <Views>
                <MonsterBody look={look} />
                <EnemyHealth readLift={look.readLift} />
                {children}
            </Views>
        </Entity>
    );
}

/** The monster's sprite on the frame its clock stands at, a flash and a
 *  puff from a cut, and its sounds. */
function MonsterBody<Frame extends string>({
    look,
}: {
    look: PostMonsterLook<Frame>;
}) {
    const world = useWorld();
    const entity = useEntity();
    const effects = useParticles();
    const { sheet, indices } = look.sheet;
    const readFrame = (knot: HayknotState, sinceHurtSeconds: number) =>
        indices[look.readFrame(knot, sinceHurtSeconds)];
    const [shown, setShown] = useState(() => {
        const knot = readTrait(entity, HayknotTrait);
        return { frame: knot ? readFrame(knot, Infinity) : 0, hits: 0 };
    });
    const seenRef = useRef({ hurtAt: -Infinity, tells: 0, lashes: 0 });
    useFrame(() => {
        const knot = readTrait(entity, HayknotTrait);
        if (!knot) return;
        const seen = seenRef.current;
        const nowSeconds = readGameSeconds(world);
        const at = entity.get(TransformTrait)?.position;
        if (knot.hits !== shown.hits) {
            seen.hurtAt = nowSeconds;
            if (at)
                effects.spawn(particles.meleePuff, {
                    at: { x: at.x, y: at.y + 0.9, z: at.z },
                    count: 10,
                    color: look.puffColour,
                });
        }
        if (knot.tells !== seen.tells) {
            seen.tells = knot.tells;
            playLookSound(look.tellSound);
        }
        if (knot.lashes !== seen.lashes) {
            seen.lashes = knot.lashes;
            playLookSound(look.blowSound);
        }
        const frame = readFrame(knot, nowSeconds - seen.hurtAt);
        if (frame !== shown.frame || knot.hits !== shown.hits)
            setShown({ frame, hits: knot.hits });
    });
    return (
        <Sprite
            sheet={sheet}
            frame={shown.frame}
            upright
            lit={use(CharacterLightContext)}
            castShadow
            blobShadow
            flash={
                isFlashShown(false)
                    ? {
                          color: readFlashColor(false),
                          durationSeconds: readFlashSeconds(false),
                          plays: shown.hits,
                      }
                    : undefined
            }
        />
    );
}

const playLookSound = ({ file, pitch, volume }: MonsterSound) =>
    playSound(file, { pitch, volume });

/** A felled monster's fall, played once, or what its fall leaves. */
function FallenMonster<Frame extends string>({
    look: { sheet, fall },
    isFalling,
}: {
    look: PostMonsterLook<Frame>;
    isFalling: boolean;
}) {
    const world = useWorld();
    const [startSeconds] = useState(() =>
        isFalling ? readGameSeconds(world) : -Infinity,
    );
    const readFrame = () =>
        sheet.indices[
            readRowFrame(fall, readGameSeconds(world) - startSeconds)
        ];
    const [frame, setFrame] = useState(readFrame);
    useFrame(() => {
        const next = readFrame();
        if (next !== frame) setFrame(next);
    });
    return (
        <Sprite
            sheet={sheet.sheet}
            frame={frame}
            upright
            lit={use(CharacterLightContext)}
            castShadow
            blobShadow
        />
    );
}
