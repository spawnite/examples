import { useFrame, useThree } from "@react-three/fiber";
import {
    Align,
    CommandStatus,
    CoreLayers,
    formatHudLength,
    Gap,
    GroundTrait,
    Hud,
    InCanvas,
    isCursorCaptured,
    Panel,
    Row,
    sendCommand,
    Slot,
    Stack,
    Text,
    useAction,
    useCharacter,
    useCoarsePointer,
    useQueryFirst,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { hudType } from "../hud/type";
import { ActionHints } from "../hud/ActionHints";
import {
    castRay,
    commandRefusalLines,
    readLocalPlayer,
    readPlayerId,
    registerClickClaim,
    type Entity,
} from "@spawnite/engine/core";
import { useEffect, useMemo, useRef, useState } from "react";
import {
    BoxGeometry,
    CylinderGeometry,
    Float32BufferAttribute,
    Raycaster,
    Vector2,
    Vector3,
    type Group,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { judgePlanting, listCrowdedLanterns } from "./claims";
import { GroundRing } from "./GroundRing";
import {
    readBlockerBoundary,
    readRefusalLine,
    readSignBlocker,
} from "./plantSign";
import { plantRefusalLines } from "./lines";
import { readHealInUse, usingLine, HealRefusal } from "../deep/heals";
import { readQuickItemInHand } from "../quickUse/quickHand";
import {
    firstLightRadius,
    isLanternUser,
    LanternTrait,
    readLanternLights,
    reservationRadius,
    type LanternLight,
} from "./lantern";
import { findPlayerGroup } from "../group/group";
import { readLocalGroupView } from "../group/view";
import { lanterns } from "./lanterns.plugin";
import { usePlantTool, type PlantToolRefusal } from "./toolStore";

/** A line for every refusal the plant command may get, the engine's own,
 *  such as too-fast, among them. */
const refusalLines: Readonly<Record<PlantToolRefusal, string>> = {
    ...commandRefusalLines,
    ...plantRefusalLines,
    [HealRefusal.Using]: usingLine,
};

//  The plant tool, like Rust's: L takes the lantern out, and a ghost
//  stands where the player aims, its light as it would burn now and the
//  land it would hold. Green marks ground that takes it. On refused
//  ground, both rings turn red and dashed. A nearby land it would crowd
//  uses the same marks, including the line the ghost must stay outside.
//  The sign under the crosshair says why. A still click
//  or the Place button plants it; a right click, X or L again puts it
//  away. Every land nearby shows while the lantern is out, so a player
//  sees where the woods are free.

/** Metres the aim reaches from the camera. */
const aimDistance = 60;
/** How far a press may move and still read as a click, in pixels. */
const clickPixels = 6;
/** Metres round the ghost within which other lands are drawn. */
const showLandsWithin = 120;

const colors = {
    valid: "#78df8a",
    refused: "#ff5a4a",
    friend: "#7fd17f",
    stranger: "#9aa3ad",
} as const;

/** The ray mask while the scene's terrain sampler is unavailable. */
const groundOnly = [CoreLayers.ground];

const raycaster = new Raycaster();
const ndc = new Vector2();
const from = new Vector3();
const direction = new Vector3();

/** The planted post's silhouette in one draw. The dimensions follow
 *  models/lantern_kit.py, with the arm facing -x as the model stands in
 *  play. Dark iron frames the brighter pane even in the refusal tint. */
function buildPlantPreview() {
    const panes = new BoxGeometry(0.19, 0.29, 0.19).translate(-0.5, 1.7, 0);
    const roof = new CylinderGeometry(0.04, 0.17, 0.1, 4)
        .rotateY(Math.PI / 4)
        .translate(-0.5, 1.895, 0);
    const base = new BoxGeometry(0.24, 0.05, 0.24).translate(-0.5, 1.53, 0);
    const pieces = [
        new BoxGeometry(0.18, 2.35, 0.18).translate(0, 1.175, 0),
        new BoxGeometry(0.22, 0.04, 0.22).translate(0, 2.37, 0),
        new BoxGeometry(0.74, 0.11, 0.1).translate(-0.25, 2.12, 0),
        new BoxGeometry(0.42, 0.075, 0.075)
            .rotateZ(-Math.PI / 4)
            .translate(-0.227, 1.92, 0),
        new BoxGeometry(0.036, 0.12, 0.036).translate(-0.5, 2.005, 0),
        base,
        roof,
        panes,
    ];
    for (const piece of pieces) {
        const shade =
            piece === panes ? 2 : piece === roof || piece === base ? 0.35 : 1;
        const colors = new Float32Array(
            piece.getAttribute("position").count * 3,
        );
        piece.setAttribute(
            "color",
            new Float32BufferAttribute(colors.fill(shade), 3),
        );
    }
    const preview = mergeGeometries(pieces);
    for (const piece of pieces) piece.dispose();
    if (!preview)
        throw new Error("The lantern preview needs matching attributes.");
    return preview;
}

/** The ghost and its aim, mounted while the lantern is out. */
function Ghost() {
    const world = useWorld();
    const character = useCharacter();
    const terrain = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const readHeightAt = terrain?.readHeightAt;
    const camera = useThree((state) => state.camera);
    const canvas = useThree((state) => state.gl.domElement);
    const groupRef = useRef<Group>(null);
    const preview = useMemo(() => buildPlantPreview(), []);
    useEffect(() => () => preview.dispose(), [preview]);
    const center = useMemo(() => ({ x: 0, y: 0, z: 0 }), []);
    const aimedRef = useRef<{ x: number; z: number } | null>(null);
    const pointerRef = useRef({ x: 0, y: 0, isSet: false });
    const roomRefusalRef = useRef<{
        x: number;
        z: number;
        refusal: PlantToolRefusal;
    } | null>(null);
    const refusal = usePlantTool((state) => state.refusal);
    const isAimed = usePlantTool((state) => state.isAimed);
    const [lands, setLands] = useState<LanternLight[]>([]);
    const [crowded, setCrowded] = useState<readonly LanternLight[]>([]);
    //  Every land that has blocked the aim since the lantern came out,
    //  whose woods line stays mounted and laid, shown while it blocks.
    const [blocked, setBlocked] = useState<ReadonlySet<Entity>>(new Set());

    useEffect(() => registerClickClaim(world, () => true), [world]);

    const put = () => usePlantTool.setState({ isHolding: false });
    const plant = () => {
        const at = aimedRef.current;
        if (!at || usePlantTool.getState().refusal) return;
        usePlantTool.setState({ isPending: true });
        void sendCommand(world, lanterns.commands.plant, at).then((result) => {
            usePlantTool.setState({ isPending: false });
            if (result.status === CommandStatus.Accepted) put();
            else if (result.status === CommandStatus.Refused)
                roomRefusalRef.current = {
                    ...at,
                    refusal: result.reason,
                };
        });
    };
    const latestRef = useRef({ plant, put });
    latestRef.current = { plant, put };
    useAction(lanterns.actions.place, {
        onPress: () => latestRef.current.plant(),
    });
    useAction(lanterns.actions.cancel, {
        onPress: () => latestRef.current.put(),
    });

    //  The aim: the pointer's place, or the screen's middle while the
    //  camera holds the cursor; a still click plants, a right click puts
    //  the lantern away.
    useEffect(() => {
        let down: { x: number; y: number; button: number } | null = null;
        const toLocal = (event: PointerEvent) => {
            const rect = canvas.getBoundingClientRect();
            pointerRef.current = {
                x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
                y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
                isSet: true,
            };
        };
        const move = (event: PointerEvent) => {
            if (event.pointerType !== "touch") toLocal(event);
        };
        const press = (event: PointerEvent) => {
            down = { x: event.clientX, y: event.clientY, button: event.button };
        };
        const release = (event: PointerEvent) => {
            const start = down;
            down = null;
            if (!start) return;
            if (
                Math.hypot(event.clientX - start.x, event.clientY - start.y) >
                clickPixels
            )
                return;
            if (event.pointerType === "touch") {
                toLocal(event);
                return;
            }
            if (start.button === 2) latestRef.current.put();
            else if (start.button === 0) latestRef.current.plant();
        };
        canvas.addEventListener("pointermove", move);
        canvas.addEventListener("pointerdown", press);
        canvas.addEventListener("pointerup", release);
        return () => {
            canvas.removeEventListener("pointermove", move);
            canvas.removeEventListener("pointerdown", press);
            canvas.removeEventListener("pointerup", release);
        };
    }, [canvas]);

    useFrame(() => {
        const player = readLocalPlayer(world);
        if (isCursorCaptured(canvas)) ndc.set(0, 0);
        else if (pointerRef.current.isSet)
            ndc.set(pointerRef.current.x, pointerRef.current.y);
        else ndc.set(0, 0);
        raycaster.setFromCamera(ndc, camera);
        from.copy(raycaster.ray.origin);
        direction.copy(raycaster.ray.direction);
        const hit = castRay(world, {
            from,
            direction,
            maxDistance: aimDistance,
            ...(character && { ignore: [character] }),
        });
        if (!hit || !player) {
            aimedRef.current = null;
            if (usePlantTool.getState().isAimed)
                usePlantTool.setState({
                    isAimed: false,
                    refusal: null,
                    blocker: null,
                });
            if (crowded.length > 0) setCrowded([]);
            return;
        }
        const { x, z } = hit.point;
        aimedRef.current = { x, z };
        center.x = x;
        center.y = hit.point.y;
        center.z = z;
        groupRef.current?.position.set(x, hit.point.y, z);
        //  The room's read of who plants a packed lantern, since the
        //  leader's input stamp stays on the room.
        const packed = readLocalGroupView(world)?.packed;
        const judged = judgePlanting(world, {
            player,
            x,
            z,
            ...(packed && { homePlanter: packed.planter || null }),
        });
        let shown: PlantToolRefusal | null = judged.refusal;
        const kept = roomRefusalRef.current;
        //  The room's refusal holds until the aim moves, or until the page
        //  reads it too, after which the page's own verdict leads, so a
        //  land that goes under a still aim frees it.
        if (
            kept &&
            (Math.hypot(kept.x - x, kept.z - z) > 0.5 ||
                kept.refusal === judged.refusal)
        )
            roomRefusalRef.current = null;
        if (!shown && roomRefusalRef.current)
            shown = roomRefusalRef.current.refusal;
        const state = usePlantTool.getState();
        if (state.refusal !== shown || !state.isAimed)
            usePlantTool.setState({ refusal: shown, isAimed: true });
        //  The lands round the ghost, and the ones it would crowd.
        const lights = readLanternLights(world).filter(
            (light) =>
                Math.hypot(light.position.x - x, light.position.z - z) <
                showLandsWithin,
        );
        const crowding = listCrowdedLanterns(
            lights,
            readPlayerId(player),
            x,
            z,
        );
        if (!sameEntities(lights, lands)) setLands(lights);
        if (!sameEntities(crowding, crowded)) setCrowded(crowding);
        if (crowding.some((light) => !blocked.has(light.entity)))
            setBlocked(
                new Set([...blocked, ...crowding.map((light) => light.entity)]),
            );
        //  The sign names the nearest, read each frame a land blocks, so a
        //  leader who leaves renames it at once.
        const blocker =
            crowding.length > 0
                ? readSignBlocker(
                      world,
                      crowding,
                      x,
                      z,
                      findPlayerGroup(world, readPlayerId(player)),
                  )
                : null;
        if (usePlantTool.getState().blocker !== blocker)
            usePlantTool.setState({ blocker });
    });

    const player = readLocalPlayer(world);
    const playerId = player ? readPlayerId(player) : "";
    const isRefused = !!refusal;
    const tint = isRefused ? colors.refused : colors.valid;
    return (
        <>
            <group ref={groupRef} visible={isAimed}>
                <mesh geometry={preview}>
                    <meshBasicMaterial
                        vertexColors
                        color={tint}
                        transparent
                        opacity={0.6}
                        toneMapped={false}
                    />
                </mesh>
                <GroundRing
                    center={center}
                    radius={firstLightRadius}
                    width={0.35}
                    color={tint}
                    isMoving
                    isDashed={isRefused}
                    readHeightAt={readHeightAt}
                    collisionMask={groundOnly}
                    {...(character && { ignore: [character] })}
                />
                <GroundRing
                    center={center}
                    radius={reservationRadius}
                    width={0.2}
                    color={tint}
                    opacity={0.6}
                    isMoving
                    isDashed={isRefused}
                    readHeightAt={readHeightAt}
                    collisionMask={groundOnly}
                    {...(character && { ignore: [character] })}
                />
            </group>
            {lands.map((light) => {
                const record = light.entity.get(LanternTrait);
                const isFriend = record
                    ? isLanternUser(record, playerId)
                    : false;
                const isCrowded = crowded.some(
                    (each) => each.entity === light.entity,
                );
                const boundary = blocked.has(light.entity)
                    ? readBlockerBoundary(light, playerId)
                    : 0;
                const color = isCrowded
                    ? colors.refused
                    : isFriend
                      ? colors.friend
                      : colors.stranger;
                return (
                    <group
                        key={light.entity}
                        position={[
                            light.position.x,
                            light.position.y,
                            light.position.z,
                        ]}
                    >
                        <GroundRing
                            center={light.position}
                            radius={light.landRadius}
                            width={0.2}
                            color={color}
                            opacity={isCrowded ? 0.95 : 0.6}
                            isDashed={isCrowded}
                            readHeightAt={readHeightAt}
                            collisionMask={groundOnly}
                        />
                        {/*  The line the ghost's land must stay outside:
                             a stranger's land and the woods kept past it.
                             Mounted and laid the first time it blocks,
                             and drawn only while it does. */}
                        {boundary > light.landRadius && (
                            <GroundRing
                                center={light.position}
                                radius={boundary}
                                width={0.3}
                                color={colors.refused}
                                opacity={0.95}
                                isDashed
                                isVisible={isCrowded}
                                readHeightAt={readHeightAt}
                                collisionMask={groundOnly}
                            />
                        )}
                    </group>
                );
            })}
        </>
    );
}

function sameEntities(a: readonly LanternLight[], b: readonly LanternLight[]) {
    return (
        a.length === b.length &&
        a.every((light, index) => light.entity === b[index]?.entity)
    );
}

/** HUD units from the crosshair to the plate's middle, the quick item's
 *  plate's place. */
const plateDrop = 132;

/** The ring the plate leads with, drawn as the ghost's land is: solid
 *  green where the lantern may stand, dashed red where it may not, so the
 *  state reads without its colour. */
function SignRing({ isRefused }: { isRefused: boolean }) {
    const size = formatHudLength(18);
    return (
        <svg
            viewBox="0 0 20 20"
            width={size}
            height={size}
            aria-hidden
            style={{ flex: "none" }}
        >
            <circle
                cx={10}
                cy={10}
                r={7.5}
                fill="none"
                stroke={isRefused ? "var(--hud-harm-ink)" : colors.valid}
                strokeWidth={2.5}
                {...(isRefused && { strokeDasharray: "4.7 3.15" })}
            />
        </svg>
    );
}

/** The sign under the crosshair: whether this ground takes the lantern,
 *  and where it does not, why, naming the home it would crowd. Its words
 *  and marks are provisional. */
function PlantSign() {
    const refusal = usePlantTool((state) => state.refusal);
    const isAimed = usePlantTool((state) => state.isAimed);
    const isPending = usePlantTool((state) => state.isPending);
    const blocker = usePlantTool((state) => state.blocker);
    const isCoarse = useCoarsePointer();
    const character = useCharacter();
    //  The quick item's plate stands in the same place, so the sign waits
    //  for the room to take the item out of the hand.
    const isQuickInHand = useWorldRead(
        () => !!character && !!readQuickItemInHand(character),
    );
    const isRefused = isAimed && !isPending && !!refusal;
    const canPlant = isAimed && !isPending && !refusal;
    const line = isPending
        ? "Planting..."
        : !isAimed
          ? "Aim at the ground"
          : refusal
            ? readRefusalLine(refusal, blocker, refusalLines)
            : "Plant your lantern here";
    if (isQuickInHand) return null;
    return (
        <Panel
            slot={Slot.Center}
            className="ll-competes"
            style={{ transform: `translateY(${formatHudLength(plateDrop)})` }}
        >
            <Stack
                role="status"
                data-plant-sign={
                    isRefused ? "refused" : canPlant ? "plant" : "aim"
                }
                gap={Gap.None}
                align={Align.Center}
                className="hud-plate text-(--hud-ink)"
                style={{
                    padding: `${formatHudLength(10)} ${formatHudLength(16)}`,
                    gap: formatHudLength(6),
                }}
            >
                <Row
                    gap={Gap.None}
                    align={Align.Center}
                    style={{ gap: formatHudLength(10) }}
                >
                    {isAimed && !isPending && (
                        <SignRing isRefused={isRefused} />
                    )}
                    {canPlant && !isCoarse && (
                        <Text as="kbd" className="ll-key">
                            Left mouse
                        </Text>
                    )}
                    <Text
                        className="font-(family-name:--hud-font)"
                        style={{
                            ...hudType(15),
                            ...(isRefused && { color: "var(--hud-harm-ink)" }),
                            ...(!isAimed && { color: "var(--hud-ink-faint)" }),
                        }}
                    >
                        {line}
                    </Text>
                </Row>
            </Stack>
        </Panel>
    );
}

/** The plant tool's HUD: the sign under the crosshair, and the key that
 *  puts the lantern away. */
function PlantHud() {
    return (
        <Hud>
            <PlantSign />
            <ActionHints
                hints={[
                    { label: "Put it away", input: lanterns.actions.plant },
                ]}
            />
        </Hud>
    );
}

/** Takes the lantern out, or puts it away, and says whether it did. A
 *  heal's use keeps the hands, so neither while one runs. */
export function setLanternOut(
    character: Entity | null | undefined,
    isHolding: boolean,
) {
    if (character && readHealInUse(character)) return false;
    usePlantTool.setState({
        isHolding,
        refusal: null,
        isAimed: false,
        blocker: null,
    });
    return true;
}

/** The plant tool: L takes the lantern out and puts it away. A heal's use
 *  keeps the hands, so it puts the lantern away and L does nothing until
 *  it ends. */
export function PlantTool() {
    const isHolding = usePlantTool((state) => state.isHolding);
    const character = useCharacter();
    const isHealing = useWorldRead(
        () => !!character && readHealInUse(character) !== null,
    );
    useEffect(() => {
        if (isHealing)
            usePlantTool.setState({
                isHolding: false,
                refusal: null,
                isAimed: false,
                blocker: null,
            });
    }, [isHealing]);
    useAction(lanterns.actions.plant, {
        onPress: () => {
            setLanternOut(character, !usePlantTool.getState().isHolding);
        },
    });
    if (!isHolding) return null;
    return (
        <>
            <InCanvas>
                <Ghost />
            </InCanvas>
            <PlantHud />
        </>
    );
}
