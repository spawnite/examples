import {
    ControlledTrait,
    DownedTrait,
    EquippedProductsTrait,
    findController,
    LoadingBoundary,
    Npc,
    sendCommand,
    showRefusalNotice,
    useCharacter,
    useHas,
    usePreviewedProduct,
    useSpriteTexture,
    useTrait,
    useWorld,
    useWorldRead,
    type CharacterViewProps,
    type Entity,
    type Position,
} from "@spawnite/engine";
import { useEffect, useMemo, useState, type ReactNode, use } from "react";
import { ErrorBoundary } from "react-error-boundary";
import {
    Appearance,
    AppearanceTrait,
    isCarryingWork,
    PaintedCharacter,
    preloadAppearanceSheet,
    useFootstepsHeld,
    WorkTrait,
    type AppearanceKind,
} from "../kits/diorama-village";
import { farmerSpeeds } from "../farm/farmer";
import {
    findDressedChoice,
    readAdventurerLook,
    readOutfitLook,
    readWornOutfit,
    requireRiddenOutfitSheet,
    type OutfitChoice,
} from "../farm/outfits";
import { CharacterSprite, SpriteShadowCasting } from "@spawnite/engine/2d";
import { preloadHoofbeats, useHoofbeats } from "../farm/hoofbeats";
import { horseProduct, horses, MountTrait } from "../farm/horse.plugin";
import {
    CalledHorse,
    HorseCall,
    useHorseCall,
    type HorseCanter,
} from "../farm/CalledHorse";
import { readSheetDirections } from "../kits/diorama-village/characters";
import {
    dayRoutines,
    defaultWander,
    Villager,
} from "../kits/diorama-village/townsfolk";
import type { Schedule } from "../kits/diorama-village/schedule";
import { combatSwitches, PlayerBody } from "../farm/combat";
import { CharacterView as CombatCharacterView } from "../combat/views/Characters";
import { FallenGrave } from "./FallenGrave";
import { readRunCadence } from "../combat/views/Swordplay";
import { WeaponTrait } from "../combat/weapons";
import { isSwordCrafted } from "../farm/benchWeapons";
import { TradeButton } from "../town/TradeButton";
import { SeatedDrawing, seatedClips, useSeat } from "./SeatedDrawing";
import { CharacterLightContext, characterLighting } from "./characterLight";
import { FarmMap, FarmMapTrait } from "../farm/maps";
import { useSeasonHat } from "../farm/villagerHat";

/** The idle, the walk and the run of a villager whose work carries a
 *  load, a crate or a sack held at the chest, standing or walking. */
const carryingClips = {
    idle: "carry-idle",
    walk: "carry",
    run: "carry",
} as const;

/** The clips `character`'s movement plays: the carry's while its work
 *  carries a load, or undefined for the sheet's own. The farmer walks
 *  light whatever the bag holds. */
export const readMovementClips = (character: Entity) =>
    isCarryingWork(character) ? carryingClips : undefined;

/** The speed past which a character plays its run: between the farmer's
 *  walk and his run. */
const runSpeed = (farmerSpeeds.walk + farmerSpeeds.run) / 2;

//  Roblox's GetPlayerFromCharacter and the engine's equip read the same
//  way: the slot belongs to the player, so the character asks who
//  controls it, on every page, and the room streams what each wears.
/** The outfit the player who controls `character` wears, as the room
 *  streams it: the one in their slot while they own it and what it
 *  requires, and the farmer's own blue otherwise. */
function usePlayerChoice(character: Entity) {
    const world = useWorld();
    //  Read for its rerender: who controls the character.
    useTrait(character, ControlledTrait);
    const player = findController(world, character);
    //  Read for its rerender: what the player wears.
    useTrait(player ?? character, EquippedProductsTrait);
    return readWornOutfit(world, player);
}

/** Every character in its painted sheet, or a grave while it lies
 *  fallen, with the town's Trade button over another player's once
 *  tapped. */
export function CharacterView(props: CharacterViewProps) {
    //  The mine's inside holds its cave light at every hour, so the
    //  outside night's glow stays out.
    const isUnderground = useWorldRead(
        (world) => world.get(FarmMapTrait)?.map === FarmMap.MineInside,
    );
    //  From the fall until the return, a grave stands in place of the
    //  body, its weapons and its shadow.
    const isDown = useHas(props.entity, DownedTrait);
    return (
        <CharacterLightContext value={isUnderground ? true : characterLighting}>
            {isDown ? <FallenGrave /> : <CharacterBody {...props} />}
            <TradeButton character={props.entity} />
        </CharacterLightContext>
    );
}

/** A character's painted body: the player's on foot on the farm alone in
 *  the adventurer while the switch says so, dressed in the outfit
 *  the player wears, with the sword at the hip once the bench has made it
 *  and bare before; otherwise the farmer in that outfit; and a villager
 *  whose work carries a sack. */
function CharacterBody(props: CharacterViewProps) {
    const world = useWorld();
    const isArmed = !!useTrait(props.entity, WeaponTrait);
    const isMounted = useTrait(props.entity, MountTrait)?.isMounted ?? false;
    const hasSword = useWorldRead(() => isSwordCrafted(world));
    const choice = usePlayerChoice(props.entity);
    //  The dressed adventurer's sheet starts loading when this view commits
    //  with the outfit worn, so it stays out of the first load. An outfit
    //  changed while armed keeps the last one drawn until its sheet lands,
    //  and a failed load is not tried again.
    useEffect(() => {
        if (combatSwitches.body === PlayerBody.Adventurer)
            preloadAppearanceSheet(readAdventurerLook(choice));
    }, [choice]);
    //  ponytail: the horse's seated sheets are drawn for the farmer, so
    //  the adventurer rides as the farmer. Lifted once the horse has the
    //  adventurer's seated sheets.
    if (
        readBodyKind({ isArmed, isMounted, body: combatSwitches.body }) ===
        BodyKind.Farmer
    )
        return <FarmerView {...props} />;
    const player = readAdventurerLook(choice);
    //  The combat's view draws the scabbard whenever the sword is the
    //  weapon held, so a player with no sword yet takes the bare body.
    if (!hasSword)
        return (
            <PaintedCharacter
                {...props}
                player={player}
                lit={use(CharacterLightContext)}
                runCadence={readRunCadence}
            />
        );
    return <CombatCharacterView {...props} player={player} />;
}

/** Which body draws a character: the farmer's sheet or the adventurer's. */
export enum BodyKind {
    Farmer = "farmer",
    Adventurer = "adventurer",
}

/** What `readBodyKind` reads. */
export interface BodyKindOptions {
    isArmed: boolean;
    isMounted: boolean;
    body: PlayerBody;
}

/** The body a character draws: the adventurer's while the switch says so
 *  and it is armed on foot, whatever outfit it wears, which dresses either
 *  body; the farmer's otherwise. */
export const readBodyKind = ({ isArmed, isMounted, body }: BodyKindOptions) =>
    body === PlayerBody.Adventurer && isArmed && !isMounted
        ? BodyKind.Adventurer
        : BodyKind.Farmer;

/** The farmer in the outfit the player wears, on foot or in the saddle,
 *  a villager whose work carries a sack, and one seated at the fire. */
function FarmerView(props: CharacterViewProps) {
    const lit = use(CharacterLightContext);
    //  Read for its rerender: the work the clips below read.
    const isLoaded = useTrait(props.entity, WorkTrait)?.isCarrying ?? false;
    const mount = useTrait(props.entity, MountTrait);
    const isMounted = mount?.isMounted ?? false;
    const seat = useSeat(props.entity);
    const clips = seat
        ? seatedClips
        : isLoaded
          ? readMovementClips(props.entity)
          : undefined;
    const choice = usePlayerChoice(props.entity);
    //  A worn appearance draws over the outfit on foot, so in the saddle
    //  too.
    const worn = useTrait(props.entity, AppearanceTrait);
    const seated = (worn && findDressedChoice(worn)) ?? choice;
    const canter = useHorseCall(props.entity);
    //  The shop's preview of the horse seats the farmer on it, still.
    const isShownRiding = usePreviewedProduct() === horseProduct;
    const world = useWorld();
    const isOwn = useCharacter() === props.entity;
    //  Each sheet of the ridden horse holds about 15 MB of pixels, so it
    //  loads from the call, while the horse canters in, which covers its
    //  file on most links. The boundary below covers the rest.
    const ridden = isMounted ? requireRiddenOutfitSheet(seated) : undefined;
    //  Each call asks for the file again, so one whose last load failed,
    //  such as on a 503, loads anew rather than ending this ride too.
    //  The saddle draws only once this call's ask ran, as a call whose
    //  first render lands after the horse arrived would otherwise read
    //  the last load's failure.
    const callAt = isMounted ? mount?.arrivesAtSeconds : undefined;
    const [askedFor, setAskedFor] = useState<object>();
    const ask = useMemo(() => ({ callAt, ridden }), [callAt, ridden]);
    useEffect(() => {
        const sheet = ask.ridden;
        if (ask.callAt !== undefined) {
            preloadHoofbeats();
            if (typeof sheet?.image === "string")
                useSpriteTexture.preload(sheet.image, {
                    filter: sheet.filter,
                });
        }
        setAskedFor(ask);
    }, [ask]);
    /** The farmer on foot, with the riderless horse on `shown`'s canter. */
    const drawOnFoot = (shown: HorseCanter | null) => (
        <>
            <SeatedDrawing seat={seat}>
                <PaintedCharacter
                    {...props}
                    player={readOutfitLook(choice)}
                    lit={lit}
                    runSpeed={runSpeed}
                    {...(clips && { clips })}
                />
            </SeatedDrawing>
            {shown && (
                <CalledHorse
                    //  Each call measures its own line, a new one before
                    //  the last ends included.
                    key={`${shown.call}-${shown.endsAtSeconds}`}
                    character={props.entity}
                    canter={shown}
                />
            )}
        </>
    );
    if (isShownRiding) return <RiddenHorse {...props} choice={seated} />;
    //  The farmer stands on foot while the horse canters in to him or away.
    if (mount?.isMounted && canter?.call !== HorseCall.Arriving) {
        const standing = drawOnFoot({
            call: HorseCall.Arriving,
            endsAtSeconds: mount.arrivesAtSeconds,
        });
        //  A sheet that fails to load, such as on a 503, ends this ride on
        //  the player's own page, so he walks and the button calls again.
        const endRide = () => {
            if (!isOwn) return;
            void sendCommand(
                world,
                horses.commands.endRide,
                {
                    arrivesAtSeconds: mount.arrivesAtSeconds,
                },
                { entity: props.entity },
            );
            showRefusalNotice(world, saddleFailedLine);
        };
        return (
            <ErrorBoundary
                key={mount.arrivesAtSeconds}
                fallback={standing}
                onError={endRide}
            >
                {/*  ponytail: the engine's sprite swap draws nothing while
                its new sheet loads, so the farmer stays on foot beside the
                arrived horse until the saddle's sheet can draw. The horse
                stands where its canter ended, so a long wait leaves it
                behind a farmer who rides on. Goes once the engine keeps
                the previous draw. */}
                {askedFor === ask ? (
                    <LoadingBoundary
                        name="the saddle's sheet"
                        fallback={standing}
                    >
                        <RiddenHorse {...props} choice={seated} />
                    </LoadingBoundary>
                ) : (
                    standing
                )}
            </ErrorBoundary>
        );
    }
    return drawOnFoot(canter);
}

/** The line a ride shows where the saddle's sheet fails to load. */
export const saddleFailedLine =
    "The saddle didn't load. Call the horse to try again.";

/** What `RiddenHorse` takes. */
interface RiddenHorseProps extends CharacterViewProps {
    choice: OutfitChoice;
}

//  Its footsteps held, so the farmer's prints and dust stop while the
//  horse carries him.
/** The farmer in the saddle, in the outfit he wears: the horse's sheet
 *  with his look seated, its canter in every way, dressed in the outfit's
 *  colour as his own sheet is. */
function RiddenHorse({ choice, ...props }: RiddenHorseProps) {
    const sheet = requireRiddenOutfitSheet(choice);
    //  Waits for the sheet here, so the boundary above draws the farmer on
    //  foot meanwhile rather than the sprite's own nothing.
    useSpriteTexture(sheet.image, { filter: sheet.filter });
    useFootstepsHeld(props.entity);
    useHoofbeats(props.entity);
    return (
        <CharacterSprite
            {...props}
            sheet={sheet}
            recolor={sheet.recolor}
            directions={readSheetDirections(sheet)}
            upright
            lean={0}
            lit={use(CharacterLightContext)}
            castShadow={SpriteShadowCasting.Proxy}
            blobShadow
        />
    );
}

/** What `FarmVillager` takes. */
export interface FarmVillagerProps {
    name: string;
    kind: AppearanceKind;
    seed: number;
    /** Where it lives, on the ground. */
    position: Position;
    /** Radians it faces as it spawns, toward the camera at 0.
     *  @defaultValue `0` */
    facing?: number;
    /** Metres it wanders from home; 0 keeps a post there.
     *  @defaultValue `defaultWander` */
    wander?: number;
    /** The day it keeps in place of its home, from `../farm/days`; it
     *  spawns at `position` and stands at the stop the hour gives. */
    schedule?: Schedule;
    /** The map it stands on, for a schedule whose places span two. */
    scene?: string;
    /** What else it carries, such as the stall's `StallKeeper`. */
    children?: ReactNode;
}

/** A villager of the farm in its painted sheet: one who wanders near
 *  home, or keeps a post there and turns to a player near it, in its
 *  Santa hat through the Christmas season. */
export function FarmVillager({
    name,
    kind,
    seed,
    position,
    facing = 0,
    wander = defaultWander,
    schedule,
    scene,
    children,
}: FarmVillagerProps) {
    const hat = useSeasonHat(kind);
    return (
        <Npc
            name={name}
            nameplate={false}
            position={position}
            facing={facing}
            movement={{ speed: 1 }}
            routines={dayRoutines}
        >
            <Appearance kind={kind} seed={seed} {...(hat && { hat })} />
            {schedule ? (
                <Villager schedule={schedule} scene={scene} />
            ) : (
                <Villager home={position} wander={wander} />
            )}
            {children}
        </Npc>
    );
}
