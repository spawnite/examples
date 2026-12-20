// @vitest-environment node
import { expect, it } from "vitest";
import models from "../../../src/models.json";
import { builtCourses, courseLayouts } from "../../../src/practice/courses";
import { venueLayout } from "../../../src/views/venue/venueLayout";

it("keeps every sea rock well clear of the course rings", () => {
    const rings = builtCourses.flatMap((id) =>
        courseLayouts[id].gates.map(({ center }) => center),
    );
    const { max } = models["sea-rock"].bounds;
    const reach = Math.hypot(max[0], max[2]);
    const rocks = venueLayout.filter((p) => p.piece === "sea-rock");
    expect(rocks.length).toBeGreaterThan(0);
    for (const rock of rocks) {
        const nearest = Math.min(
            ...rings.map(([x, , z]) => Math.hypot(x - rock.x, z - rock.z)),
        );
        expect(nearest - reach).toBeGreaterThan(40);
    }
});
