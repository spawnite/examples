import { useFrame } from "@react-three/fiber";
import {
    Anchor,
    Bar,
    Button,
    ButtonVariant,
    Hud,
    Image,
    Panel,
    Row,
    Slot,
    Stack,
    readTrait,
    Text,
    TransformTrait,
    useCharacter,
    useMessage,
    useWorld,
    findGroundHeight,
    findGroundUnder,
    isMotionReduced,
    useSettings,
    type Position,
    type ReadonlyVector3,
    type World,
} from "@spawnite/engine";
import {
    createContext,
    use,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
    type RefObject,
} from "react";
import {
    DoubleSide,
    Mesh,
    Shape,
    Vector3,
    type Group,
    type Material,
    type MeshBasicMaterial,
} from "three";
import { findGoalRoute } from "./goalRoute";
import { KitStillContext } from "./kitMesh";
import { useSayingPlace } from "./sayingPlace";

import { villageGuideMessages } from "./guideMessages";

//  A first session's guide that shows the one next thing in the world and
//  never takes control, as Hay Day's pointing hand and Stardew Valley's
//  quest marker do: a marker over the goal, a card in a corner that draws
//  the goal as pictures and counts, a ghost of a building a site will
//  become, and a villager's one line. The engine's tutorials() dims the
//  screen and holds every tap until the player acts; these hold nothing,
//  so the player may ignore them. Which goal is next is the game's.

/** The plate a tag over the world draws on where a game gives none of
 *  its own look. */
const plateClass =
    "rounded-md border-2 border-white/70 bg-black/60 px-1.5 py-1 text-white";

/** A picture drawn crisp at any size, as the kit's painted cards are. */
const pictureClass = "[image-rendering:pixelated]";

/** What `WorldTag` takes. */
export interface WorldTagProps {
    /** Metres from its parent to the point it stands centred on. */
    position: Position;
    children: ReactNode;
    /** Classes on its plate, in place of its own. */
    className?: string;
}

/** A plate over the world, at a point, that no tap lands on: a marker's
 *  picture or a ghost site's cost. It keeps inside the screen, off the
 *  HUD's slot Panels and off the other tags and sayings, so a phone's
 *  corner or a neighbour's plate never covers it. */
export function WorldTag({ position, children, className }: WorldTagProps) {
    return (
        <group position={position}>
            <Panel
                anchor={Anchor.At}
                keepOnScreen
                keepApart
                className={className ?? plateClass}
            >
                {children}
            </Panel>
        </group>
    );
}

/** What `GoalMarker` takes. */
export interface GoalMarkerProps {
    /** The point on the ground it marks. */
    position: Position;
    /** The picture over it, the result the goal gives, such as a sheaf
     *  over a plot to sow. */
    image: string | undefined;
    /** What the picture is, for a reader. */
    label: string;
    /** Metres over the ground the picture floats.
     *  @defaultValue `2.6` */
    height?: number;
    /** Metres across the glowing ring on the ground, its outer edge.
     *  @defaultValue `1.8` */
    size?: number;
    /** Classes on the picture's plate, in place of its own. */
    className?: string;
    /** The ring's colour, such as a second one for the goals that matter
     *  most.
     *  @defaultValue `"#ffe08a"` */
    colour?: string;
    /** Draws it at rest: still, its picture smaller and the whole of it
     *  faint, for a place that holds nothing to do yet, such as a board
     *  whose requests are all on their way. */
    resting?: boolean;
    /** Drawn after the picture on its plate, such as a mark that names
     *  the goal's kind for a player who cannot tell its colour apart. */
    children?: ReactNode;
    /** Shrinks the picture away to its anchor, the ring staying, such as
     *  while the marked thing's own prompt shows. It grows back half a
     *  second after this turns false, so a step along a prompt's edge
     *  never flickers it.
     *  @defaultValue `false` */
    hidden?: boolean;
}

/** Seconds of one bob, and the metres it rises. */
const bob = { seconds: 1.1, metres: 0.18 };
const ringColor = "#ffe08a";
/** The ring's glow at its middle and how far each bob moves it, and the
 *  glow a resting marker holds. */
const ringGlow = { middle: 0.55, swing: 0.15, resting: 0.18 };
//  The gold alone fades into snow and into a pale path, so a dark line
//  either side holds the ring on any ground, as Stardew Valley outlines
//  its markers; a resting marker's edge stays as faint as its gold.
const ringEdge = { color: "#2a1d0e", active: 0.65, resting: 0.16 };

/** Seconds `hidden` must have stayed false before the picture grows
 *  back, and the seconds the picture takes to shrink or grow. */
const pictureHide = { returnSeconds: 0.5, growSeconds: 0.18 };

//  Stardew Valley's help-wanted board draws its mark only while a request
//  waits, and Hay Day's order board leaves a waiting slot quiet: a marker
//  over a place with nothing to do yet rests rather than calls.
/** The one goal now: a picture bobbing over its point, the result it
 *  gives, and a ring glowing on the ground under it. A scene mounts one
 *  at a time, so the player always knows the next thing and never has a
 *  list. While motion is reduced it holds still. */
export function GoalMarker({
    position,
    image,
    label,
    height = 2.6,
    size = 1.8,
    className,
    colour = ringColor,
    resting = false,
    children,
    hidden = false,
}: GoalMarkerProps) {
    const bobRef = useRef<Group>(null);
    const ringRef = useRef<Group>(null);
    const glowRef = useRef<MeshBasicMaterial>(null);
    const edgesRef = useRef<(MeshBasicMaterial | null)[]>([]);
    const isMotionStill = useSettings(isMotionReduced);
    const isStill = isMotionStill || resting;
    //  The picture's scale, from gone at 0 to whole at 1, and the seconds
    //  since `hidden` last held.
    const [pictureScale, setPictureScale] = useState(hidden ? 0 : 1);
    const pictureRef = useRef({
        scale: hidden ? 0 : 1,
        shownSeconds: hidden ? 0 : pictureHide.returnSeconds,
    });
    useFrame(({ clock }, delta) => {
        const picture = pictureRef.current;
        picture.shownSeconds = hidden ? 0 : picture.shownSeconds + delta;
        const goal = picture.shownSeconds >= pictureHide.returnSeconds ? 1 : 0;
        const step = isMotionStill ? 1 : delta / pictureHide.growSeconds;
        const scale =
            goal > picture.scale
                ? Math.min(goal, picture.scale + step)
                : Math.max(goal, picture.scale - step);
        if (scale !== pictureRef.current.scale) {
            picture.scale = scale;
            setPictureScale(scale);
        }
        const wave = isStill
            ? 0
            : Math.sin((clock.elapsedTime / bob.seconds) * Math.PI * 2);
        if (bobRef.current) bobRef.current.position.y = wave * bob.metres;
        ringRef.current?.scale.setScalar(1 + wave * 0.06);
        const glow = resting
            ? ringGlow.resting
            : ringGlow.middle + wave * ringGlow.swing;
        if (glowRef.current) glowRef.current.opacity = glow;
        for (const edge of edgesRef.current)
            if (edge)
                edge.opacity = resting ? ringEdge.resting : ringEdge.active;
    });
    return (
        <group position={position}>
            <group
                ref={ringRef}
                rotation={[-Math.PI / 2, 0, 0]}
                position={[0, 0.06, 0]}
            >
                {[
                    [0.4, 0.43],
                    [0.47, 0.5],
                ].map(([inner, outer], index) => (
                    <mesh key={inner} renderOrder={1}>
                        <ringGeometry args={[size * inner, size * outer, 48]} />
                        <meshBasicMaterial
                            ref={(edge) => {
                                edgesRef.current[index] = edge;
                            }}
                            color={ringEdge.color}
                            transparent
                            depthWrite={false}
                            toneMapped={false}
                        />
                    </mesh>
                ))}
                <mesh renderOrder={2}>
                    <ringGeometry args={[size * 0.43, size * 0.47, 48]} />
                    <meshBasicMaterial
                        ref={glowRef}
                        color={colour}
                        transparent
                        depthWrite={false}
                        side={DoubleSide}
                        toneMapped={false}
                    />
                </mesh>
            </group>
            <group ref={bobRef}>
                {/*  It shrinks to its anchor and grows from it, and stands
                     gone at none, keeping no place another tag must clear. */}
                {pictureScale > 0 && (
                    <group position={[0, height, 0]}>
                        <Panel
                            anchor={Anchor.At}
                            keepOnScreen
                            keepApart
                            className={`${className ?? plateClass}${resting ? " opacity-55" : ""}`}
                            //  A string, since React writes a bare number in px.
                            style={{
                                scale: String(1 - (1 - pictureScale) ** 2),
                            }}
                        >
                            {image && (
                                <Image
                                    src={image}
                                    label={label}
                                    className={`${resting ? "size-6" : "size-9"} ${pictureClass}`}
                                />
                            )}
                            {children}
                        </Panel>
                    </group>
                )}
            </group>
        </group>
    );
}

/** What `HudMarker` takes. */
export interface HudMarkerProps {
    /** The HUD element it rings: a ref, or the id of an element on the
     *  page, such as a picker's card or a toolbar's slot. */
    target: RefObject<Element | null> | string;
    /** Classes on the ring, in place of its own. */
    className?: string;
}

/** The ring's look where a game gives none: the marker's gold, pulsing
 *  but for a player who asks for reduced motion. */
const hudRingClass =
    "rounded-lg border-4 border-[#ffe08a] shadow-[0_0_14px_#ffe08a] animate-pulse motion-reduce:animate-none";

/** Pixels the ring stands out past its element's edge. */
const hudRingOutset = 4;

/** The goal's marker on a HUD element rather than in the world: a ring
 *  that pulses round it, such as the card a picker should choose, as Hay
 *  Day's hand points at a button. It follows the element as it moves,
 *  shows nothing while the element is off the page, and no tap lands on
 *  it. A scene mounts it beside the one world marker it belongs to. */
export function HudMarker({ target, className }: HudMarkerProps) {
    const ringRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let frame = 0;
        const place = () => {
            frame = requestAnimationFrame(place);
            const ring = ringRef.current;
            if (!ring) return;
            const element =
                typeof target === "string"
                    ? document.getElementById(target)
                    : target.current;
            const box = element?.getBoundingClientRect();
            if (!box || box.width === 0) {
                ring.style.display = "none";
                return;
            }
            ring.style.display = "block";
            ring.style.transform = `translate(${box.left - hudRingOutset}px, ${box.top - hudRingOutset}px)`;
            ring.style.width = `${box.width + hudRingOutset * 2}px`;
            ring.style.height = `${box.height + hudRingOutset * 2}px`;
        };
        place();
        return () => cancelAnimationFrame(frame);
    }, [target]);
    //  Fixed to the viewport, where the element's box is measured, over
    //  every panel.
    return (
        <Stack
            ref={ringRef}
            className={`pointer-events-none fixed top-0 left-0 z-50 hidden ${className ?? hudRingClass}`}
        >
            {null}
        </Stack>
    );
}

/** What `GoalArrow` takes. */
export interface GoalArrowProps {
    /** The point on the ground it points the character toward, or null
     *  for none. */
    target: Position | null;
    /** Metres of the walk left to the target within which it has faded
     *  out, where the marker over the target is in view.
     *  @defaultValue `5` */
    near?: number;
    /** Its colour, a pale paint the frame's exposure tints.
     *  @defaultValue `"#f6ead0"` */
    colour?: string;
}

/** The arrow's look: the metres ahead of the feet it glides from and to
 *  each pulse, the seconds a pulse takes, its size, its colour, a chalky
 *  pale the frame's exposure tints, and its most opacity. */
const arrowGlide = {
    from: 1.2,
    to: 2.6,
    pulseSeconds: 1.5,
    length: 0.65,
    width: 0.9,
    colour: "#f6ead0",
    opacity: 0.9,
    /** Metres past `near` over which it fades in. */
    fade: 3,
    /** Metres over the ground, clear of a path's blocks, as a drop. */
    lift: 0.04,
};

/** A chevron in the plane, its tip at +y, which the mesh lays flat to
 *  point along -z. */
function makeChevron() {
    const { length, width } = arrowGlide;
    const half = width / 2;
    const thickness = length * 0.42;
    const shape = new Shape();
    shape.moveTo(0, length / 2);
    shape.lineTo(half, -length / 2 + thickness * 0.4);
    shape.lineTo(half, -length / 2);
    shape.lineTo(0, length / 2 - thickness);
    shape.lineTo(-half, -length / 2);
    shape.lineTo(-half, -length / 2 + thickness * 0.4);
    shape.closePath();
    return shape;
}

const chevron = makeChevron();

/** Seconds between the arrow's asks for its route, so it keeps up with
 *  a running character while a search runs a few times a second. */
const routeSeconds = 0.25;

/** The way the arrow follows: the feet, then each corner the navmesh's
 *  route turns at, then the goal. Its points after the feet are copied in
 *  at each ask, kept across the frames between. */
interface ArrowWay {
    points: Vector3[];
    count: number;
    askedAt: number;
    target: Position | null;
}

//  The route's goal, and a point found along the way, written in place.
const routeTo = new Vector3();
const wayAt = new Vector3();
const wayAhead = new Vector3();

/** Asks the navmesh for the way from `feet` to `target`, the line between
 *  them where the map has no navmesh or it refuses the route, and the
 *  route's corners alone where it answers one. */
function askArrowWay(
    world: World,
    way: ArrowWay,
    feet: ReadonlyVector3,
    target: Position,
) {
    const route = findGoalRoute(world, { feet, goal: target });
    routeTo.set(...target);
    way.count = 1;
    //  The route's first corner is its start, which the feet replace. A
    //  partial route ends at the floor nearest the goal, and the arrow
    //  with it: past there the marker shows where the goal lies.
    for (const corner of route?.corners?.slice(1) ?? [])
        addWayPoint(way, corner);
    if (!route?.corners) addWayPoint(way, routeTo);
}

/** Adds `point` to the end of `way`, growing its points only past the
 *  most it has held. */
function addWayPoint(way: ArrowWay, point: Vector3) {
    const kept = way.points[way.count];
    if (kept) kept.copy(point);
    else way.points.push(point.clone());
    way.count += 1;
}

/** Writes into `out` the point `distance` metres along `way` from its
 *  start, on the ground's plane, its end past the way's length; answers
 *  the way's length. */
function findWayPoint(way: ArrowWay, distance: number, out: Vector3) {
    let walked = 0;
    let previous = way.points[0];
    out.copy(previous);
    for (let index = 1; index < way.count; index += 1) {
        const point = way.points[index];
        const length = Math.hypot(point.x - previous.x, point.z - previous.z);
        if (walked + length >= distance && length > 0) {
            const share = (distance - walked) / length;
            out.set(
                previous.x + (point.x - previous.x) * share,
                0,
                previous.z + (point.z - previous.z) * share,
            );
            return Infinity;
        }
        walked += length;
        previous = point;
        out.copy(point);
    }
    return walked;
}

//  Ghost of Tsushima's guiding wind and Fortnite's objective pulse point
//  straight at a goal and leave the route to the player, where Fable's
//  trail follows the walkable way. Here a straight arrow led into rock
//  wherever a wall stood between the player and the goal, such as a
//  mine's pillar, so it follows the navmesh's route as Fable's trail does,
//  and points straight only where a map has none. The marker over the goal
//  only helps once it is on screen. The arrow lies on the ground as the
//  kit's water drops do, at the ground's height, a pale paint the frame's
//  exposure tints rather than a glow, drawn over the cover so it shows
//  across a meadow.
/** A faint chevron on the ground ahead of the player's character, turned
 *  along the walkable way to the goal, that fades in by the feet, glides
 *  on along that way and fades out, again and again, gone as the
 *  character nears the goal. It holds nothing, as the marker holds
 *  nothing. */
export function GoalArrow({
    target,
    near = 5,
    colour = arrowGlide.colour,
}: GoalArrowProps) {
    const world = useWorld();
    const character = useCharacter();
    const arrowRef = useRef<Mesh>(null);
    const glowRef = useRef<MeshBasicMaterial>(null);
    const wayRef = useRef<ArrowWay>({
        points: [new Vector3()],
        count: 0,
        askedAt: -Infinity,
        target: null,
    });
    useFrame(({ clock }) => {
        const arrow = arrowRef.current;
        const glow = glowRef.current;
        if (!arrow || !glow) return;
        const feet =
            character && readTrait(character, TransformTrait)?.position;
        if (!feet || !target) {
            arrow.visible = false;
            return;
        }
        const way = wayRef.current;
        const now = clock.elapsedTime;
        if (way.target !== target || now - way.askedAt >= routeSeconds) {
            way.target = target;
            way.askedAt = now;
            askArrowWay(world, way, feet, target);
        }
        way.points[0].copy(feet);
        //  By the walk left, not the line: a goal 2 m away behind a wall
        //  still has its walk round to show.
        const wayLength = findWayPoint(way, Infinity, wayAt);
        const shown = Math.min(
            Math.max((wayLength - near) / arrowGlide.fade, 0),
            1,
        );
        //  Nearer than half its length, its tip would pass the goal.
        arrow.visible = shown > 0 && wayLength > arrowGlide.length / 2;
        if (!arrow.visible) return;
        const pulse = (now / arrowGlide.pulseSeconds) % 1;
        //  Eased out, so it sets off briskly and settles as it fades.
        const glide = 1 - (1 - pulse) * (1 - pulse);
        //  Its tip never passes a goal nearer than the glide, as `near` may
        //  let one be.
        const ahead = Math.min(
            arrowGlide.from + (arrowGlide.to - arrowGlide.from) * glide,
            wayLength - arrowGlide.length / 2,
        );
        findWayPoint(way, ahead, wayAt);
        //  Turned toward the way a length on, so it swings round a corner
        //  as it glides up to it rather than at it.
        findWayPoint(way, ahead + arrowGlide.length, wayAhead);
        const { x, z } = wayAt;
        //  The ground under the arrow, of however many Landscapes stand.
        const ground = findGroundUnder(world, { x, y: feet.y, z });
        const y = findGroundHeight(world, { x, z }, { ground }) ?? feet.y;
        arrow.position.set(x, y + arrowGlide.lift, z);
        arrow.rotation.set(
            -Math.PI / 2,
            0,
            Math.atan2(x - wayAhead.x, z - wayAhead.z),
            "YXZ",
        );
        glow.opacity = arrowGlide.opacity * shown * Math.sin(pulse * Math.PI);
    });
    return (
        <mesh ref={arrowRef} visible={false} renderOrder={10}>
            <shapeGeometry args={[chevron]} />
            <meshBasicMaterial
                ref={glowRef}
                color={colour}
                transparent
                depthWrite={false}
                //  Over the meadow's knee-high flowers, which hid the arrow
                //  wherever it left the path.
                depthTest={false}
                side={DoubleSide}
            />
        </mesh>
    );
}

/** One picture in a goal, and its count where it has one. */
export interface GoalPiece {
    image: string | undefined;
    /** What the picture is, for a reader. */
    label: string;
    /** How many the player has. */
    have?: number;
    /** How many the goal takes, which `have` fills toward. */
    need?: number;
    /** A press on the piece, such as opening the good's page in a book;
     *  none leaves it a picture. */
    onPress?: () => void;
}

/** Whether a piece stands on a `GoalPress`'s face, whose own press lies
 *  under it: there a count holds a press, so the card's press never takes
 *  it. Elsewhere, such as a tag no tap lands on, the piece lets a press
 *  through as any picture does. */
const OnGoalPressContext = createContext(false);

/** The classes that keep a press on a count of a `GoalPress`'s face. */
const useCountHold = () =>
    use(OnGoalPressContext) ? "pointer-events-auto" : "";

/** What `PiecePress` takes: the piece, and its face. */
interface PiecePressProps extends Pick<
    GoalPiece,
    "label" | "have" | "need" | "onPress"
> {
    className?: string;
    children: ReactNode;
}

/** A piece's face, a button where the piece has a press, named for a
 *  reader by the piece and its count, "Wood, 1 of 2", and 44 px across
 *  on touch whatever the art's size. */
function PiecePress({
    label,
    have,
    need,
    onPress,
    className,
    children,
}: PiecePressProps) {
    const hold = useCountHold();
    if (!onPress) return children;
    const count =
        need !== undefined
            ? `, ${Math.min(have ?? 0, need)} of ${need}`
            : have !== undefined
              ? `, ${have}`
              : "";
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={`${label}${count}`}
            onPress={onPress}
            //  A finger's 44 px on touch around art of any size.
            className={`${hold} pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px] ${className ?? ""}`}
        >
            {children}
        </Button>
    );
}

/** What `GoalPieces` takes. */
export interface GoalPiecesProps {
    /** The goal's chain, each link's pieces joined by a plus, and the
     *  links by an arrow: wheat, then coins; wood and stone, then a mill. */
    chain: readonly (readonly GoalPiece[])[];
    /** Classes on a count its need covers. */
    coveredClassName?: string;
}

/** A glyph between pieces. */
function Joint({ glyph }: { glyph: string }) {
    return (
        <Text size="sm" className="px-0.5 text-inherit opacity-70">
            {glyph}
        </Text>
    );
}

/** One piece: its picture, its count over its need, and a bar under it
 *  that fills as the count does. */
function Piece({
    image,
    label,
    have,
    need,
    onPress,
    coveredClassName,
}: GoalPiece & Pick<GoalPiecesProps, "coveredClassName">) {
    const isCovered = need !== undefined && (have ?? 0) >= need;
    const value =
        need !== undefined
            ? `${Math.min(have ?? 0, need)}/${need}`
            : have !== undefined
              ? `${have}`
              : null;
    const hold = useCountHold();
    return (
        //  A count keeps a press off a card's own press under it, linked
        //  or not; a bare picture lets it through.
        <Stack gap="xs" className={value ? hold : undefined}>
            <PiecePress label={label} have={have} need={need} onPress={onPress}>
                <Row gap="xs">
                    {image && (
                        <Image
                            src={image}
                            label={label}
                            className={`size-6 ${pictureClass}`}
                        />
                    )}
                    {value && (
                        <Text
                            size="sm"
                            className={`tabular-nums ${isCovered ? coveredClassName : "text-inherit"}`}
                        >
                            {value}
                        </Text>
                    )}
                </Row>
            </PiecePress>
            {need !== undefined && need > 0 && (
                <Bar
                    label={label}
                    value={have ?? 0}
                    maximum={need}
                    className="h-1 w-full"
                />
            )}
        </Stack>
    );
}

/** A goal drawn as pictures with no words: what it takes, an arrow, and
 *  what it gives, each count filling toward its need. Narrower than its
 *  pieces, such as a corner beside another on a phone, it wraps onto a
 *  second line, each piece whole and with the glyph before it. */
export function GoalPieces({
    chain,
    coveredClassName = "text-[#b9f08a]",
}: GoalPiecesProps) {
    return (
        <Row gap="sm" className="flex-wrap">
            {chain.map((link, linkIndex) => {
                //  A piece is keyed by its label, numbered where a link
                //  repeats one, so every goal a link could hold keys apart.
                const repeats = new Map<string, number>();
                return link.map((piece, pieceIndex) => {
                    const repeat = repeats.get(piece.label) ?? 0;
                    repeats.set(piece.label, repeat + 1);
                    const glyph =
                        pieceIndex > 0 ? "+" : linkIndex > 0 ? "→" : null;
                    return (
                        <Row
                            key={`${piece.label}#${repeat}`}
                            gap="sm"
                            className="shrink-0"
                        >
                            {glyph && <Joint glyph={glyph} />}
                            <Piece
                                {...piece}
                                coveredClassName={coveredClassName}
                            />
                        </Row>
                    );
                });
            })}
        </Row>
    );
}

/** One step of a goal's list: its picture, its words, and whether it is
 *  done. */
export interface GoalStep {
    image: string;
    label: string;
    title: string;
    isDone: boolean;
}

/** What `GoalSteps` takes: the steps, in order, and the classes on a done
 *  step's tick. */
export interface GoalStepsProps {
    steps: readonly GoalStep[];
    doneClassName?: string;
}

//  Stardew Valley's bundle and Animal Crossing's Nook Miles list each part
//  of a goal by name with its tick, where a row of pictures alone leaves
//  the player to guess what each one asks.
/** A goal's steps as a list, flush left: a tick for each done, the
 *  first not done ringed as a chapter's pip is, then each step's picture
 *  and its words. A gate's card of what opens it. */
export function GoalSteps({
    steps,
    doneClassName = "text-[#b9f08a]",
}: GoalStepsProps) {
    const next = steps.findIndex(({ isDone }) => !isDone);
    return (
        <Stack gap="xs" className="items-start">
            {steps.map(({ image, label, title, isDone }, index) => (
                <Row key={title} gap="sm">
                    <Text
                        size="sm"
                        className={`w-4 text-center ${
                            isDone ? doneClassName : "text-inherit opacity-80"
                        }`}
                    >
                        {isDone
                            ? "✓"
                            : index === next
                              ? pipGlyphs.next
                              : pipGlyphs.ahead}
                    </Text>
                    <Image
                        src={image}
                        label={label}
                        className={`size-6 ${pictureClass}`}
                    />
                    <Text size="sm" className="text-inherit">
                        {title}
                    </Text>
                </Row>
            ))}
        </Stack>
    );
}

/** A chapter of goals: its name, and a pip for each group of its steps,
 *  true where that group is done. The first pip not done is ringed. */
export interface GoalChapter {
    title: string;
    pips: readonly boolean[];
}

/** What `GoalPlate` takes. */
export interface GoalPlateProps {
    /** The step, in words, such as "Build the mill". */
    title: string;
    /** Drawn before the title, such as a milestone's star. */
    badge?: ReactNode;
    /** Where the step is done, then what it gives, joined by an arrow
     *  that means "gives": the mill, then flour. None where left out. */
    pictures?: readonly [GoalPiece, GoalPiece];
    /** What the step gives, in one short line. None where left out, so
     *  the plate holds the step alone. */
    gain?: string;
    /** Whether `gain` says what to do or what the step waits on, such as
     *  "Press it for the road ahead" or "Flour is being made", which a
     *  phone keeps on the screen. A phone folds a summary of what the step
     *  gives, which a reader still hears.
     *  @defaultValue `false` */
    isGainKept?: boolean;
    /** What the step still takes, each held against its need. */
    counts?: readonly GoalPiece[];
    /** What fills the counts, said beside them. */
    note?: string;
    /** The chapter the step belongs to, or none. */
    chapter?: GoalChapter | null;
    /** Classes on a count short of its need. */
    shortClassName?: string;
    /** A press on the plate, such as opening the far goal, as `GoalPress`
     *  takes it: a count keeps its own press or none, a picture with an
     *  `onPress` takes its own, and a bare picture passes it to the plate.
     *  None leaves the plate still. */
    onPress?: () => void;
    /** What the plate's own press does, for a reader.
     *  @defaultValue `title` */
    pressLabel?: string;
}

/** The glyph of a pip: done, the one now, and one ahead. */
const pipGlyphs = { done: "●", next: "◉", ahead: "○" };

/** A chapter's name and its pips, the done ones filled and the first
 *  not done ringed. */
export function GoalChapterRow({ title, pips }: GoalChapter) {
    const next = pips.indexOf(false);
    const glyphs = pips
        .map((isDone, index) =>
            isDone
                ? pipGlyphs.done
                : index === next
                  ? pipGlyphs.next
                  : pipGlyphs.ahead,
        )
        .join("");
    const done = pips.filter(Boolean).length;
    const progress = useMessage(
        villageGuideMessages["village.guide.chapterProgress"],
        {
            done: String(done),
            total: String(pips.length),
        },
    );
    return (
        <Row
            gap="sm"
            className="justify-between border-t border-current/20 pt-1.5"
        >
            <Text size="xs" className="text-inherit opacity-80">
                {title}
            </Text>
            <Row role="img" aria-label={progress}>
                <Text size="sm" className="tracking-[0.2em] text-inherit">
                    {glyphs}
                </Text>
            </Row>
        </Row>
    );
}

/** Where a step is done, an arrow, and what it gives. */
function PicturePair({
    pictures: [where, gives],
}: Required<Pick<GoalPlateProps, "pictures">>) {
    return (
        <Row gap="xs" className="shrink-0">
            {where.image && (
                <PiecePress label={where.label} onPress={where.onPress}>
                    <Image
                        src={where.image}
                        label={where.label}
                        className={`size-6 ${pictureClass}`}
                    />
                </PiecePress>
            )}
            <Text size="sm" className="text-inherit opacity-70">
                →
            </Text>
            {gives.image && (
                <PiecePress label={gives.label} onPress={gives.onPress}>
                    <Image
                        src={gives.image}
                        label={gives.label}
                        className={`size-6 ${pictureClass}`}
                    />
                </PiecePress>
            )}
        </Row>
    );
}

/** One count of what a step takes: its picture, then what the player has
 *  over the need, red while short and ticked once met. */
function PlateCount({
    image,
    label,
    have = 0,
    need,
    onPress,
    shortClassName,
}: GoalPiece & Pick<GoalPlateProps, "shortClassName">) {
    const isShort = need !== undefined && have < need;
    const hold = useCountHold();
    return (
        <PiecePress
            label={label}
            have={have}
            need={need}
            onPress={onPress}
            className="shrink-0"
        >
            <Row gap="xs" className={`${hold} min-h-[44px] shrink-0`}>
                {image && (
                    <Image
                        src={image}
                        label={label}
                        className={`size-5 ${pictureClass}`}
                    />
                )}
                <Text
                    size="sm"
                    tabular
                    className={`font-semibold ${isShort ? shortClassName : "text-inherit"}`}
                >
                    {need === undefined
                        ? `${have}`
                        : `${Math.min(have, need)}/${need}`}
                </Text>
                {need !== undefined && !isShort && (
                    <Text size="sm" className="text-inherit">
                        ✓
                    </Text>
                )}
            </Row>
        </PiecePress>
    );
}

//  Satisfactory's HUD names the chosen milestone and lists what it takes
//  and unlocks; Stardew Valley's journal words each quest. A row of
//  pictures says what to gather but never what it is for, so the plate
//  says the step and its gain in words, keeps the pictures beside them,
//  and draws the chapter as pips so the goal after shows without a list.
//  A phone's tracker folds to a line, as Genshin Impact's and Township's
//  do, so the plate over the farmer's ground keeps only what to do.
/** A goal in words: the step with where it is done and what it gives,
 *  the gain in one line, what it still takes held against its need, and
 *  its chapter's pips. On a phone it shows the step, its counts and a
 *  second line `isGainKept` marks, and a reader still hears a folded gain
 *  and the chapter. Each count stands 44 px tall, a press's least
 *  target. */
export function GoalPlate({
    title,
    badge,
    pictures,
    gain,
    isGainKept = false,
    counts = [],
    note,
    chapter,
    shortClassName = "text-[#ff9a7a]",
    onPress,
    pressLabel = title,
}: GoalPlateProps) {
    //  A phone's plate is as wide as its screen allows, so its words wrap
    //  there rather than push a close beside them past the edge.
    const face = (
        <Stack
            gap="xs"
            className="min-w-64 self-stretch items-stretch text-left max-sm:min-w-0 [@media(max-height:480px)]:min-w-0"
        >
            {/*  On a phone a kept gain stands under the step, beside the
                 pictures, so the plate grows no line for it. */}
            <Row
                gap="none"
                className="grid grid-cols-[1fr_auto] items-center gap-x-1.5 gap-y-1"
            >
                <Row gap="xs">
                    {badge}
                    <Text size="base" className="font-bold text-inherit">
                        {title}
                    </Text>
                </Row>
                {pictures && (
                    <Row gap="none" className="max-sm:row-span-2">
                        <PicturePair pictures={pictures} />
                    </Row>
                )}
                {gain && (
                    <Text
                        size="sm"
                        className={`col-span-2 text-inherit opacity-80 ${isGainKept ? "max-sm:col-span-1 max-sm:col-start-1" : "max-sm:sr-only"}`}
                    >
                        {gain}
                    </Text>
                )}
            </Row>
            {counts.length > 0 && (
                <Row gap="base" className="flex-wrap">
                    {counts.map((count) => (
                        <PlateCount
                            key={count.label}
                            {...count}
                            shortClassName={shortClassName}
                        />
                    ))}
                    {note && (
                        <Text size="sm" className="text-inherit opacity-80">
                            {note}
                        </Text>
                    )}
                </Row>
            )}
            {chapter && (
                <Stack gap="none" className="items-stretch max-sm:sr-only">
                    <GoalChapterRow {...chapter} />
                </Stack>
            )}
        </Stack>
    );
    return onPress ? (
        <GoalPress onPress={onPress} label={pressLabel}>
            {face}
        </GoalPress>
    ) : (
        face
    );
}

/** What `GoalPress` takes: its press, what it does for a reader, and the
 *  face it lies under. */
export interface GoalPressProps {
    onPress: () => void;
    label: string;
    children: ReactNode;
}

//  A button holds no button, so the press lies under the face, which lets
//  a press through to it but where a piece takes it, as a card whose whole
//  face links does on the web.
/** A goal card's own press over its whole face, such as opening the far
 *  goal: `GoalPlate`'s with an `onPress`, or a card of `GoalPieces`. A
 *  count keeps its own press or none, a picture with an `onPress` takes
 *  its own, and a bare picture passes the press to the card. */
export function GoalPress({ onPress, label, children }: GoalPressProps) {
    return (
        <Stack gap="none" className="relative self-stretch items-stretch">
            <Button
                variant={ButtonVariant.Plain}
                onPress={onPress}
                className="absolute -inset-2 rounded-md"
            >
                {/*  The face over it shows what it is; this names its
                     press to a reader. */}
                <Text className="sr-only">{label}</Text>
            </Button>
            <Stack
                gap="none"
                className="pointer-events-none relative self-stretch items-stretch"
            >
                <OnGoalPressContext value>{children}</OnGoalPressContext>
            </Stack>
        </Stack>
    );
}

/** What `Saying` takes. */
export interface SayingProps {
    /** The line, three to five words, or the words in spans of their own
     *  look, such as a bark and what it means. */
    text: ReactNode;
    /** The point on the ground of the one who says it. */
    position: Position;
    /** Metres over that point the bubble's tail stands.
     *  @defaultValue `2.3` */
    height?: number;
    /** An override on the bubble's pane that shows in the diff, such as a
     *  class that hides it in a fight. */
    className?: string;
}

//  A tail stands over the one who says it however far the bubble moved,
//  but inside its rounded corners, so it stays on the bubble when the
//  speaker stands at the very edge, as Stardew Valley keeps its tail on.
//  It is a triangle of borders round an empty box, so a reader hears the
//  line alone. Each tail's coloured edge runs from none to whole as the
//  point crosses the pane's edge, a hundredfold, so one shows at a time.
const tailClass =
    "ml-[clamp(0.75rem,var(--panel-point-x,50%),calc(100%-0.75rem))] size-0 -translate-x-1/2 self-start border-x-[0.375rem] border-x-transparent";
const upTailClass =
    "border-b-[length:clamp(0px,calc(-100*var(--panel-point-y,1px)),0.5rem)] border-b-[#fff8e6]";
const downTailClass =
    "border-t-[length:clamp(0px,calc(100*var(--panel-point-y,1px)),0.5rem)] border-t-[#fff8e6]";

/** A villager's one line in a bubble over their head, as Harvest Moon's
 *  villagers talk: short, and only where a picture cannot say it. The
 *  engine's `SpeechBubble` fades from 12 m off for a near camera; a
 *  diorama's eye stands 20 m off, so this one stays whole. Near the
 *  screen's edge, or beside a tag, the bubble moves clear and its tail
 *  stays on the one who says it, over the bubble where it moved below.
 *  Where it would cover the player's character, it rises over its head, and
 *  it hides while its speaker is out of view. */
export function Saying({
    text,
    position,
    height = 2.3,
    className = "",
}: SayingProps) {
    const [x, y, z] = position;
    const baseRef = useRef<Group>(null);
    const { mark, raise, isShown } = useSayingPlace(baseRef);
    return (
        <group ref={baseRef} position={[x, y + height, z]}>
            {/*  An Above Panel stands on the top of what its parent shows,
                 and this empty group shows nothing, so it stands on the
                 point. `keepOnScreen` keeps the bubble whole near the
                 screen's edge, and `keepApart` off a tag beside it. */}
            <group position-y={raise}>
                <Panel
                    anchor={Anchor.Above}
                    keepOnScreen
                    keepApart
                    className={`gap-0 ${mark} ${isShown ? "" : "invisible"} ${className}`}
                >
                    {/*  The bubble's tails: one over it where a neighbour's
                     tag pushed it below the one who says it, one under it
                     otherwise. The engine's point says which, as a length
                     CSS reads, above the pane's top where it is negative. */}
                    <Text className={`${tailClass} ${upTailClass}`}>{""}</Text>
                    <Text
                        as="p"
                        className="w-max max-w-48 rounded-xl bg-[#fff8e6] whitespace-normal px-2.5 py-1 text-[#3a2410] shadow-[0_2px_0_#00000040] [text-shadow:none]"
                    >
                        {text}
                    </Text>
                    <Text className={`${tailClass} ${downTailClass}`}>
                        {""}
                    </Text>
                </Panel>
            </group>
        </group>
    );
}

/** What `Ghost` takes. */
export interface GhostProps {
    /** The finished building, drawn faint. */
    children: ReactNode;
    /** How solid it draws, from 0 for unseen to 1 for whole.
     *  @defaultValue `0.28` */
    opacity?: number;
}

/** Its children drawn as a faint ghost that casts no shadow, as Hay
 *  Day's and Townscaper's placements preview a building: what a site
 *  becomes once built. Decoration: it hides nothing and blocks nothing. */
export function Ghost({ children, opacity = 0.28 }: GhostProps) {
    const groupRef = useRef<Group>(null);
    //  Each source material's faint copy, made once and disposed with it.
    const copies = useMemo(() => new Map<Material, Material>(), []);
    const made = useMemo(() => new Set<Material>(), []);
    useEffect(
        () => () => {
            for (const copy of made) copy.dispose();
            copies.clear();
            made.clear();
        },
        [copies, made],
    );
    useEffect(() => {
        for (const copy of made) copy.opacity = opacity;
    }, [made, opacity]);
    /** The faint copy of `source`, or `source` where it is one already. */
    const fade = (source: Material) => {
        if (made.has(source)) return source;
        let copy = copies.get(source);
        if (!copy) {
            copy = source.clone();
            copy.transparent = true;
            copy.opacity = opacity;
            copy.depthWrite = false;
            copies.set(source, copy);
            made.add(copy);
        }
        return copy;
    };
    //  A child's meshes arrive as its textures load, and a child may swap
    //  a mesh's material, so each frame turns any material not yet faint.
    // ponytail: a walk of the building's few dozen nodes a frame; a swap
    // on mount would need each child to say when it is whole.
    useFrame(() => {
        groupRef.current?.traverse((node) => {
            if (!(node instanceof Mesh)) return;
            const { material } = node;
            if (Array.isArray(material)) {
                if (material.every((part) => made.has(part))) return;
                node.material = material.map(fade);
            } else if (!made.has(material)) node.material = fade(material);
            node.castShadow = false;
            node.receiveShadow = false;
        });
    });
    //  A ghost casts nothing, so the cached shadow holds none of it.
    return (
        <KitStillContext value={false}>
            <group ref={groupRef}>{children}</group>
        </KitStillContext>
    );
}

/** What `FinishCard` takes. */
export interface FinishCardProps {
    /** What the player finished, in two or three words, such as
     *  "Village complete". */
    title: string;
    /** The name of what they finished, such as the village's. */
    name?: string;
    /** The pictures of what they built, in a row under the name. */
    pictures?: readonly { image: string; label: string }[];
    /** Classes on its plate, in place of its own. */
    className?: string;
}

//  Stardew Valley's finished Community Center and Animal Crossing's
//  three-star island each end on a card or a credits roll over the
//  world, and the game plays on after. The card names the long goal done
//  over the top of the screen while its game holds it, and holds no
//  tap, so the player keeps playing under it.
/** A card at the screen's top that names a long goal done, the
 *  places the player built drawn under it. Its game mounts it for the
 *  moment and takes it away after. */
export function FinishCard({
    title,
    name,
    pictures,
    className,
}: FinishCardProps) {
    return (
        <Hud>
            <Panel
                slot={Slot.Top}
                className={`pointer-events-none items-center gap-1 px-5 py-3 text-center ${className ?? plateClass}`}
            >
                <Text size="xl" className="font-bold text-inherit">
                    {title}
                </Text>
                {name && (
                    <Text size="lg" className="text-inherit opacity-80">
                        {name}
                    </Text>
                )}
                {pictures && pictures.length > 0 && (
                    <Row gap="sm" className="flex-wrap justify-center pt-1">
                        {pictures.map(({ image, label }) => (
                            <Image
                                key={label}
                                src={image}
                                label={label}
                                className={`size-8 ${pictureClass}`}
                            />
                        ))}
                    </Row>
                )}
            </Panel>
        </Hud>
    );
}
