import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
    MathUtils,
    Vector3,
    type Camera,
    type PerspectiveCamera,
    type Vector3Like,
} from "three";
import {
    DamagedEvent,
    readLocalCharacter,
    TransformTrait,
    useEvent,
    useFloatingText,
    useWorld,
    type Entity,
    type FloatingTextHandle,
} from "@spawnite/engine";
import { comboColors } from "../combo";
import {
    damageNumberTuning,
    readHeadHeight,
    readNumberFrame,
    readNumberShift,
    readNumberSide,
    showOnBoard,
    stepBoard,
    type BoardNumber,
} from "../damageNumbers";
import { GateRootTrait } from "../gateRoot";
import { hitEffects, hitFeel } from "../hitFeel";
import { CleaveStruckEvent } from "../rootcleaver";
import { SkillName, SkillStruckEvent } from "../skillHits";
import { swings, SwordStruckEvent } from "../swordplay";
import { healthBarHeight } from "./OverheadHealth";
import { isReduced } from "./Rootcleaver";
import { numberFace, useNumberFace } from "./numberFace";

/** A burn's tick's colour, the fire bolt's flame. */
const burnColor = "#ff9a3c";

/** Metres over the adventurer's feet a number starts: over its health
 *  bar. */
const overBarHeight = healthBarHeight + 0.2;

/** Lines a number starts over that point, so its lower edge sits on the
 *  head. */
const footLines = 0.6;

/** The screen height `fontPixels` is set for. */
const referenceHeight = 1080;

/** A blow on the player: a red that no level's colour shares. */
const hurtColor = "#ff5c5c";

/** Seconds the engine's pool keeps a number at most: past any held
 *  world's idle frames, since the frame loop ends each one. */
const poolSeconds = 600;

/** One hit's number to show. */
interface ShownHit {
    target: Entity;
    at: Readonly<Vector3Like>;
    damage: number;
    sizeScale: number;
    color: string;
    /** Metres over the body's feet the number starts. */
    height: number;
    /** Where the fighter on the other end of the blow stands, whose face
     *  the number keeps clear of, where the view knows it. */
    other: Readonly<Vector3Like> | undefined;
}

/** A number the view draws: its place on the board, its damage, its pool
 *  handle, the class that finds its text, and the text once found. */
interface DrawnNumber extends BoardNumber<Entity> {
    damage: number;
    handle: FloatingTextHandle;
    className: string;
    element: HTMLElement | null;
    /** Lines it stands to the side of the head. */
    side: number;
}

/** The numbers' face: the library's pixel face at its regular weight, whose
 *  2 stays open where the bold's reads as an 8, with a dark
 *  outline, hidden until the frame loop first places them. */
const numberStyle = `.dn { opacity: 0; font-family: "${numberFace}", sans-serif; font-weight: 400; line-height: 1; white-space: nowrap; letter-spacing: 0.02em; -webkit-text-stroke: 0.1em #1b120a; paint-order: stroke fill; text-shadow: 0 0.08em 0 #1b120a; transform-origin: 50% 100%; }`;

/** Writes the numbers' face into the page once. */
function requireNumberStyle() {
    if (document.querySelector("style[data-damage-numbers]")) return;
    const element = document.createElement("style");
    element.dataset.damageNumbers = "";
    element.textContent = numberStyle;
    document.head.append(element);
}

const frame = { rise: 0, scale: 1, opacity: 1 };
const right = new Vector3();
const forward = new Vector3();
const eye = new Vector3();
let serial = 0;

/** Metres one CSS pixel covers at `at`, on a canvas `height` pixels tall.
 *  ponytail: the engine's measureMetresPerPixel, which no package exports;
 *  use it once it does. */
function readMetresPerPixel(
    camera: Camera,
    at: Readonly<Vector3Like>,
    height: number,
) {
    camera.getWorldDirection(forward);
    camera.getWorldPosition(eye);
    const depth = Math.max(
        0,
        (at.x - eye.x) * forward.x +
            (at.y - eye.y) * forward.y +
            (at.z - eye.z) * forward.z,
    );
    //  The farm's camera is a perspective one, Camera2D's perspective
    //  projection.
    const { fov, zoom } = camera as PerspectiveCamera;
    return (2 * depth * Math.tan(MathUtils.degToRad(fov) / 2)) / zoom / height;
}

/** Each hit's damage just over what it struck, one at a time: a new hit's
 *  takes the older one's place, rises a little and fades. A finisher's is larger, an
 *  empowered one's larger again in its level's colour, and a blow on the
 *  player is red. Props and the ground take none. */
export function DamageNumbers() {
    const world = useWorld();
    const camera = useThree((state) => state.camera);
    const height = useThree((state) => state.size.height);
    const numbers = useFloatingText();
    const boardRef = useRef<DrawnNumber[]>([]);
    //  The canvas's clock: the world's seconds, which hold while it holds
    //  and slow with it, so a pause, the devtools' slow motion and a
    //  stepped recording show the motion a player sees.
    const clockRef = useRef({ seconds: 0, elapsed: -1 });
    useNumberFace();
    //  ponytail: the engine's floating text ages a text on every frame
    //  drawn, a held world's idle frames included, and has no layout, so
    //  each number's place, size and motion are written here on the
    //  canvas's clock and it ends here. An engine layout for a text pool,
    //  on that clock, would lift it.
    useFrame(({ clock, size }) => {
        const clockState = clockRef.current;
        const deltaSeconds =
            clockState.elapsed < 0
                ? 0
                : Math.max(0, clock.elapsedTime - clockState.elapsed);
        clockState.elapsed = clock.elapsedTime;
        clockState.seconds += deltaSeconds;
        const board = boardRef.current;
        if (board.length === 0) return;
        const now = clockState.seconds;
        for (const number of stepBoard(board, { now }))
            number.handle.dismiss({ fadeSeconds: 0 });
        const linePixels = Math.round(
            (damageNumberTuning.fontPixels * size.height) / referenceHeight,
        );
        const reduced = isReduced();
        for (const number of board) {
            number.element ??= document.querySelector<HTMLElement>(
                `.${number.className}`,
            );
            const element = number.element;
            if (!element) continue;
            readNumberFrame(now - number.shownSeconds, frame, reduced);
            const lift = (frame.rise + footLines) * linePixels;
            element.style.fontSize = `${Math.round(linePixels * number.sizeScale)}px`;
            element.style.transform = `translate(${(number.side * linePixels).toFixed(1)}px, ${(-lift).toFixed(1)}px) scale(${frame.scale.toFixed(3)})`;
            element.style.opacity = frame.opacity.toFixed(3);
        }
    });
    const readPlayerPosition = () =>
        readLocalCharacter(world)?.get(TransformTrait)?.position;
    const show = (hit: ShownHit) => {
        if (!hitEffects.damageNumbers) return;
        requireNumberStyle();
        const board = boardRef.current;
        const now = clockRef.current.seconds;
        //  Hits on one target in the same frame show as one sum.
        const joined = board.find(
            (number) =>
                number.target === hit.target && number.shownSeconds === now,
        );
        if (joined) {
            joined.damage += hit.damage;
            joined.sizeScale = Math.max(joined.sizeScale, hit.sizeScale);
            joined.handle.update({ text: String(joined.damage) });
            return;
        }
        serial += 1;
        const className = `dn-${serial}`;
        //  A number over one fighter rises past the other's face where the
        //  two line up on screen, as a fighter north of a pea stands over
        //  it, so it moves aside, away from the other.
        const lean = readNumberSide(serial);
        right.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
        const { shift, away } = hit.other
            ? readNumberShift(hit.at, hit.other, {
                  right,
                  lean,
                  metresPerPixel: readMetresPerPixel(camera, hit.at, height),
              })
            : { shift: 0, away: 0 };
        const handle = numbers.show({
            at: {
                x: hit.at.x + right.x * shift,
                y: hit.at.y + hit.height,
                z: hit.at.z + right.z * shift,
            },
            text: String(hit.damage),
            color: hit.color,
            //  Ended by the frame loop above, on the canvas's clock.
            seconds: poolSeconds,
            rise: 0,
            fade: false,
            className: `dn ${className}`,
        });
        const drawn: DrawnNumber = {
            target: hit.target,
            shownSeconds: now,
            sizeScale: hit.sizeScale,
            damage: hit.damage,
            handle,
            className,
            element: null,
            //  Its drift leans away from the other fighter, so it never
            //  carries the number back over that face.
            side: away === 0 ? lean : away * Math.abs(lean),
        };
        for (const evicted of showOnBoard(board, drawn))
            evicted.handle.dismiss({ fadeSeconds: 0 });
    };
    useEvent(SwordStruckEvent, ({ entity, record }) => {
        if (!entity) return;
        const isFinisher = !!swings[record.swing - 1]?.isHeavy;
        show({
            target: entity,
            at: record,
            damage: record.damage,
            sizeScale:
                record.level > 0
                    ? damageNumberTuning.empoweredScale
                    : isFinisher
                      ? damageNumberTuning.finisherScale
                      : 1,
            color: comboColors[record.level],
            height: readHeadHeight(entity.get(GateRootTrait)),
            other: readPlayerPosition(),
        });
    });
    useEvent(CleaveStruckEvent, ({ entity, record }) => {
        if (!entity) return;
        show({
            target: entity,
            at: record,
            damage: record.damage,
            sizeScale: damageNumberTuning.finisherScale,
            color: comboColors[0],
            height: readHeadHeight(entity.get(GateRootTrait)),
            other: readPlayerPosition(),
        });
    });
    useEvent(SkillStruckEvent, ({ entity, record }) => {
        if (!entity) return;
        show({
            target: entity,
            at: record,
            damage: record.damage,
            sizeScale:
                record.level > 0
                    ? damageNumberTuning.empoweredScale
                    : record.pauseSeconds >= hitFeel.heavyPauseSeconds
                      ? damageNumberTuning.finisherScale
                      : 1,
            color:
                record.skill === SkillName.Burn
                    ? burnColor
                    : comboColors[record.level],
            height: readHeadHeight(entity.get(GateRootTrait)),
            other: readPlayerPosition(),
        });
    });
    useEvent(DamagedEvent, ({ entity, record }) => {
        if (!entity || entity !== readLocalCharacter(world)) return;
        const position = entity.get(TransformTrait)?.position;
        if (!position) return;
        show({
            target: entity,
            at: position,
            damage: record.amount,
            sizeScale: 1,
            color: hurtColor,
            height: overBarHeight,
            other: record.source?.get(TransformTrait)?.position,
        });
    });
    return null;
}
