import { useFrame } from "@react-three/fiber";
import {
    readTrait,
    TransformTrait,
    useCharacter,
    usePixelTexture,
    type Entity,
    type PixelTexture,
} from "@spawnite/engine";
import { useEffect, useRef } from "react";
import {
    DoubleSide,
    QuadraticBezierCurve3,
    Vector3,
    type Camera,
    type Mesh,
    type MeshLambertMaterial,
    type Vector3Tuple,
} from "three";
import { create } from "zustand";
import { useOneShots } from "./oneShots";

//  Stardew Valley's dropped crops hop, then fly to the farmer faster as
//  they near; Hay Day's harvest pops each item up before it streams to the
//  barn. A pickup here does both: it pops up and out of where it was
//  made, hangs a beat, then homes into the character's chest, speeding up,
//  with a sound as it lands. What it is worth lands with it, so a HUD that
//  counts what is held minus what is still in the air ticks up as each one
//  lands, as Hay Day's barn count does. The pickups of one look into one
//  character stream in one after another, a few in the air at once, as
//  Stardew Valley's crops pop singly.

/** What a pickup looks and sounds like, and the name a count of it goes
 *  by, such as `"coin"`. */
export interface PickupLook {
    name: string;
    texture: PixelTexture;
    /** Metres across the card. */
    size: number;
    /** Played where it pops up. */
    popSound: string;
    /** Played as it lands in the character. */
    landSound: string;
    /** The most of it in the air at once into one character, such as a
     *  dozen for a shower of coins.
     *  @defaultValue `defaultMostInAir` */
    mostInAir?: number;
}

/** The most pickups of one look in the air at once into one character,
 *  where its look names none. */
export const defaultMostInAir = 3;

/** One pickup in the air: what it is, where it pops from and where it
 *  lands, a character where `to` is null, the character it homes into,
 *  the page's own where `into` is null, the seconds it waits before it
 *  pops, the pickups' clock it may pop from, null while it waits for
 *  `releasePickup`, the clock its stream gives it to pop at, null until
 *  it is due, what it is worth, and a share from 0 to 1 that spreads its
 *  hop. */
interface PickupFlight {
    id: number;
    look: PickupLook;
    from: Vector3Tuple;
    to: Vector3Tuple | null;
    into: Entity | null;
    delaySeconds: number;
    readySeconds: number | null;
    popsAtSeconds: number | null;
    amount: number;
    spread: number;
}

/** A run of pickups of one name that land one after another: what they
 *  were worth together, and the page's seconds the last one landed. */
export interface PickupRun {
    name: string;
    landed: number;
    lastLandedAt: number;
}

interface PickupStore {
    flights: readonly PickupFlight[];
    /** The run landing now, or the last one, for a count over the
     *  character. */
    run: PickupRun | null;
    nextId: number;
}

export const usePickups = create<PickupStore>()(() => ({
    flights: [],
    run: null,
    nextId: 1,
}));

/** The pickups' clock in seconds, which `<Pickups>` runs on by each
 *  frame. */
let pickupSeconds = 0;

/** `flights` with each one now due given the clock it pops at, from now
 *  and no sooner than its stream allows: the share of a whole flight its
 *  look's most in the air gives after the last of its look into the same
 *  character, `own` where it names none. One into `own` waits while the
 *  page has none. `<Pickups>` runs it each frame, where the character is
 *  known, so a launch before it mounts streams too. */
function scheduleFlights(
    flights: readonly PickupFlight[],
    own: Entity | null,
): readonly PickupFlight[] {
    let scheduled: PickupFlight[] | null = null;
    for (const [index, flight] of flights.entries()) {
        const { look, readySeconds } = flight;
        if (
            flight.popsAtSeconds !== null ||
            readySeconds === null ||
            readySeconds > pickupSeconds ||
            (!flight.into && !flight.to && !own)
        )
            continue;
        const into = flight.into ?? own;
        const lastPopsAtSeconds = (scheduled ?? flights).reduce(
            (last, other) =>
                other.popsAtSeconds !== null &&
                other.look.name === look.name &&
                (other.into ?? own) === into
                    ? Math.max(last, other.popsAtSeconds)
                    : last,
            -Infinity,
        );
        scheduled ??= [...flights];
        scheduled[index] = {
            ...flight,
            popsAtSeconds: Math.max(
                pickupSeconds,
                lastPopsAtSeconds +
                    pickupFlightSeconds / (look.mostInAir ?? defaultMostInAir),
            ),
        };
    }
    return scheduled ?? flights;
}

/** What `launchPickup` takes. */
export interface LaunchPickupOptions {
    /** Where it pops up from, in world space. */
    from: Vector3Tuple;
    /** Where it lands, in world space, such as a building it is paid
     *  into: it leaves the character rather than reaching it.
     *  @defaultValue the page's own character */
    to?: Vector3Tuple;
    /** The character it homes into where `to` is left out, such as the
     *  one that pressed in a room. Only one into the page's own counts
     *  in its HUD. @defaultValue the page's own character */
    into?: Entity;
    /** @defaultValue `0` */
    delaySeconds?: number;
    /** Waits, counted as in the air, until `releasePickup` gives it the
     *  spot it pops from, such as an item held in a hand that walks on;
     *  its delay counts from the release.
     *  @defaultValue `false` */
    held?: boolean;
    /** What it is worth as it lands.
     *  @defaultValue `1` */
    amount?: number;
}

/** Launches one pickup that looks like `look` into the page's own
 *  character, or from it to `to`, and returns its flight's id, which
 *  `releasePickup` takes. */
export function launchPickup(
    look: PickupLook,
    {
        from,
        to,
        into,
        delaySeconds = 0,
        held = false,
        amount = 1,
    }: LaunchPickupOptions,
) {
    const id = usePickups.getState().nextId;
    usePickups.setState((state) => ({
        flights: [
            ...state.flights,
            {
                id: state.nextId,
                look,
                from,
                to: to ?? null,
                into: into ?? null,
                delaySeconds,
                readySeconds: held ? null : pickupSeconds + delaySeconds,
                popsAtSeconds: null,
                amount,
                spread: (state.nextId * 0.618) % 1,
            },
        ],
        nextId: state.nextId + 1,
    }));
    return id;
}

/** Lets the held flight `id` go from `from`, in world space, or from
 *  where it was launched: its delay starts now, so it never pops before
 *  its card has the new spot. */
export function releasePickup(id: number, from?: Vector3Tuple) {
    usePickups.setState((state) => ({
        flights: state.flights.map((flight) =>
            flight.id === id && flight.readySeconds === null
                ? {
                      ...flight,
                      from: from ?? flight.from,
                      readySeconds: pickupSeconds + flight.delaySeconds,
                  }
                : flight,
        ),
    }));
}

/** What `launchPickups` takes. */
export interface LaunchPickupsOptions extends Omit<
    LaunchPickupOptions,
    "amount" | "held"
> {
    /** What the pickups are worth together. */
    total: number;
    /** The most pickups it throws. */
    most: number;
    /** Seconds between two. */
    stepSeconds: number;
}

/** Launches up to `most` pickups that look like `look` and share `total`
 *  between them, three abreast from `from`, the first ones taking what
 *  does not divide, as a sale's coins or a batch's sacks fly. */
export function launchPickups(
    look: PickupLook,
    {
        total,
        most,
        from: [x, y, z],
        to,
        into,
        delaySeconds = 0,
        stepSeconds,
    }: LaunchPickupsOptions,
) {
    const thrown = Math.min(total, most);
    usePickups.setState((state) => {
        const flights = [...state.flights];
        for (let index = 0; index < thrown; index += 1) {
            const id = state.nextId + index;
            const waitSeconds = delaySeconds + index * stepSeconds;
            flights.push({
                id,
                look,
                from: [x + ((index % 3) - 1) * 0.3, y, z],
                to: to ?? null,
                into: into ?? null,
                delaySeconds: waitSeconds,
                readySeconds: pickupSeconds + waitSeconds,
                popsAtSeconds: null,
                amount:
                    Math.floor(total / thrown) +
                    (index < total % thrown ? 1 : 0),
                spread: (id * 0.618) % 1,
            });
        }
        return { flights, nextId: state.nextId + thrown };
    });
}

/** What `readFlyingAmount` takes. */
export interface ReadFlyingAmountOptions {
    /** The pickups' name, or a list of names. */
    name: string | readonly string[];
    /** The character they fly into or out of, the page's own. */
    character: ReturnType<typeof useCharacter>;
}

/** What the pickups of `name` in `state`'s air are worth to `character`
 *  together, those flying in less those flying out, as `useFlyingAmount`
 *  reads it, for a selector that reads several names apart. */
export const readFlyingAmount = (
    state: ReturnType<typeof usePickups.getState>,
    { name, character }: ReadFlyingAmountOptions,
) =>
    state.flights.reduce(
        (sum, flight) =>
            (typeof name === "string"
                ? flight.look.name !== name
                : !name.includes(flight.look.name)) ||
            (flight.into && flight.into !== character)
                ? sum
                : flight.to
                  ? sum - flight.amount
                  : sum + flight.amount,
        0,
    );

/** What the pickups named `name`, or any of a list of names, still in the
 *  air are worth to the character together, those flying in less those
 *  flying out: a HUD shows what is held minus this, so its count rises as
 *  each lands in the character and falls as each leaves it lands. */
export function useFlyingAmount(name: string | readonly string[]) {
    const character = useCharacter();
    return usePickups((state) => readFlyingAmount(state, { name, character }));
}

/** Seconds after a run's last landing that the next landing starts a
 *  new run. */
const runGapSeconds = 1;

/** Lands `flight`, counting it in the run where `isCounted`. */
function landPickup(flight: PickupFlight, isCounted: boolean) {
    const now = performance.now() / 1000;
    //  One leaving the character, or into another, counts in no run.
    if (!isCounted) {
        usePickups.setState((state) => ({
            flights: state.flights.filter(({ id }) => id !== flight.id),
        }));
        return;
    }
    usePickups.setState((state) => {
        const isSameRun =
            state.run?.name === flight.look.name &&
            now - state.run.lastLandedAt < runGapSeconds;
        return {
            flights: state.flights.filter(({ id }) => id !== flight.id),
            run: {
                name: flight.look.name,
                landed:
                    isSameRun && state.run
                        ? state.run.landed + flight.amount
                        : flight.amount,
                lastLandedAt: now,
            },
        };
    });
}

/** The hop's seconds and metres, the beat it hangs, the homing's seconds,
 *  the chest height it lands at over the character's feet, and its swell. */
const pickupFlight = {
    hopSeconds: 0.32,
    hopHeight: 1.2,
    hopReach: 0.45,
    hangSeconds: 0.12,
    homeSeconds: 0.38,
    chestHeight: 0.9,
    /** The share of its size a pickup swells by at the top of its hop. */
    popScale: 0.7,
    /** The share its hop's height and its size stray either way, the
     *  most it leans, and how fast it tumbles. */
    stray: 0.2,
    leanRadians: 0.45,
    tumbleRate: 1.2,
};

/** Seconds from a pickup's pop to its landing. */
export const pickupFlightSeconds =
    pickupFlight.hopSeconds +
    pickupFlight.hangSeconds +
    pickupFlight.homeSeconds;

//  Stardew Valley's crops pop one at a time, each landing askew; a run of
//  identical upright cards on one arc reads as a grid of icons. A second
//  hash of its id, beside its spread's, gives each its own hop, size, lean
//  and tumble.
/** A share from 0 to 1 of `id`'s, apart from its spread's. */
const readTwist = (id: number) => (id * 0.7548776662) % 1;

/** Places `out` over the middle of `element` on the page, as far from
 *  the camera as `depthOf` stands, so a card homing on it holds its size
 *  across the screen; false where the element is off the page. */
function placeOnElement(
    out: Vector3,
    { element, canvas, camera, depthOf }: PlaceOnElementOptions,
) {
    const box = element.getBoundingClientRect();
    if (box.width === 0) return false;
    const frame = canvas.getBoundingClientRect();
    const depth = out.set(...depthOf).project(camera).z;
    out.set(
        ((box.left + box.width / 2 - frame.left) / frame.width) * 2 - 1,
        1 - ((box.top + box.height / 2 - frame.top) / frame.height) * 2,
        depth,
    ).unproject(camera);
    return true;
}

/** What `placeOnElement` takes: the HUD element, the canvas the scene
 *  draws on, its camera, and the point whose depth the card keeps. */
interface PlaceOnElementOptions {
    element: Element;
    canvas: HTMLCanvasElement;
    camera: Camera;
    depthOf: Vector3Tuple;
}

//  Scratch, written in place each frame.
const target = new Vector3();
const top = new Vector3();
const control = new Vector3();
const arc = new QuadraticBezierCurve3(top, control, new Vector3());

/** Where a flight stands `seconds` after it popped, toward `goal`, and
 *  its scale; null once it has landed. */
function placePickup(
    flight: Pick<PickupFlight, "id" | "from" | "spread">,
    seconds: number,
    goal: Vector3,
    out: Vector3,
): number | null {
    const { hopSeconds, hopHeight, hopReach, hangSeconds, homeSeconds, stray } =
        pickupFlight;
    const [x, y, z] = flight.from;
    const angle = flight.spread * Math.PI * 2;
    top.set(
        x + Math.cos(angle) * hopReach,
        y + hopHeight * (1 + (readTwist(flight.id) * 2 - 1) * stray),
        z + Math.sin(angle) * hopReach,
    );
    if (seconds < hopSeconds) {
        const share = seconds / hopSeconds;
        const rise = 1 - (1 - share) * (1 - share);
        out.set(
            x + (top.x - x) * share,
            y + (top.y - y) * rise,
            z + (top.z - z) * share,
        );
        //  A squash on the way up, swelling past its size by the top, so
        //  the pop reads from the default zoom.
        return 0.6 + pickupFlight.popScale * rise;
    }
    if (seconds < hopSeconds + hangSeconds) {
        out.copy(top);
        out.y +=
            Math.sin(((seconds - hopSeconds) / hangSeconds) * Math.PI) * 0.05;
        return 0.6 + pickupFlight.popScale;
    }
    const share = (seconds - hopSeconds - hangSeconds) / homeSeconds;
    if (share >= 1) return null;
    //  Eased in, so it speeds up into the character, over an arc that
    //  rises half a metre above the straight line.
    const eased = share * share;
    control.lerpVectors(top, goal, 0.5);
    control.y += 0.5;
    arc.v2.copy(goal);
    arc.getPoint(eased, out);
    return 0.6 + pickupFlight.popScale - 0.75 * eased;
}

interface PickupCardProps extends Pick<PickupsProps, "landsOn"> {
    flight: PickupFlight;
    onPop: () => void;
    /** Whether it landed in the page's own character. */
    onLand: (isOwn: boolean) => void;
}

/** One pickup's card, turned to the camera, along its flight. */
function PickupCard({ flight, onPop, onLand, landsOn }: PickupCardProps) {
    const meshRef = useRef<Mesh>(null);
    const materialRef = useRef<MeshLambertMaterial>(null);
    const isPoppedRef = useRef(false);
    const own = useCharacter();
    const character = flight.into ?? own;
    const { look } = flight;
    const { map } = usePixelTexture(look.texture);
    useFrame(({ camera, gl }) => {
        const card = meshRef.current;
        if (!card || flight.popsAtSeconds === null) return;
        const seconds = pickupSeconds - flight.popsAtSeconds;
        if (seconds < 0) {
            card.visible = false;
            return;
        }
        if (!isPoppedRef.current) {
            isPoppedRef.current = true;
            onPop();
        }
        const element =
            !flight.to && character === own ? landsOn?.(look.name) : null;
        const isOnHud =
            !!element &&
            placeOnElement(target, {
                element,
                canvas: gl.domElement,
                camera,
                depthOf: flight.from,
            });
        //  Over the scene on its way to the HUD, since the point it homes
        //  on stands in the scene's depth, often under the ground.
        if (materialRef.current) materialRef.current.depthTest = !isOnHud;
        if (flight.to) target.set(...flight.to);
        else if (!isOnHud) {
            const feet =
                character && readTrait(character, TransformTrait)?.position;
            if (feet) target.copy(feet);
            else target.set(...flight.from);
            target.y += pickupFlight.chestHeight;
        }
        const scale = placePickup(flight, seconds, target, card.position);
        if (scale === null) {
            card.visible = false;
            onLand(!flight.to && character === own);
            return;
        }
        card.visible = true;
        const twist = readTwist(flight.id);
        const { stray, leanRadians, tumbleRate } = pickupFlight;
        card.scale.setScalar(scale * look.size * (1 + (1 - twist * 2) * stray));
        card.quaternion.copy(camera.quaternion);
        //  Leans by its twist, and tumbles one way or the other by the
        //  half its twist lies in.
        card.rotateZ(
            leanRadians * (twist * 2 - 1) +
                (twist < 0.5 ? tumbleRate : -tumbleRate) * seconds,
        );
    });
    return (
        <mesh ref={meshRef} visible={false}>
            <planeGeometry />
            {/*  Drawn as an effect, writing no depth: the diorama look
                 shows its character pale through what hides it, and a
                 card flying past is no cover. */}
            <meshLambertMaterial
                ref={materialRef}
                map={map}
                alphaTest={0.5}
                transparent
                depthWrite={false}
                side={DoubleSide}
                emissive="#ffe7a0"
                emissiveIntensity={0.25}
                emissiveMap={map}
            />
        </mesh>
    );
}

//  Hay Day's crops fly from the field into the barn's button at the
//  screen's corner, so the eye follows a good to where it is kept.
/** What `<Pickups>` takes. */
export interface PickupsProps {
    /** The HUD element a pickup named `name` flying into the page's own
     *  character lands on in place of the character's chest, such as the
     *  bag's button for a good and the coins' count for a coin, or null
     *  for the chest. Read each frame, so a card follows the element as
     *  it moves, and lands at the chest while it is off the page. Defined
     *  once at module scope.
     *  @defaultValue every pickup lands at the chest */
    landsOn?: (name: string) => Element | null;
}

/** Every pickup in the air, in world space, and the sounds they make:
 *  mounted once, inside the scene's Landscape, in its `<Views>`. */
export function Pickups({ landsOn }: PickupsProps = {}) {
    const flights = usePickups((state) => state.flights);
    const [play, sounds] = useOneShots();
    const own = useCharacter();
    const ownRef = useRef(own);
    //  Before the cards' frames, so each reads this frame's clock.
    useFrame((_, deltaSeconds) => {
        pickupSeconds += deltaSeconds;
        const stored = usePickups.getState().flights;
        let flights = stored;
        //  ponytail: a card already in the air keeps its time, so a change
        //  of the page's character can put one flight's length of two
        //  streams into the new one; fixing each card's character at its
        //  pop closes it, once a respawn keeps a player's count.
        if (ownRef.current !== own) {
            ownRef.current = own;
            //  A time not popped yet was given against the one before.
            flights = flights.map((flight) =>
                flight.popsAtSeconds !== null &&
                flight.popsAtSeconds > pickupSeconds
                    ? { ...flight, popsAtSeconds: null }
                    : flight,
            );
        }
        const scheduled = scheduleFlights(flights, own ?? null);
        if (scheduled !== stored) usePickups.setState({ flights: scheduled });
    }, -1);
    //  A scene that unmounts drops what was still in the air.
    useEffect(
        () => () =>
            usePickups.setState({
                flights: [],
                run: null,
            }),
        [],
    );
    return (
        <>
            {flights.map((flight) => (
                <PickupCard
                    key={flight.id}
                    flight={flight}
                    landsOn={landsOn}
                    onPop={() => play(flight.look.popSound, flight.from)}
                    onLand={(isOwn) => {
                        play(flight.look.landSound);
                        landPickup(flight, isOwn);
                    }}
                />
            ))}
            {sounds}
        </>
    );
}
