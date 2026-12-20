// @vitest-environment node
import { createGroundSurface } from "@spawnite/engine/core";
import { heightfieldMapSchema, maxWorldSaveBytes } from "@spawnite/schema";
import { expect, test } from "vitest";
import { listForestSitesOn } from "../../src/gathering/forestSites";
import { NodeKind, nodeGathers, nodeHealth } from "../../src/gathering/kinds";
import { nodeStateSave } from "../../src/gathering/nodes";
import { readMostYield, richYieldTimes } from "../../src/gathering/rich";
import valleyMap from "../../src/maps/valley.json";
import { pvpYieldScale } from "../../src/pvp/yields";

//  A unix second as the clock writes it, a sum of seconds and a span, with
//  a whole double's digits.
const widestSeconds = 1_797_000_000 + 1 / 3;

/** The widest record the save's restore keeps for a site of `kind`: a node
 *  under way with the most yield its zone allows, or a spent one with its
 *  dawns and, for a kind the clock renews, its second. A record holds one
 *  or the other. */
function readWidestRecord(siteId: string, kind: NodeKind) {
    const gather = nodeGathers[kind];
    const underWay = [true, false].map((isKeptRich) => {
        const most = Math.ceil(
            (isKeptRich
                ? readMostYield(kind)
                : readMostYield(kind) / richYieldTimes) * pvpYieldScale,
        );
        return {
            siteId,
            kind,
            health: nodeHealth - 1,
            dawnsLeft: 0,
            keptYield: most,
            paidYield: most,
            isKeptRich,
        };
    });
    const spent = {
        siteId,
        kind,
        health: 0,
        dawnsLeft: gather.renewDawns,
        ...(gather.isRenewedByClock && { spentAtSeconds: widestSeconds }),
    };
    return [...underWay, spent].reduce((wide, record) =>
        JSON.stringify(record).length > JSON.stringify(wide).length
            ? record
            : wide,
    );
}

//  A node struck short of spent keeps its record until it is felled, so
//  over a world's days every site can hold one.
test("the valley's struck-node save fits a world save when every site holds its widest record", () => {
    const sites = listForestSitesOn(
        createGroundSurface(heightfieldMapSchema.parse(valleyMap)),
    );
    const saved = nodeStateSave.schema.parse({
        nodes: sites.map(({ id, kind }) => readWidestRecord(id, kind)),
    });
    const bytes = new TextEncoder().encode(JSON.stringify(saved)).length;

    expect(
        bytes,
        `nodeStateSave holds ${sites.length} sites in ${bytes} bytes, past ` +
            `the ${maxWorldSaveBytes} a world save may take: split it by ` +
            `region before adding sites`,
    ).toBeLessThanOrEqual(maxWorldSaveBytes);
});
