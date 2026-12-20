import { useFrame } from "@react-three/fiber";
import {
    boltOpen,
    cardPick,
    cardSlide,
    hammerKnock,
    holdfastCoin,
    pickup,
    purchase,
    upgrade,
} from "@spawnite/assets/sounds";
import {
    AudioBusName,
    ClipMarkEvent,
    playSound,
    preloadSound,
    readTrait,
    TransformTrait,
    useCharacter,
    useEvent,
    useWorld,
    useWorldRead,
    type Entity,
    type PlaySoundOptions,
} from "@spawnite/engine";
import {
    readGameSeconds,
    readSecondsSince,
    type Tick,
} from "@spawnite/engine/core";
import { useEffect, useRef } from "react";
import type { Vector3Tuple } from "three";
import {
    BuildStageAdvancedEvent,
    BuildStageTrait,
    RequestDiscardedEvent,
    swingBeats,
    WorkshopTrait,
} from "../kits/diorama-village";
import { SwingAct, swingStrikeMark } from "../kits/diorama-village/characters";
import { WeaponTrait } from "../combat/weapons";
import { useIsBagOpen } from "./BagPanel";
import { WeaponCraftedEvent } from "./benchWeapons";
import { useBook } from "./bookStore";
import { ToolForgedEvent } from "./forge";
import { HomeBoughtEvent } from "./home";
import { LarderFilledEvent } from "./larder";
import { PatchBoughtEvent } from "./plot";
import { ShipLoadedEvent } from "./quay";
import { UpgradeBoughtEvent } from "./shops";
import { settleStrike, type PendingStrike } from "./strikes";

//  Stardew Valley chimes a purchase, knocks a hammer at Robin's build and
//  clicks its menus open, and Hay Day sounds every button it takes (from
//  memory). These are the player's own acts that played nothing; each
//  takes the sound its nearest neighbour in the farm already plays.

/** A sound heard the same everywhere, as the refusal is. */
const everywhere = { volume: 0.5 };

//  Levels by `spawnite sound check`'s RMS loudness: the refusal reads
//  -15.6 dBFS and plays at 0.5, -21.6 heard. The purchase reads -18.1, so
//  0.65 hears it level with the refusal it answers at the same counters.
//  The cards' slide and pick peak at -0.3 and -0.4, 13 dB over the
//  refusal's -1.4 with their quiet tails, so 0.45 keeps their peak under
//  the refusal's heard -7.4 dBFS.
/** A purchase's chime, heard everywhere. */
const bought = { volume: 0.65 };

/** A panel opening, on the interface bus. */
const opening = { volume: 0.45, bus: AudioBusName.Interface };

//  The draw is the sheathe's pair, the bolt's open to its close, at the
//  sheathe's volume and pitch. A cut's swish plays on its heels.
/** The held weapon coming out of its rest. */
const drawn = { volume: 0.3, pitch: [1.3, 1.4] as const };

preloadSound(
    [
        boltOpen,
        cardPick,
        cardSlide,
        hammerKnock,
        holdfastCoin,
        pickup,
        purchase,
        upgrade,
    ],
    { placed: true },
);

/** `entity`'s place now, or null where the page draws it nowhere. */
function findPlace(entity: Entity | null): Vector3Tuple | null {
    const at = entity?.get(TransformTrait)?.position;
    return at ? [at.x, at.y, at.z] : null;
}

/** How a sound plays from `position`: the kit's one-shots' volume and
 *  distances, full to 16 m and silent at 55. */
const readPlacedSoundOptions = (position: Vector3Tuple): PlaySoundOptions => ({
    volume: 0.5,
    minDistance: 16,
    maxDistance: 55,
    position,
});

/** Plays `url` from `entity`'s place, and nothing where it has none, as
 *  the engine's own play from a gone entity plays nothing. */
function playFrom(
    url: string,
    entity: Entity | null,
    options: PlaySoundOptions = {},
) {
    const at = findPlace(entity);
    if (at) playSound(url, { ...readPlacedSoundOptions(at), ...options });
}

/** A repair raised and waiting on its strike: the site's place, and
 *  whether this stage finishes it. */
type PendingRepair = PendingStrike & {
    at: Vector3Tuple;
    isLast: boolean;
};

/** A house's repair, which only the hammer's strike shows: a knock at
 *  each stage and the finished chime at the last, as the mill's are, on
 *  the swing's own mark. The mill and the bakery play their own. */
function useRepairStrikes() {
    const world = useWorld();
    const character = useCharacter();
    const pendingRef = useRef<PendingRepair | null>(null);
    const settle = (
        happening: Parameters<typeof settleStrike>[1],
        next?: Pick<PendingRepair, "at" | "isLast">,
    ) => {
        const waiting = pendingRef.current;
        const { landed, pending } = settleStrike(waiting, happening);
        //  `landed` holds the waiting stage, then a new one with no
        //  swinger, which a repair always has.
        if (waiting && landed.includes(waiting.stage))
            playSound(
                waiting.isLast ? upgrade : hammerKnock,
                readPlacedSoundOptions(waiting.at),
            );
        const carried = next ?? waiting;
        pendingRef.current =
            pending && carried
                ? { ...pending, at: carried.at, isLast: carried.isLast }
                : null;
    };
    useEvent(BuildStageAdvancedEvent, ({ entity: site, record }) => {
        const at = findPlace(site);
        const build = site?.get(BuildStageTrait);
        if (!site || !at || site.has(WorkshopTrait)) return;
        if (record.by !== character) return;
        settle(
            {
                kind: "raised",
                by: record.by,
                stage: record.stage,
                startedAtSeconds: readGameSeconds(world),
            },
            { at, isLast: !!build && record.stage >= build.buildStages },
        );
    });
    useEvent(ClipMarkEvent, ({ entity: swinger, record }) => {
        if (
            swinger &&
            record.mark === swingStrikeMark &&
            record.clip.startsWith(SwingAct.Build)
        )
            settle({ kind: "struck", by: swinger });
    });
    useFrame(() => {
        const pending = pendingRef.current;
        if (!pending) return;
        settle({
            kind: "frame",
            elapsedSeconds: readSecondsSince(world, pending.startedAtSeconds),
            swingSeconds: swingBeats.swingSeconds,
            stage: pending.stage,
            shown: pending.stage,
        });
    });
}

/** Plays `url` as `isTrue` turns true while the view is mounted, not as
 *  it turns false or mounts true, as a load of a farm past it does. */
function useTurnSound(isTrue: boolean, url: string, options: PlaySoundOptions) {
    const wasTrueRef = useRef(isTrue);
    useEffect(() => {
        if (isTrue && !wasTrueRef.current) playSound(url, options);
        wasTrueRef.current = isTrue;
    }, [isTrue, url, options]);
}

/** The page's own character's acts that the scene's other views leave
 *  silent: a house's repair, a purchase at the forge, a shop, a locked
 *  plot or the player's house sign, the sword's craft, goods stored or
 *  loaded on a ship, a request discarded, the book and the bag opening,
 *  and the weapon's draw. A view. */
export function ActSounds() {
    const character = useCharacter();
    useRepairStrikes();
    const isOwn = (by: Entity | null) => !!by && by === character;
    //  A deposit of two goods emits an event for each in one tick; the
    //  press sounds once.
    const storedAtRef = useRef<Tick | null>(null);
    useEvent(ToolForgedEvent, ({ record }) => {
        if (isOwn(record.by)) playSound(purchase, bought);
    });
    useEvent(UpgradeBoughtEvent, ({ record }) => {
        if (isOwn(record.by)) playSound(purchase, bought);
    });
    useEvent(PatchBoughtEvent, ({ record }) => {
        if (isOwn(record.by)) playSound(purchase, bought);
    });
    useEvent(LarderFilledEvent, ({ entity, record, tick }) => {
        if (!isOwn(record.by) || storedAtRef.current === tick) return;
        storedAtRef.current = tick;
        playFrom(pickup, entity, { pitch: [0.85, 0.95] });
    });
    useEvent(ShipLoadedEvent, ({ record }) => {
        if (isOwn(record.by)) playSound(holdfastCoin, everywhere);
    });
    useEvent(RequestDiscardedEvent, ({ entity, record }) => {
        if (isOwn(record.by)) playFrom(cardSlide, entity);
    });
    useEvent(HomeBoughtEvent, ({ record }) => {
        if (isOwn(record.by)) playSound(purchase, bought);
    });
    useEvent(WeaponCraftedEvent, ({ record }) => {
        if (isOwn(record.by)) playSound(upgrade, everywhere);
    });
    useTurnSound(
        useBook((state) => state.isOpen),
        cardSlide,
        opening,
    );
    useTurnSound(useIsBagOpen(), cardPick, opening);
    //  The page's own character only: another player's draws would play
    //  under every fight on the farm.
    useTurnSound(
        useWorldRead(
            () => !!character && !!readTrait(character, WeaponTrait)?.isDrawn,
        ),
        boltOpen,
        drawn,
    );
    return null;
}
