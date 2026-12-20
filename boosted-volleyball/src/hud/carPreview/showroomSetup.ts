interface ShowroomLight {
    /** Metres from the centre of the studio floor. */
    position: [number, number, number];
    color: string;
    intensity: number;
    distance: number;
}

/** A page may frame an item independently of its car body. */
export interface ShowroomSetup {
    /** Centre of the studio in lobby metres. */
    place: { x: number; y: number; z: number };
    /** Use the Garage's boost clearance and cut to the beach for a point. */
    isGarage?: boolean;
    /** Inspection frames the item on the left. The Garage keeps it on the right. */
    frameX: number;
    /** The studio's light colour. */
    studio: string;
    /** Keep the lens on the scoring spot between replays. */
    isEffect?: boolean;
    /** Turn of the car from broadside towards the player. */
    yawDegrees: number;
    /** Downward pitch and height of the point the lens stays aimed at. */
    pitchDegrees: number;
    height: number;
    /** Half the width at the car in metres, for clearance around the body. */
    halfWidth: number;
    /** Horizontal field of view in the menu’s 16:9 frame. */
    fieldOfViewDegrees: number;
    key: ShowroomLight;
    /** The studio rim light picks up the tint of the product. */
    secondary: ShowroomLight;
}

// Face away from the beach beyond the last boat. The set's axes
// stay aligned with the camera as it follows a boost.
export function createStudioSetup(tint: string): ShowroomSetup {
    return {
        studio: tint,
        halfWidth: 1.6,
        place: { x: 0, y: 0, z: -180 },
        frameX: -0.34,
        yawDegrees: -147,
        pitchDegrees: 15,
        height: 0.245,
        fieldOfViewDegrees: 26,
        key: {
            position: [-1.15, 1.8, 1.45],
            color: "#fff0df",
            intensity: 16,
            distance: 5,
        },
        secondary: {
            position: [1.01, 1.1, -1.42],
            color: tint,
            intensity: 19,
            distance: 4,
        },
    };
}

export const nightTideShopSetup = createStudioSetup("#00d8fb");
export const apexGtShopSetup = {
    ...createStudioSetup("#ad80ff"),
    yawDegrees: 47,
    pitchDegrees: 16,
};

// Leave the left of the frame to the editor. The lights stay put.
function frameGarage(setup: ShowroomSetup): ShowroomSetup {
    return { ...setup, isGarage: true, frameX: 0.3 };
}

export const stockSetup = frameGarage({
    ...createStudioSetup("#86afff"),
    yawDegrees: 47,
});
// Turn the stock door toward the editor so both digits clear the front wheel.
export const doorSetup = { ...stockSetup, yawDegrees: 29 };
export const nightTideSetup = frameGarage(nightTideShopSetup);
export const apexGtSetup = frameGarage(apexGtShopSetup);
