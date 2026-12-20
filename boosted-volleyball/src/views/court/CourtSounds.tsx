import { useControlled } from "@spawnite/engine";
import { useEffect } from "react";
import { CarTrait } from "../../car/car";
import { useIsPrivateLeaverOnMenu } from "../../lobby/useLobbyMenu";
import { CountSounds } from "../../sound/CountSounds";
import { CourseSounds } from "../../sound/CourseSounds";
import { CourtMusic } from "../../sound/CourtMusic";
import { startCourtSounds } from "../../sound/courtSounds";
import { MatchEndSounds } from "../../sound/MatchEndSounds";
import { SetPressSounds } from "../../sound/SetPressSounds";
import { CarEngine } from "../car/CarEngine";

//  The court's sounds that stand apart from any one view: the set's load,
//  the effects' limiter, the player's own engine, every car's set press,
//  the serve's count, the match's end and the flight course's chimes. A
//  car's hit sounds with its flash, the ball's bounce with its marks, a
//  car's moves with its drawn motion, and another car's engine from its
//  view.

/** The court's sounds. */
export function CourtSounds() {
    useEffect(() => startCourtSounds(), []);
    const [ownCar] = useControlled(CarTrait);
    const isLeaverHome = useIsPrivateLeaverOnMenu();
    return (
        <>
            {ownCar !== undefined && (
                <CarEngine key={String(ownCar)} car={ownCar} isOwn />
            )}
            {!isLeaverHome && (
                <>
                    <SetPressSounds />
                    <CountSounds />
                    <MatchEndSounds />
                </>
            )}
            <CourseSounds />
            <CourtMusic />
        </>
    );
}
