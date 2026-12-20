import {
    createQuery,
    onTraitAdd,
    onTraitChange,
    onTraitRemove,
    readEach,
    ReadOnly,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type SetupWriter,
    type World,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { LanternTrait } from "../lantern/lantern";
import { LanternPieceTrait } from "../lantern/save";
import { RoofOwnerTrait } from "./traits";

//  The gable roof's owner, kept on the roof entity itself so views and piece
//  draws read only the roof entity without crossing `LanternPieceTrait` to
//  `LanternTrait`. Never saved: restored on the room from `PieceTrait`,
//  `LanternPieceTrait`, and `LanternTrait`, mirroring `TableShelterTrait`.

/** The player id that picks `piece`'s roof stain: its linked lantern's planter
 *  when live and non-empty, else `PieceTrait.placedBy`, or `""` for unowned
 *  fixtures. */
export function readRoofOwner(piece: Entity): string {
    const record = piece.isAlive() ? piece.get(PieceTrait) : undefined;
    if (!record) return "";
    const lantern = piece.get(LanternPieceTrait)?.lantern ?? null;
    const planter = lantern?.isAlive()
        ? (lantern.get(LanternTrait)?.planter ?? "")
        : "";
    return planter || record.placedBy;
}

/** Worlds whose gable roofs wait to have `RoofOwnerTrait` synced. */
const changed = new WeakSet<World>();

/** Marks `world` to refresh `RoofOwnerTrait` whenever a gable roof's record or
 *  lantern link changes, or any lantern arrives, updates, or leaves, until the
 *  returned stop function runs. */
export function watchRoofOwners(world: World, writer: SetupWriter) {
    const markAll = () => {
        changed.add(world);
    };
    const markPiece = (entity: Entity) => {
        if (entity.isAlive() && entity.has(RoofOwnerTrait)) changed.add(world);
    };
    markAll();
    const stops = [
        onTraitAdd(writer, PieceTrait, markPiece),
        onTraitChange(world, PieceTrait, markPiece),
        onTraitRemove(world, PieceTrait, markPiece),
        onTraitAdd(writer, LanternPieceTrait, markPiece),
        onTraitChange(world, LanternPieceTrait, markPiece),
        onTraitRemove(world, LanternPieceTrait, markPiece),
        onTraitAdd(writer, LanternTrait, markAll),
        onTraitChange(world, LanternTrait, markAll),
        onTraitRemove(world, LanternTrait, markAll),
    ];
    return () => {
        for (const stop of stops) stop();
        changed.delete(world);
    };
}

const roofs = createQuery(ReadOnly(PieceTrait), RoofOwnerTrait);
const reading: Entity[] = [];

/** Syncs `RoofOwnerTrait` on every gable roof in `step.world` when any roof or
 *  lantern changed since the last sync, writing only roofs whose owner moved. */
export function settleRoofOwners(step: AuthoritativeStep) {
    if (!changed.has(step.world)) return;
    changed.delete(step.world);
    reading.length = 0;
    readEach(step.world, roofs, (_traits, entity) => {
        reading.push(entity);
    });
    for (const roof of reading) {
        const owner = readRoofOwner(roof);
        if (roof.get(RoofOwnerTrait)?.owner !== owner) {
            setTrait(step, roof, RoofOwnerTrait, { owner });
        }
    }
}
