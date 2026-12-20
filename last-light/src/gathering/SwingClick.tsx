import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useRef } from "react";
import { Raycaster, Vector2, type Camera, type Ray } from "three";
import {
    castRay,
    CommandStatus,
    findEntityWorld,
    InteractChoiceTrait,
    isCursorCaptured,
    readHitSurface,
    readCommandResults,
    readLocalPlayer,
    sendCommand,
    SurfaceType,
    TransformTrait,
    useAction,
    useCharacter,
    useWorld,
    type Entity,
    type World,
} from "@spawnite/engine";
import { useHammer } from "../home/toolStore";
import { usePlantTool } from "../lantern/toolStore";
import { arms } from "../weapons/arms.plugin";
import { isToolCarried, readWantedTool } from "../woodsman/toolCarry";
import { gathering } from "./gathering.plugin";
import {
    canSendSwingClick,
    noteOwnRefusal,
    type GatherRefusal,
} from "./gather";
import { isStruckStone, pickReachPastFace } from "./bite";
import { Tool } from "./resources";
import { GatherNodeTrait, readSiteHealth } from "./nodes";
import type { PlacedSite } from "./forestSites";
import { isStrikeInReach } from "./strike";
import {
    forgetPressedGrowth,
    notePressedGrowth,
    type SmallGrowthSpot,
} from "./smallGrowth";
import { noteClickTaken } from "../weapons/triggerHold";
import { readQuickItemInHand } from "../quickUse/quickHand";

//  The click a swing, as Rust's: with a tool carried and the view locked
//  to the mouse, the left button swings it once, at the node the
//  crosshair aims at, or the node the interaction chose where it aims at
//  none, and at nothing where no node is in reach. The fire action does the same for a touch screen's Fire button. The
//  interact key and a tap on a swing node's prompt swing nothing: the
//  prompt names the tool to take. Each sends the predicted swing command,
//  so the player's page plays the stroke on the press, and the room
//  judges the reach and the tool. Nothing swings while the hammer or the
//  lantern's planting takes the button.

const raycaster = new Raycaster();
const middle = new Vector2(0, 0);

/** Whether something else takes the left button: the hammer or the
 *  lantern's planting. */
function isButtonTaken() {
    return useHammer.getState().isHolding || usePlantTool.getState().isHolding;
}

/** The tool this page can swing on a click, or null while the hand or
 *  button is busy. */
export function readReadySwingTool(own: Entity): Tool | null {
    if (isButtonTaken() || readQuickItemInHand(own)) return null;
    const tool = readWantedTool(own);
    if (tool === null || !isToolCarried(own, tool)) return null;
    return tool;
}

/** What a click sends for `own` at `site`, the node aimed at or
 *  the one the interaction chose, or none: nothing with a quick item in hand, `swing` at a
 *  node with a tool carried; `swingFree` with a tool carried and no node,
 *  or a stone past the pick's point along the
 *  bearing struck, as the room's reach judges it; null for nothing. */
export function readClickCommand(
    own: Entity,
    site: PlacedSite | null,
): "swing" | "swingFree" | null {
    if (readReadySwingTool(own) === null) return null;
    const world = findEntityWorld(own);
    if (!world || !canSendSwingClick(world, own)) return null;
    if (!site) return "swingFree";
    const feet = own.get(TransformTrait)?.position;
    return isStruckStone(site.kind) &&
        feet &&
        !isStrikeInReach(site, readSiteHealth(world, site.id), feet)
        ? "swingFree"
        : "swing";
}

/** Metres from the character's feet, across the ground, within which a
 *  free pick swing's point meets what the crosshair aims at: the pick's
 *  own reach past a stone's face, so a whole outcrop stood too far to
 *  mine is too far to knock on. */
const dryReachMetres = pickReachPastFace;
/** Metres over the feet the aimed point stands at least, so the ground
 *  under the stroke is no strike. */
const dryLeastHeight = 0.25;
/** Metres the crosshair's ray reaches from the camera behind the
 *  character. */
const dryRayMetres = 12;

/** The point a free swing of the pick in `own`'s hand strikes, where the
 *  crosshair of `camera` aims at rock within its reach that is no node,
 *  such as a scenery boulder: null at a trunk, a piece, a character, a
 *  stone node's boulder or the air. */
export function readDryPoint(
    world: World,
    own: Entity,
    camera: Camera,
): [number, number, number] | null {
    if (readWantedTool(own) !== Tool.Pick) return null;
    const feet = own.get(TransformTrait)?.position;
    if (!feet) return null;
    raycaster.setFromCamera(middle, camera);
    const hit = castRay(world, {
        from: raycaster.ray.origin,
        direction: raycaster.ray.direction,
        maxDistance: dryRayMetres,
        ignore: [own],
    });
    if (
        !hit ||
        hit.entity?.has(GatherNodeTrait) ||
        readHitSurface(world, hit) !== SurfaceType.Rock
    )
        return null;
    const { x, y, z } = hit.point;
    if (
        Math.hypot(x - feet.x, z - feet.z) > dryReachMetres ||
        y < feet.y + dryLeastHeight
    )
        return null;
    return [x, y, z];
}

/** What the crosshair aims a swing at: a node's site, small growth, which
 *  takes the swing as the air does, or nothing. */
export type AimedSwing = PlacedSite | { growth: SmallGrowthSpot } | null;

/** The command `own`'s press sends, the site it names and the small growth
 *  it aimed at, from what the crosshair aims at, `aimed`, and the node the
 *  interaction chose, `chosen`. */
export function readPressedSwing(
    own: Entity,
    aimed: AimedSwing,
    chosen: PlacedSite | null,
) {
    const growth = aimed && "growth" in aimed ? aimed.growth : null;
    const site = growth ? null : ((aimed as PlacedSite | null) ?? chosen);
    return { command: readClickCommand(own, site), site, growth };
}

/** What `own`'s press does, as `readPressedSwing` reads it, and the
 *  refusal the page shows at once: for a swing at the air that aimed at
 *  no small growth, what `readPastReach` says of a stone the crosshair
 *  meets past the reach. A node the press swings at, aimed or chosen,
 *  takes it before any stone past the reach. */
export function readPressedClick(
    own: Entity,
    aimed: AimedSwing,
    chosen: PlacedSite | null,
    readPastReach: () => GatherRefusal | null,
) {
    const pressed = readPressedSwing(own, aimed, chosen);
    const note =
        pressed.command === "swingFree" && !pressed.growth
            ? readPastReach()
            : null;
    return { ...pressed, note };
}

/** Sends a free swing through `own`, and notes `growth`, the small growth
 *  its press aimed at, by the send's request id, which the room stamps on
 *  the stroke it starts: that stroke's strike says the growth is too small
 *  to fell, and no other stroke's. A send the room refuses drops its note. */
export function sendFreeSwing(
    world: World,
    own: Entity,
    growth: SmallGrowthSpot | null,
) {
    const results = () =>
        readCommandResults(world, gathering.commands.swingFree).at(-1);
    const before = results();
    const settled = sendCommand(
        world,
        gathering.commands.swingFree,
        {},
        { entity: own },
    );
    //  The send's own result, pending until a step runs it. A send refused
    //  at once writes a refusal or, in a playback, nothing at all.
    const sent = results();
    if (!growth || sent === before || sent?.status !== CommandStatus.Pending)
        return settled;
    const { requestId } = sent;
    notePressedGrowth(world, own, requestId, growth);
    return settled.then((result) => {
        if (result.status !== CommandStatus.Accepted)
            forgetPressedGrowth(world, own, requestId);
        return result;
    });
}

/** Sends the swing at `site` through `presser`. */
function sendSwing(
    world: World,
    presser: Entity,
    site: Pick<PlacedSite, "kind" | "x" | "z">,
) {
    void sendCommand(
        world,
        gathering.commands.swing,
        {
            kind: site.kind,
            x: Math.round(site.x * 10),
            z: Math.round(site.z * 10),
        },
        { entity: presser },
    );
}

/** Swings at the aimed node on each left click. `findAimed` names the
 *  site of the node within the character's reach that a ray from the
 *  camera through the crosshair meets first, and `findChosenSite` the site
 *  of the node the player's interaction chose, where it still takes a
 *  swing. `readPastReachNote` what a swing at the air tells the player of
 *  a stone the crosshair meets past the pick's reach. */
export function SwingClick({
    findAimed,
    findChosenSite,
    readPastReachNote,
}: {
    findAimed: (ray: Ray, from: Entity) => AimedSwing;
    findChosenSite: (node: Entity, from: Entity) => PlacedSite | null;
    readPastReachNote?: (ray: Ray, from: Entity) => GatherRefusal | null;
}) {
    const world = useWorld();
    const character = useCharacter();
    const canvas = useThree((state) => state.gl.domElement);
    const camera = useThree((state) => state.camera);
    const latestRef = useRef({
        findAimed,
        findChosenSite,
        readPastReachNote,
        character,
        camera,
    });
    latestRef.current = {
        findAimed,
        findChosenSite,
        readPastReachNote,
        character,
        camera,
    };
    /** Swings the tool carried, at the aimed node in reach or at nothing,
     *  and notes `click`, the mouse's press, as taken. */
    const swing = useCallback(
        (click?: Event) => {
            const { character: own, camera: view } = latestRef.current;
            if (!own || isButtonTaken()) return;
            raycaster.setFromCamera(middle, view);
            const choice = readLocalPlayer(world)?.get(InteractChoiceTrait);
            const chosen = choice?.interactable?.has(GatherNodeTrait)
                ? latestRef.current.findChosenSite(choice.interactable, own)
                : null;
            const { command, site, growth, note } = readPressedClick(
                own,
                latestRef.current.findAimed(raycaster.ray, own),
                chosen,
                () =>
                    latestRef.current.readPastReachNote?.(raycaster.ray, own) ??
                    null,
            );
            if (command !== null && click) noteClickTaken(click);
            if (command === "swing" && site) sendSwing(world, own, site);
            else if (command === "swingFree") {
                if (note) noteOwnRefusal(world, own, note);
                void sendFreeSwing(world, own, growth);
            }
        },
        [world],
    );
    useEffect(() => {
        //  The event names the button that changed, `button`, 0 for the
        //  left, and what is held after it, `buttons`: a left press is the
        //  left changing to down. Alone it arrives as a pointerdown, and
        //  with another button held as a move, whose plain motion names no
        //  button (-1), so a button held through a capture presses nothing.
        const read = (event: PointerEvent) => {
            if (event.pointerType === "touch") return;
            if (event.button === 0 && (event.buttons & 1) !== 0) press(event);
        };
        const press = (click: Event) => {
            //  The click that locks the view swings at nothing.
            if (isCursorCaptured(canvas)) swing(click);
        };
        //  Wherever the pointer is: a press swings only while the canvas
        //  holds the cursor.
        window.addEventListener("pointerdown", read);
        window.addEventListener("pointermove", read);
        return () => {
            window.removeEventListener("pointerdown", read);
            window.removeEventListener("pointermove", read);
        };
    }, [canvas, swing]);
    //  A touch screen's Fire button.
    useAction(arms.actions.fire, { onPress: () => swing() });
    return null;
}
