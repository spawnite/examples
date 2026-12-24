import type { Point } from "../../views/woodwork";

// Measure from the middle of each stand at ground level. Raise the back
// row so the front row doesn't hide the bottles from the 40° camera.
export function displayPlaces(capacity: number): Point[] {
    const columns =
        capacity <= 4 ? capacity : Math.min(5, Math.ceil(capacity / 2));
    const spacing = columns === 5 ? 0.45 : 0.53;
    return Array.from({ length: capacity }, (_, index) => {
        const row = Math.floor(index / columns);
        const width = Math.min(columns, capacity - row * columns);
        return [
            ((index % columns) - (width - 1) / 2) * spacing,
            0.84 + 0.3 * row,
            capacity <= 4
                ? 0
                : capacity > 10
                  ? (1 - row) * 0.34
                  : row
                    ? -0.22
                    : 0.22,
        ];
    });
}
