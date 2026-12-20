import { cardSlide, heavySmash } from "@spawnite/assets/sounds";
import { monsterScarecrowBoss } from "@spawnite/assets/sprites";
import bossData from "@spawnite/assets/sprites/characters/monster-scarecrow-boss.json";
import { useEntity } from "@spawnite/engine";
import {
    HatTheft,
    HayknotAct,
    HayknotVariant,
    hayknotVariants,
    type HayknotState,
} from "../hayknots";
import {
    bossFall,
    bossRows,
    hatRows,
    measureRow,
    readRowFrame,
} from "../scarecrowRows";
import { CrackTell, crackSounds } from "./CrackTell";
import { readKnotTell } from "./Hayknot";
import {
    defineFrameSheet,
    PostMonster,
    postMonsterPixelsPerMetre,
    type PostMonsterLook,
    type PostMonsterProps,
} from "./PostMonster";

const variant = HayknotVariant.ScarecrowBoss;
const kind = hayknotVariants[variant];

/** What the boss sounds like. */
export const scarecrowBossSounds: readonly string[] = [
    cardSlide,
    heavySmash,
    ...crackSounds,
];

/** The wind-up's frame: it heaves, hops and hangs, and drops so that it
 *  lands on the hit. */
function readWindUpFrame(seconds: number) {
    if (seconds >= kind.tellSeconds - measureRow(bossRows.drop))
        return readRowFrame(bossRows.drop, 0);
    const hung = seconds - measureRow(bossRows.heave);
    return hung < 0
        ? readRowFrame(bossRows.heave, seconds)
        : readRowFrame(bossRows.hang, hung, true);
}

type BossFrame = keyof typeof bossData.frames;

/** Pixels of its sheet's cell under where `frame` draws the post's
 *  foot. */
function readFootPixels(frame: BossFrame) {
    const { spriteSourceSize, sourceSize } = bossData.frames[frame];
    return sourceSize.h - spriteSourceSize.y - spriteSourceSize.h;
}

const standFootPixels = readFootPixels("stand-0");

/** Metres the wind-up's frame draws the boss over where it stands: its
 *  hop, which its sheet draws inside each frame. Its other frames stand
 *  it on its post. */
function readBossLift({ act, seconds }: HayknotState) {
    if (act !== HayknotAct.Tell) return 0;
    const footPixels = readFootPixels(readWindUpFrame(seconds));
    return (footPixels - standFootPixels) / postMonsterPixelsPerMetre;
}

/** The frame the boss shows. A cut flinches it only as it stands on its
 *  post, its hat on: in the air or stuck in the ground it only flashes. */
function readBossFrame(
    { act, seconds, hatTheft, hatSeconds }: HayknotState,
    sinceHurtSeconds: number,
) {
    if (act === HayknotAct.Tell) return readWindUpFrame(seconds);
    const landed =
        act === HayknotAct.Lash ? seconds : seconds + kind.activeSeconds;
    if (act !== HayknotAct.Idle && landed < measureRow(bossRows.stuck))
        return readRowFrame(bossRows.stuck, landed);
    if (hatTheft === HatTheft.Stolen)
        return readRowFrame(hatRows.theft, hatSeconds);
    if (hatTheft === HatTheft.Returned)
        return readRowFrame(hatRows.snatch, hatSeconds);
    if (sinceHurtSeconds < measureRow(bossRows.hurt))
        return readRowFrame(bossRows.hurt, sinceHurtSeconds);
    return act === HayknotAct.Idle
        ? readRowFrame(bossRows.stand, seconds, true)
        : readRowFrame(bossRows.out, 0);
}

const look: PostMonsterLook<keyof typeof bossData.frames> = {
    name: "ScarecrowBoss",
    variant,
    ai: {
        is: "the scarecrow boss, which hops on its post, cracks the ground in a circle and slams it, then tugs itself free",
        actions: [
            "leave its circle before the cracks reach the rim",
            "cut it while it tugs itself free",
        ],
    },
    sheet: defineFrameSheet({ image: monsterScarecrowBoss, data: bossData }),
    readFrame: readBossFrame,
    readLift: readBossLift,
    fall: bossFall,
    puffColour: "#f2a33c",
    tellSound: { file: cardSlide, pitch: [0.38, 0.42], volume: 0.9 },
    blowSound: { file: heavySmash, pitch: [0.9, 1], volume: 1 },
};

/** The farm's scarecrow boss: it heaves itself into the air at a player
 *  within 3.8 m, hangs while the ground cracks from its post to the rim,
 *  slams the whole circle, and tugs its post free, open to cuts. Left
 *  alone, its crow steals its hat now and then.
 *  It always faces the camera. */
export function ScarecrowBoss(props: Omit<PostMonsterProps, "facing">) {
    return (
        <PostMonster {...props} facing={Math.PI} look={look}>
            <BossTell />
        </PostMonster>
    );
}

function BossTell() {
    const entity = useEntity();
    return (
        <CrackTell
            tellSeconds={kind.tellSeconds}
            activeSeconds={kind.activeSeconds}
            readTell={() => readKnotTell(entity, kind)}
        />
    );
}
