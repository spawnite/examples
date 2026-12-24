import { Html } from "@react-three/drei";
import { useFrame, type Size } from "@react-three/fiber";
import {
    Button,
    ButtonVariant,
    readTrait,
    readUnixSeconds,
    Text,
    useWorldRead,
} from "@spawnite/engine";
import { useEffect, useRef } from "react";
import { Vector2, Vector3, type Vector2Like } from "three";
import { BoatState, BoatTrait, findBoat } from "../dock/boat";
import { boatLoadSpot } from "../land/layout";
import {
    boatMarker,
    MarkerTag,
    measureMenuButtons,
    useHoldClearOfMenu,
} from "./ArrivalPointers";
import { useHud, useIsBubbleOpen } from "./hudStore";
import { MarkerHand } from "./MarkerHand";

//  The first approach and the moored boat's marker, held to the screen's edge while the boat's
//  side is off screen or under the menu stack, More over Shop, as Hay Day's helper icons
//  and Fortnite's pings point the way; a tap on it brings the whole trade
//  into view. A phone held upright cannot frame the orchards and the boat
//  at once, so this is how its player sees that the boat is in.

/** Metres over the boat's side the marker stands, as the visitor's. */
const markerHeight = 3;
const markerAt = new Vector3(
    boatLoadSpot[0],
    boatLoadSpot[1] + markerHeight,
    boatLoadSpot[2],
);
const boatSide = new Vector3(...boatLoadSpot);
//  Written in place each frame.
const seen = new Vector3();
const onScreen = new Vector2();

/** A box on the page in CSS pixels, as an element's client rectangle. */
export type PageBox = Pick<DOMRect, "left" | "top" | "right" | "bottom">;

/** The canvas's size and where it stands on the page, and the boxes that
 *  hide the boat when it lies under one: the menu stack's buttons drawn. */
export interface BoatHiddenOptions {
    size: Size;
    covers: PageBox[];
}

/** Whether the boat's side, at `at` in the canvas's pixels or null behind
 *  the camera, is out of the player's sight: off the canvas, or on the
 *  page under one of the covers. */
export function isBoatHidden(
    at: Vector2Like | null,
    { size, covers }: BoatHiddenOptions,
) {
    if (!at) return true;
    if (at.x < 0 || at.x > size.width || at.y < 0 || at.y > size.height)
        return true;
    const pageX = size.left + at.x;
    const pageY = size.top + at.y;
    return covers.some(
        (cover) =>
            pageX >= cover.left &&
            pageX <= cover.right &&
            pageY >= cover.top &&
            pageY <= cover.bottom,
    );
}

interface BoatPointerProps {
    showHand?: boolean;
}

export function BoatPointer({ showHand = true }: BoatPointerProps) {
    const isSelected = useIsBubbleOpen(boatMarker.target);
    const isOutOfSight = useHud((state) => state.isBoatOutOfSight);
    const label = useWorldRead((world) => {
        const entity = findBoat(world);
        const boat = entity && readTrait(entity, BoatTrait);
        if (!boat) return null;
        if (boat.state === BoatState.Moored)
            return isOutOfSight ? "Boat" : null;
        if (isSelected && !isOutOfSight) return null;
        if (boat.sailed > 0 || !boat.arrivesAtSeconds) return null;
        const seconds = Math.ceil(
            boat.arrivesAtSeconds - readUnixSeconds(world),
        );
        return boat.state === BoatState.Arriving || seconds <= 0
            ? "Sailing in"
            : `First sail in ${seconds}s`;
    });
    const selectTrade = useHud((state) => state.selectTrade);
    const shopButton = useHud((state) => state.shopButton);
    const moreButton = useHud((state) => state.moreButton);
    const setOutOfSight = useHud((state) => state.setBoatOutOfSight);
    const markerRef = useRef<HTMLDivElement>(null);
    const holdClearOfMenu = useHoldClearOfMenu(markerRef);
    useFrame(({ camera, size }) => {
        seen.copy(boatSide).project(camera);
        onScreen.x = (seen.x / 2 + 0.5) * size.width;
        onScreen.y = (0.5 - seen.y / 2) * size.height;
        const hidden = isBoatHidden(seen.z > 1 ? null : onScreen, {
            size,
            covers: measureMenuButtons([moreButton, shopButton]),
        });
        if (hidden !== isOutOfSight) setOutOfSight(hidden);
    });
    //  Unmounted, as while placing, it shows the way nowhere, so the
    //  boat's other markers stand again.
    useEffect(() => () => setOutOfSight(false), [setOutOfSight]);
    if (!label) return null;
    return (
        <Html
            ref={markerRef}
            position={markerAt}
            center
            //  Held inside the screen's edge, as the visitor's markers are,
            //  and above the menu stack.
            calculatePosition={holdClearOfMenu}
            //  drei hides a place behind the camera, which holdOnScreen
            //  holds to the edge instead.
            onOcclude={() => undefined}
            zIndexRange={[20, 0]}
            //  The box passes a tap through to the ground under it, its
            //  hand's room included; only the button takes one.
            style={{ pointerEvents: "none" }}
        >
            {/* The hand's room is in the box the menu's clearance measures. */}
            <Text as="div" className="pb-[2.25em]">
                <Text as="div" className="relative">
                    <Button
                        variant={ButtonVariant.Plain}
                        label={label === "Boat" ? "Show the boat" : undefined}
                        className="pointer-events-auto"
                        //  A new selection each tap, so a second tap after a pan
                        //  away brings the trade into view again.
                        onPress={() => selectTrade({ ...boatMarker.target })}
                    >
                        {/* Changing Button's label crossfades the timer every second. */}
                        {label !== "Boat" && (
                            <Text as="span" className="sr-only">
                                Show the boat,{" "}
                            </Text>
                        )}
                        <MarkerTag picture={boatMarker.picture} label={label} />
                    </Button>
                    {showHand && <MarkerHand />}
                </Text>
            </Text>
        </Html>
    );
}
