// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import {
    createTransform,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import type { ReactNode } from "react";
import { Matrix4, PerspectiveCamera, Vector3 } from "three";
import { expect, vi } from "vitest";
import { homeStage } from "../../../src/views/lobby/lobbyStage";
import { readTagFoot } from "../../../src/views/lobby/stagePlates";
import { HomePlates } from "../../../src/hud/home/HomePlates";
import { plateWords } from "../../../src/lobby/homeContent";
import { readAbsentMember } from "../../../src/lobby/useHome";
import { CarTrait } from "../../../src/car/car";
import { LobbyTrait } from "../../../src/lobby/lobbyRecord";
import "../../../src/views/camera/lobbyCamera";

const page = vi.hoisted<{ world?: World; own?: Entity }>(() => ({}));

// Stand a group in for the DOM button so the renderer can read its anchor.
vi.mock("@spawnite/engine", async (load) => {
    const engine = await load<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useWorld: () => page.world ?? {},
        findViewTargetEntity: () => page.own,
        readDrawnPose: (...args: Parameters<typeof engine.readDrawnPose>) => {
            if (page.world) return engine.readDrawnPose(...args);
            args[2].position.set(0, 0, 0);
            return args[2];
        },
        Text: () => null,
        Panel: ({
            children,
            className,
        }: {
            children: ReactNode;
            className: string;
        }) => <group name={className}>{children}</group>,
    };
});
vi.mock("../../../src/views/lobby/lobbyStage", async (load) => {
    const stage =
        await load<typeof import("../../../src/views/lobby/lobbyStage")>();
    return {
        ...stage,
        findRearCar: () => page.world && stage.findRearCar(page.world),
        readStageInvites: () => [
            { x: 1, z: 2 },
            { x: 3, z: 4 },
        ],
        readStageMatrix: (...args: Parameters<typeof stage.readStageMatrix>) =>
            page.world
                ? stage.readStageMatrix(...args)
                : new Matrix4().makeTranslation(4, 0, 6),
    };
});
const studio = vi.hoisted(() => ({ isOpening: false }));
vi.mock("../../../src/hud/carPreview/studioOpening", async (load) => ({
    ...(await load<
        typeof import("../../../src/hud/carPreview/studioOpening")
    >()),
    isStudioOpening: () => studio.isOpening,
}));
vi.mock("../../../src/hud/party/MemberPlate", () => ({
    MemberPlate: ({ member }: { member: { id: string } }) => (
        <group name={member.id} />
    ),
}));
vi.mock("../../../src/hud/kit/menu", async (load) => ({
    ...(await load<typeof import("../../../src/hud/kit/menu")>()),
    QuietButton: ({ label }: { label: string }) => <group name={label} />,
}));

const card = {
    name: "Bo",
    tier: null,
    emblem: null,
    state: "In lobby",
    isAway: false,
};

it("raises the tag of the rear car when the party list and court order differ", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    world.spawn(LobbyTrait());
    const members = [0, 1, 3, 2].map((index) => ({
        car: world.spawn(
            CarTrait(),
            TransformTrait(
                createTransform({
                    position: new Vector3(-14, 0.17, index * 3),
                }),
            ),
        ),
        id: String(index),
        isYou: index === 0,
        isArriving: false,
        player: null,
        card,
        plate: {
            name: String(index),
            line: "",
            isMarked: false,
            isLeader: index === 0,
            emblem: null,
        },
    }));
    page.world = world;
    page.own = members[0].car;
    const renderer = await create(
        <HomePlates home={{ members, invite: null }} onInvite={vi.fn()} />,
    );
    try {
        const tag = (name: string) =>
            renderer.scene.findByProps({ name }).instance;
        // The panel's first render must already grow up from the roof.
        expect(tag("3").parent?.name).toBe("ss-plate-pane is-tag is-rear");
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(tag("3").getWorldPosition(new Vector3()).y).toBeGreaterThan(0.5);
        expect(tag("2").getWorldPosition(new Vector3()).y).toBeLessThan(0.1);
        expect(tag("3").parent?.name).toBe("ss-plate-pane is-tag is-rear");
        expect(tag("2").parent?.name).toBe("ss-plate-pane is-tag");
    } finally {
        delete page.world;
        delete page.own;
        await renderer.unmount();
    }
});

it("anchors an Invite at every open slot, the next one first, and removes them when full", async () => {
    const view = (hasRoom: boolean) => (
        <HomePlates
            home={{ members: [], invite: hasRoom ? { isEnabled: true } : null }}
            onInvite={vi.fn()}
        />
    );
    const renderer = await create(view(true));
    try {
        await renderer.advanceFrames(1, 1 / 60);
        const next = renderer.scene.findByProps({
            name: plateWords.invite,
        }).instance;
        expect(next.getWorldPosition(new Vector3()).toArray()).toEqual([
            1, 0.03, 2,
        ]);
        //  A lone player's party has three free spots; the stage shows two.
        const more = renderer.scene
            .findAllByProps({ name: plateWords.inviteMore })
            .map((spot) => spot.instance);
        expect(more).toHaveLength(2);
        expect(more[0].getWorldPosition(new Vector3()).toArray()).toEqual([
            3, 0.03, 4,
        ]);
        expect(more[1].parent?.parent?.visible).toBe(false);
        await renderer.update(view(false));
        expect(
            renderer.scene.findAllByProps({ name: plateWords.invite }),
        ).toHaveLength(0);
        expect(
            renderer.scene.findAllByProps({ name: plateWords.inviteMore }),
        ).toHaveLength(0);
    } finally {
        await renderer.unmount();
    }
});

it("keeps Invite's place on the screen as the camera leaves behind the held picture", async () => {
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 500);
    camera.position.set(0, 2, 9);
    const renderer = await create(
        <HomePlates
            home={{ members: [], invite: { isEnabled: true } }}
            onInvite={vi.fn()}
        />,
        { camera },
    );
    try {
        const button = renderer.scene.findByProps({
            name: plateWords.invite,
        }).instance;
        const read = () =>
            button
                .getWorldPosition(new Vector3())
                .project(camera)
                .toArray()
                .map((part: number) => Number(part.toFixed(4)));
        await renderer.advanceFrames(1, 1 / 60);
        const drawn = read();
        studio.isOpening = true;
        camera.position.set(40, 5, -180);
        camera.lookAt(0, 0, -200);
        camera.fov = 26;
        camera.updateProjectionMatrix();
        await renderer.advanceFrames(2, 1 / 60);
        expect(read()).toEqual(drawn);
        studio.isOpening = false;
        await renderer.advanceFrames(1, 1 / 60);
        expect(button.getWorldPosition(new Vector3()).toArray()).toEqual([
            1, 0.03, 2,
        ]);
    } finally {
        studio.isOpening = false;
        await renderer.unmount();
    }
});

it("marks a friend's own spot only while they arrive", async ({
    createTestWorld,
}) => {
    const car = createTestWorld().world.spawn();
    const view = (isArriving: boolean) => (
        <HomePlates
            home={{
                members: [
                    {
                        car,
                        id: "friend",
                        isYou: false,
                        isArriving,
                        player: null,
                        card,
                        plate: {
                            name: "Bo",
                            line: "",
                            isMarked: isArriving,
                            isLeader: false,
                            emblem: null,
                        },
                    },
                ],
                invite: null,
            }}
            onInvite={vi.fn()}
        />
    );
    const renderer = await create(view(true));
    try {
        await renderer.advanceFrames(1, 1 / 60);
        const ring = renderer.scene.findByType("Mesh").instance;
        expect(ring.getWorldPosition(new Vector3()).toArray()).toEqual([
            4, 0.03, 6,
        ]);
        await renderer.update(view(false));
        expect(renderer.scene.findAllByType("Mesh")).toHaveLength(0);
    } finally {
        await renderer.unmount();
    }
});

it("places a practicing friend and Invite beside the visible cars during a reconnect", async ({
    createTestWorld,
}) => {
    const car = createTestWorld().world.spawn();
    const plate = {
        name: "Ada",
        line: "",
        isMarked: false,
        isLeader: true,
        emblem: null,
    };
    const renderer = await create(
        <HomePlates
            home={{
                members: [
                    {
                        car,
                        id: "ada",
                        isYou: true,
                        isArriving: false,
                        plate,
                        player: null,
                        card,
                    },
                    {
                        car: null,
                        id: "cy",
                        isYou: false,
                        isArriving: false,
                        plate: { ...plate, name: "Cy", isLeader: false },
                        player: null,
                        card,
                    },
                    {
                        car: null,
                        id: "bo",
                        isYou: false,
                        isArriving: false,
                        isPracticing: true,
                        plate: { ...plate, name: "Bo", isLeader: false },
                        player: null,
                        card,
                    },
                ],
                invite: { isEnabled: true },
            }}
            onInvite={vi.fn()}
        />,
    );
    try {
        await renderer.advanceFrames(1, 1 / 60);
        const at = (name: string) =>
            renderer.scene
                .findByProps({ name })
                .instance.getWorldPosition(new Vector3());
        const [, friend, invite, last] = homeStage.lineups[3];
        if (!friend || !invite || !last) throw new Error("No fourth slot.");
        expect(at("bo").toArray()).toEqual(
            readTagFoot(friend, {
                eye: homeStage.eye,
                out: new Vector3(),
            }).toArray(),
        );
        const paneOf = (name: string) =>
            renderer.scene.findByProps({ name }).instance.parent?.name;
        expect(paneOf("bo")).toBe("ss-plate-pane is-tag is-practicing");
        expect(paneOf("ada")).toBe("ss-plate-pane is-tag");
        expect(renderer.scene.findAllByType("Mesh")).toHaveLength(0);
        expect(at(plateWords.invite).toArray()).toEqual([
            invite.x,
            0.03,
            invite.z,
        ]);
        expect(at(plateWords.inviteMore).toArray()).toEqual([
            last.x,
            0.03,
            last.z,
        ]);
    } finally {
        await renderer.unmount();
    }
});

it("keeps two friends in another room on spots of their own, so one Invite is left", async ({
    createTestWorld,
}) => {
    const car = createTestWorld().world.spawn();
    const you = {
        car,
        id: "ada",
        isYou: true,
        isArriving: false,
        plate: {
            name: "Ada",
            line: "",
            isMarked: false,
            isLeader: true,
            emblem: null,
        },
        player: null,
        card,
    };
    const renderer = await create(
        <HomePlates
            home={{
                members: [
                    you,
                    readAbsentMember("bo", "Bo", false),
                    readAbsentMember("cy", "Party member", false),
                ],
                invite: { isEnabled: true },
            }}
            onInvite={vi.fn()}
        />,
    );
    try {
        await renderer.advanceFrames(1, 1 / 60);
        const at = (name: string) =>
            renderer.scene
                .findByProps({ name })
                .instance.getWorldPosition(new Vector3());
        const [, bo, cy, invite] = homeStage.lineups[3];
        if (!bo || !cy || !invite) throw new Error("No fourth slot.");
        expect(at("bo").toArray()).toEqual(
            readTagFoot(bo, {
                eye: homeStage.eye,
                out: new Vector3(),
            }).toArray(),
        );
        expect(at("cy").toArray()).toEqual(
            readTagFoot(cy, {
                eye: homeStage.eye,
                out: new Vector3(),
            }).toArray(),
        );
        expect(
            renderer.scene.findAllByProps({ name: plateWords.invite }),
        ).toHaveLength(1);
        expect(
            renderer.scene.findAllByProps({ name: plateWords.inviteMore }),
        ).toHaveLength(0);
        expect(at(plateWords.invite).toArray()).toEqual([
            invite.x,
            0.03,
            invite.z,
        ]);
    } finally {
        await renderer.unmount();
    }
});

it("keeps a friend's spot while their car loads, beside a friend in another room", async ({
    createTestWorld,
}) => {
    const car = createTestWorld().world.spawn();
    const plate = {
        name: "Ada",
        line: "",
        isMarked: false,
        isLeader: true,
        emblem: null,
    };
    const renderer = await create(
        <HomePlates
            home={{
                members: [
                    {
                        car,
                        id: "ada",
                        isYou: true,
                        isArriving: false,
                        plate,
                        player: null,
                        card,
                    },
                    {
                        car: null,
                        id: "cy",
                        isYou: false,
                        isArriving: true,
                        plate: { ...plate, name: "Cy", isLeader: false },
                        player: null,
                        card,
                    },
                    readAbsentMember("bo", "Bo", false),
                ],
                invite: { isEnabled: true },
            }}
            onInvite={vi.fn()}
        />,
    );
    try {
        await renderer.advanceFrames(1, 1 / 60);
        const [, , bo] = homeStage.lineups[3];
        if (!bo) throw new Error("No third slot.");
        expect(
            renderer.scene
                .findByProps({ name: "bo" })
                .instance.getWorldPosition(new Vector3())
                .toArray(),
        ).toEqual(
            readTagFoot(bo, {
                eye: homeStage.eye,
                out: new Vector3(),
            }).toArray(),
        );
        expect(
            renderer.scene.findAllByProps({ name: plateWords.invite }),
        ).toHaveLength(1);
        expect(
            renderer.scene.findAllByProps({ name: plateWords.inviteMore }),
        ).toHaveLength(0);
    } finally {
        await renderer.unmount();
    }
});

it("keeps this page's slot while its own car loads, beside a friend in another room", async ({
    createTestWorld,
}) => {
    const car = createTestWorld().world.spawn();
    const plate = {
        name: "Ada",
        line: "",
        isMarked: false,
        isLeader: true,
        emblem: null,
    };
    const renderer = await create(
        <HomePlates
            home={{
                members: [
                    {
                        car: null,
                        id: "ada",
                        isYou: true,
                        isArriving: false,
                        plate,
                        player: null,
                        card,
                    },
                    {
                        car,
                        id: "cy",
                        isYou: false,
                        isArriving: false,
                        plate: { ...plate, name: "Cy", isLeader: false },
                        player: null,
                        card,
                    },
                    readAbsentMember("bo", "Bo", false),
                ],
                invite: { isEnabled: true },
            }}
            onInvite={vi.fn()}
        />,
    );
    try {
        await renderer.advanceFrames(1, 1 / 60);
        const [, , bo] = homeStage.lineups[3];
        if (!bo) throw new Error("No third slot.");
        expect(
            renderer.scene
                .findByProps({ name: "bo" })
                .instance.getWorldPosition(new Vector3())
                .toArray(),
        ).toEqual(
            readTagFoot(bo, {
                eye: homeStage.eye,
                out: new Vector3(),
            }).toArray(),
        );
        expect(
            renderer.scene.findAllByProps({ name: plateWords.invite }),
        ).toHaveLength(1);
        expect(
            renderer.scene.findAllByProps({ name: plateWords.inviteMore }),
        ).toHaveLength(0);
    } finally {
        await renderer.unmount();
    }
});
