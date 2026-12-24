import { useFrame, useThree } from "@react-three/fiber";
import {
    Hud,
    Views,
    TransformTrait,
    characterInputs,
    readField,
    readTrait,
    readInput,
    useCharacter,
    useLoading,
    useMenu,
    useInput,
    useQueryFirst,
    useSettings,
    isMotionReduced,
    useViewWriter,
} from "@spawnite/engine";
import {
    Camera2D,
    Camera2DTrait,
    Camera2DFit,
    placeCamera2D,
} from "@spawnite/engine/2d";
import { useCallback, useMemo, useLayoutEffect, useState } from "react";
import { Vector2 } from "three";
import { plateau } from "../../land/layout";
import { findOffer, MarketTrait } from "../market";
import { marketSites, marketSpots } from "../layout";
import { readShoreStage, ShoreStage } from "../shore";
import { MarketStick } from "./MarketStick";
import { createFraming, readFrameHeight, readGroundStep } from "./framing";

/** Camera2D registers its frame on the room and page. Only the page measures the canvas. */
export function MarketCamera() {
    const [aspect, setAspect] = useState(16 / 9);
    return (
        <>
            <Camera2D
                follow={null}
                pitch={40}
                fit={Camera2DFit.KeepHeight}
                pixelPerfect={false}
                bounds={null}
                aimHeight={plateau}
                referenceHeight={360}
                pixelsPerMetre={16}
                zoom={360 / 16 / readFrameHeight(aspect)}
                keepFraming={false}
                clickToInteract={false}
            />

            <Views>
                <FollowMarket onResize={setAspect} />
            </Views>
        </>
    );
}

interface FollowMarketProps {
    onResize: (aspect: number) => void;
}

function FollowMarket({ onResize }: FollowMarketProps) {
    const writer = useViewWriter();
    const camera = useQueryFirst(Camera2DTrait);
    const character = useCharacter();
    const market = useQueryFirst(MarketTrait);
    const framing = useMemo(() => createFraming(), []);
    const canvas = useThree((state) => state.gl.domElement);
    const readScene = useThree((state) => state.get);
    const aspect = useThree((state) => state.size.width / state.size.height);
    useLayoutEffect(() => {
        onResize(aspect);
    }, [aspect, onResize]);
    const isMenuOpen = useMenu((state) => state.open || state.settingsOpen);
    const isCovered = useLoading((state) => state.covered);
    const steer = useInput((state) => state.steer);
    const isStill = useSettings(isMotionReduced);

    const readStep = useCallback(
        (pointer: PointerEvent) => {
            const feet =
                character && readField(character, TransformTrait, "position");
            return feet
                ? readGroundStep({
                      pointer,
                      feet,
                      camera: readScene().camera,
                      rect: canvas.getBoundingClientRect(),
                  })
                : new Vector2();
        },
        [canvas, character, readScene],
    );

    // Place the focus after Camera2D measures its lens and before the frame draws.
    useFrame((_, deltaSeconds) => {
        if (!camera?.has(Camera2DTrait)) return;
        const feet =
            character && readField(character, TransformTrait, "position");
        const move = character && readInput(character, characterInputs.move);
        const ledger = market && readTrait(market, MarketTrait);
        const offer = ledger && findOffer(ledger);
        const stage = readShoreStage(ledger);
        framing.follow({
            aspect,
            x: feet?.x ?? marketSpots.spawn[0],
            z: feet?.z ?? marketSpots.spawn[1],
            deltaSeconds,
            isMoving: isStill || !!(move?.x || move?.y),
            offer: offer && marketSites[offer.site],
            isShoreOpen:
                stage === ShoreStage.Home
                    ? undefined
                    : stage === ShoreStage.Open,
        });
        placeCamera2D(writer, camera, framing.focus);
    }, -0.7);

    return (
        <Hud>
            <MarketStick
                canvas={canvas}
                disabled={!character || isCovered || isMenuOpen}
                steer={steer}
                readStep={readStep}
            />
        </Hud>
    );
}
