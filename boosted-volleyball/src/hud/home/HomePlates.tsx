import { useFrame } from "@react-three/fiber";
import {
    Anchor,
    Panel,
    readDrawnPose,
    useWorld,
    type DrawnPose,
} from "@spawnite/engine";
import { useRef, useState, type Ref, type RefObject } from "react";
import {
    BufferGeometry,
    DoubleSide,
    Float32BufferAttribute,
    Quaternion,
    Vector3,
    type Camera,
    type Group,
    type Mesh,
} from "three";
import { plateWords } from "../../lobby/homeContent";
import type { HomeMember, HomeModel } from "../../lobby/useHome";
import {
    findRearCar,
    homeStage,
    isRearPlacement,
    readLineup,
    readFreeSlots,
    readStageInvites,
    readStageMatrix,
} from "../../views/lobby/lobbyStage";
import { readTagFoot, tagRadius } from "../../views/lobby/stagePlates";
import { MenuPress, QuietButton } from "../kit/menu";
import { isStudioOpening } from "../carPreview/studioOpening";
import { MemberPlate } from "../party/MemberPlate";
import { useMemberCard } from "../party/memberCardStore";
import { usePartyFocusKey } from "../party/partyFocus";
import { withModifiers } from "./modifiers";

// Anchor the tags and free spots to the stage. The rear tag sits above
// the roof because the front tires leave too little room below it.
// Keep subpixel positions so the slow drift moves the panels smoothly.

//  Scratch, written in place each frame.
const pose: DrawnPose = { position: new Vector3(), rotation: new Quaternion() };

//  After the car's camera (-0.1) and before the panels' own projection (0).
const placePriority = -0.05;

/** Stands a plate at its point each frame. As a studio opens, the camera
 *  leaves the beach while the canvas still draws it, so each plate keeps the
 *  place on the screen the last picture gave it. `place` answers whether the
 *  plate shows. */
function usePlatePlace(
    groupRef: RefObject<Group | null>,
    place: (group: Group, seconds: number, aspect: number) => boolean,
) {
    const drawnRef = useRef(new Vector3());
    useFrame(({ camera, clock, size }) => {
        const group = groupRef.current;
        if (!group) return;
        const view: Camera = camera;
        view.updateMatrixWorld();
        if (isStudioOpening()) {
            group.position.copy(drawnRef.current).unproject(view);
            return;
        }
        group.visible = place(
            group,
            clock.elapsedTime,
            size.width / size.height,
        );
        drawnRef.current.copy(group.position).project(view);
    }, placePriority);
}

/** One car's tag at its parking spot. */
function CarPlate({
    member,
    practiceSlot,
}: {
    member: HomeMember;
    practiceSlot: number | null;
}) {
    const world = useWorld();
    const groupRef = useRef<Group>(null);
    const ringRef = useRef<Mesh>(null);
    const [isParkedAtRear, setParkedAtRear] = useState(
        () => member.car !== null && findRearCar(world) === member.car,
    );
    const isRear = practiceSlot === null ? isParkedAtRear : practiceSlot === 3;
    const isCardOpen = useMemberCard((state) => state.openId === member.id);
    usePlatePlace(groupRef, (group, seconds, aspect) => {
        // A practicing friend's car is visible only on their own court.
        // Keep their name and party controls beside the parked cars.
        if (practiceSlot !== null) {
            const slot = readLineup(practiceSlot + 1, aspect)[practiceSlot];
            if (!slot) return false;
            if (isRear) group.position.set(slot.x, 0.03, slot.z);
            else readTagFoot(slot, { eye: homeStage.eye, out: group.position });
            return true;
        }
        const { car } = member;
        if (!car) return false;
        const stage = readStageMatrix(world, car, seconds, aspect);
        if (!stage || !readDrawnPose(world, car, pose)) return false;
        const rear = isRearPlacement(stage);
        if (rear !== isParkedAtRear) setParkedAtRear(rear);
        // Use a fixed height so the car's idle sway never moves the tag.
        pose.position.applyMatrix4(stage);
        readTagFoot(pose.position, {
            eye: homeStage.eye,
            out: group.position,
            rear,
            own: member.isYou,
        });
        // The new car owns the spot now. Mark it, not the next free slot.
        ringRef.current?.position
            .set(pose.position.x, 0.03, pose.position.z)
            .sub(group.position);
        return true;
    });
    return (
        <group ref={groupRef}>
            {member.isArriving && practiceSlot === null ? (
                <SlotRing ref={ringRef} />
            ) : null}
            <Panel
                anchor={Anchor.At}
                keepApart
                snapToPixels={false}
                className={withModifiers("ss-plate-pane is-tag", {
                    rear: isRear,
                    practicing: practiceSlot !== null,
                    open: isCardOpen,
                })}
            >
                <MemberPlate member={member} />
            </Panel>
        </group>
    );
}

/** A ring under a car that just joined, 28 flat dashes in one draw.
 *  Each dash is a strip because WebGPU draws a line one pixel wide
 *  at any screen size. */
function createDashGeometry() {
    const dashes = 28;
    const inner = tagRadius - 0.04;
    const outer = tagRadius + 0.04;
    const positions: number[] = [];
    const corner = (angle: number, radius: number) => [
        Math.cos(angle) * radius,
        0,
        Math.sin(angle) * radius,
    ];
    for (let index = 0; index < dashes; index++) {
        const from = (index / dashes) * Math.PI * 2;
        const to = ((index + 0.5) / dashes) * Math.PI * 2;
        //  Two triangles, wound to face up.
        positions.push(
            ...corner(from, inner),
            ...corner(to, inner),
            ...corner(from, outer),
            ...corner(to, inner),
            ...corner(to, outer),
            ...corner(from, outer),
        );
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    return geometry;
}

const dashGeometry = createDashGeometry();

/** The spot under a friend's arriving car. */
function SlotRing({ ref }: { ref: Ref<Mesh> }) {
    return (
        <mesh ref={ref} geometry={dashGeometry}>
            <meshBasicMaterial
                color="#ffffff"
                transparent
                opacity={0.9}
                side={DoubleSide}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-2}
            />
        </mesh>
    );
}

/** One free spot's plus and its label, on one button with one focus and
 *  one hit area. `order` counts the free spots from the next one, which
 *  alone carries the key and the full label, so the sand reads as one
 *  invitation with room for more. */
function InviteSpot({
    order,
    partySize,
    hasPractice,
    isEnabled,
    onInvite,
}: {
    order: number;
    partySize: number;
    hasPractice: boolean;
    isEnabled: boolean;
    onInvite: () => void;
}) {
    const world = useWorld();
    const inviteRef = useRef<Group>(null);
    usePlatePlace(inviteRef, (group, seconds, aspect) => {
        const slot = hasPractice
            ? readFreeSlots(partySize, aspect)[order]
            : readStageInvites(world, seconds, aspect)[order];
        if (slot) group.position.set(slot.x, 0.03, slot.z);
        return slot !== undefined;
    });
    //  The stage's own slot, which places the label clear of its
    //  neighbours.
    const slotIndex = Math.max(partySize, 1) + order;
    const isNext = order === 0;
    return (
        <group ref={inviteRef} visible={false}>
            <Panel
                anchor={Anchor.At}
                snapToPixels={false}
                className={withModifiers("ss-plate-pane ss-invite ss-k", {
                    first: slotIndex === 1,
                    last: slotIndex === 3,
                    more: !isNext,
                })}
            >
                <QuietButton
                    label={isNext ? plateWords.invite : plateWords.inviteMore}
                    shortcut={isNext ? MenuPress.Invite : undefined}
                    isLocked={!isEnabled}
                    onPress={onInvite}
                />
            </Panel>
        </group>
    );
}

/** The most cars a party parks on the stage. */
const partyCap = homeStage.lineups.length;

/** Every member's name tag and an Invite on each free spot, for `home`. */
export function HomePlates({
    home,
    onInvite,
}: {
    home: Pick<HomeModel, "members" | "invite">;
    onInvite: () => void;
}) {
    usePartyFocusKey();
    const parked = home.members.filter(
        (member) => !member.isPracticing && member.car,
    );
    //  A practicing friend and one in another room keep a spot beside
    //  the parked cars, their tag on it and no car.
    const practicing = home.members.filter(
        (member) => member.isPracticing || member.isAbsent,
    );
    // The stage reserves the first slot for this page while its car loads,
    // and a slot for each friend just arrived whose car is on its way.
    const firstPracticeSlot = Math.max(
        home.members.filter(
            (member) =>
                !member.isPracticing &&
                !member.isAbsent &&
                (member.car !== null || member.isArriving || member.isYou),
        ).length,
        1,
    );
    //  The stage's size the free spots follow: the parked cars and the
    //  practicing friends' spots beside them.
    const inviteFrom = Math.max(
        practicing.length
            ? firstPracticeSlot + practicing.length
            : home.members.length,
        1,
    );
    return (
        <>
            {parked.map((member) => (
                <CarPlate key={member.id} member={member} practiceSlot={null} />
            ))}
            {practicing.map((member, index) => (
                <CarPlate
                    key={member.id}
                    member={member}
                    practiceSlot={firstPracticeSlot + index}
                />
            ))}
            {home.invite
                ? Array.from(
                      { length: Math.max(0, partyCap - inviteFrom) },
                      (_, order) => (
                          <InviteSpot
                              key={order}
                              order={order}
                              partySize={inviteFrom}
                              hasPractice={practicing.length > 0}
                              isEnabled={home.invite?.isEnabled ?? false}
                              onInvite={onInvite}
                          />
                      ),
                  )
                : null}
        </>
    );
}
