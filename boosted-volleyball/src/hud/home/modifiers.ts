//  The home's elements mark a state with an `is-*` class, as the match
//  screen's do, since the engine's `Text` carries a class and no data
//  attribute.

/** `base` with an `is-<name>` class for each flag in `flags` that holds. */
export function withModifiers(
    base: string,
    flags: Readonly<Record<string, boolean>>,
): string {
    return [
        base,
        ...Object.entries(flags)
            .filter(([, isOn]) => isOn)
            .map(([name]) => `is-${name}`),
    ].join(" ");
}
