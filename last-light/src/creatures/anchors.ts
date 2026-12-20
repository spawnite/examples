import type { Entity } from "@spawnite/engine";
import { useCallback } from "react";
import type { Object3D } from "three";
import type { Drawn } from "./ShadeHerd";

//  Where the engine places each creature's view, by its entity: every
//  kind's herd reads its anchors here, apart from their renderer code so the
//  night's views load that code only once a creature stands.

/** Each creature's view's root, by its entity. */
export const shadeAnchors = new Map<Entity, Object3D>();

/** The last body each creature's herd drew, including its stagger for
 *  the tell drawn over it. */
export const drawnShades = new Map<Entity, Drawn>();

/** Retires a draw before the store recycles its handle. The ref callback
 *  owns the anchor, which React may keep mounted for the replacement. */
export function releaseShadeDraw(entity: Entity) {
    const drawn = drawnShades.get(entity);
    if (!drawn) return;
    drawn.wasReleased = true;
    drawnShades.delete(entity);
}

/** Removes this body's lookup if it still belongs to this draw. */
export function forgetDrawnShade(drawn: Drawn) {
    if (drawnShades.get(drawn.entity) === drawn)
        drawnShades.delete(drawn.entity);
}

/** A ref for a creature's view's root, which the engine places where the
 *  creature stands and turns it the way it faces. */
export function useAnchor(anchors: Map<Entity, Object3D>, entity: Entity) {
    return useCallback(
        (object: Object3D | null) => {
            if (object) anchors.set(entity, object);
            else anchors.delete(entity);
        },
        [anchors, entity],
    );
}
