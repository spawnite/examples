/** Where a runner stands along the ground and its capsule's radius. */
export interface RunnerPlace {
    x: number;
    z: number;
    radius: number;
}

/** Finds a runner closer than two radii, allowing for the precision
 *  of the crowd's separation. */
export function findOverlappingRunnerPlace<Other extends RunnerPlace>(
    self: RunnerPlace,
    others: readonly Other[],
) {
    for (const other of others)
        if (other !== self && runnerPlacesOverlap(self, other)) return other;
    return undefined;
}

export function runnerPlacesOverlap(self: RunnerPlace, other: RunnerPlace) {
    const apart = self.radius + other.radius - 1e-3;
    const dx = self.x - other.x;
    const dz = self.z - other.z;
    return apart > 0 && dx * dx + dz * dz < apart * apart;
}
