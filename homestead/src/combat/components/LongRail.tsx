import { arrowLoose3, cardSlide } from "@spawnite/assets/sounds";
import { monsterScarecrowRail } from "@spawnite/assets/sprites";
import railData from "@spawnite/assets/sprites/characters/monster-scarecrow-rail.json";
import {
    HayknotAct,
    HayknotVariant,
    hayknotVariants,
    type HayknotState,
} from "../hayknots";
import {
    measureRow,
    railFall,
    railRows,
    readDrawnWay,
    readRowFrame,
} from "../scarecrowRows";
import { HayknotTell } from "./Hayknot";
import {
    defineFrameSheet,
    PostMonster,
    type PostMonsterLook,
    type PostMonsterProps,
} from "./PostMonster";

const variant = HayknotVariant.LongRail;

/** What the long rail sounds like. */
export const longRailSounds: readonly string[] = [cardSlide, arrowLoose3];

/** The frame the long rail shows. A cut never hides its tell or its swing,
 *  which the player dodges by. */
function readLongRailFrame(
    { act, seconds, facingX, facingZ }: HayknotState,
    sinceHurtSeconds: number,
) {
    const rows = railRows[readDrawnWay(facingX, facingZ)];
    if (act === HayknotAct.Tell) return readRowFrame(rows.tell, seconds);
    if (act === HayknotAct.Lash) return readRowFrame(rows.swing, seconds);
    if (sinceHurtSeconds < measureRow(rows.hurt))
        return readRowFrame(rows.hurt, sinceHurtSeconds);
    if (act === HayknotAct.Idle) return readRowFrame(rows.idle, seconds, true);
    return readRowFrame(
        [...rows.swing, ...rows.recover],
        hayknotVariants[variant].activeSeconds + seconds,
    );
}

const look: PostMonsterLook<keyof typeof railData.frames> = {
    name: "LongRail",
    variant,
    ai: {
        is: "a scarecrow with a long rail, which swings it all the way round over a marked circle and staggers after",
        actions: ["step out of its circle", "cut it while it staggers"],
    },
    sheet: defineFrameSheet({ image: monsterScarecrowRail, data: railData }),
    readFrame: readLongRailFrame,
    fall: railFall,
    puffColour: "#cbb892",
    tellSound: { file: cardSlide, pitch: [0.45, 0.52], volume: 0.8 },
    blowSound: { file: arrowLoose3, pitch: [0.45, 0.52], volume: 1 },
};

/** The weathered straw its ring blows out over grass. */
const matter = ["#c9b78f", "#a08e6a", "#ddd0ae"];

/** The farm's long-rail scarecrow: it turns to a player within 6 m, cocks
 *  its rail while a ring in the grass grows out from its post, swings once
 *  round over the whole circle, and staggers open to cuts. */
export function LongRail(props: PostMonsterProps) {
    return (
        <PostMonster {...props} look={look}>
            <HayknotTell variant={variant} matter={matter} />
        </PostMonster>
    );
}
