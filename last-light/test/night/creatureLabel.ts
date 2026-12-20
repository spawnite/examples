import type { Entity } from "@spawnite/engine";
import { ShadeTrait, type ShadeKind } from "../../src/night/shades";
import { SiegeShadeTrait } from "../../src/night/siege";

/** The role a siege gives a creature, `SiegeShadeTrait`'s flags. */
type SiegeRole = { isRunner: boolean; isFlameBiter: boolean };

/** A creature's name in the night's log: its siege role where it has one,
 *  a runner or a flame-biter, else its body's kind. */
export const labelCreature = (kind: ShadeKind, role: SiegeRole | undefined) =>
    role?.isFlameBiter ? "flame-biter" : role?.isRunner ? "runner" : kind;

/** A creature's name on every line the first session prints, read from
 *  its traits; undefined for an entity that is no creature. */
export const nameCreature = (entity: Entity) => {
    const body = entity.get(ShadeTrait)?.kind;
    return body === undefined
        ? undefined
        : labelCreature(body, entity.get(SiegeShadeTrait));
};

/** The wave's line: each kind still to come, the lantern-goers among
 *  them, and how many stand at once. */
export const describeWaveLeft = (record: {
    wave: number;
    shadesLeft: number;
    castersLeft: number;
    breakersLeft: number;
    runnersLeft: number;
    bitersLeft: number;
    aliveCap: number;
}) =>
    `wave ${record.wave} has ${record.shadesLeft} common, ${record.castersLeft} thrower, ${record.breakersLeft} heavy, ${record.runnersLeft} runner and ${record.bitersLeft} flame-biter still to come, ${record.aliveCap} at once`;
