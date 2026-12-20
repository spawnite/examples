import { gameTime } from "@spawnite/engine/nodes";
import {
    cos,
    mix,
    sin,
    smoothstep,
    texture,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { readNoiseTile } from "../light/seasideLight";

//  What the sea and the sand share of the surf, so a roller's crest at sea
//  and its wash up the beach keep to one line.

/** The lobby water rises with the swell. Match and course water
 * lie flat, so the run of the foam starts at the still waterline.
 * SceneDetailSwitch sets this to 1 for the lobby and 0 elsewhere. */
export const lobbyDetail = uniform(0);

/** The Garage still cuts to the beach for its point replay. */
export const garageView = uniform(0);

/** Metres sailed along the beach as seen by both hull and water. */
export function readSailOffset(phase: Node<"float">, travel: Node<"float">) {
    return sin(gameTime.mul(0.028).add(phase)).mul(travel);
}

/** The rollers come in about 6 m apart at home and 15 m apart in play, each line taking this many
 *  seconds to the next's place: a roller reaches the waterline once in
 *  every 13.3 s at a point. */
const rollerRate = 0.075;

/** The ragged part of the rollers' lines at `at`, a point on the sea, or
 *  on the beach's waterline, where the sea reads it too, so a roller's
 *  crest and its wash up the sand keep to one line. */
export function readRagged(
    at: Node<"vec2">,
    seconds: Node<"float"> = gameTime,
) {
    return texture(
        readNoiseTile(),
        at.div(vec2(30, 15)).add(vec2(seconds.mul(0.01), 0)),
    );
}

/** The rollers' phase at the waterline at `at`: the sea's own roll at no
 *  distance offshore, 0 to 1, a crest standing at about 0.1. */
export function readRollerPhase(
    at: Node<"vec2">,
    ragged: Node<"vec4">,
    seconds: Node<"float"> = gameTime,
) {
    return seconds
        .mul(rollerRate)
        .add(sin(at.x.mul(0.019)).mul(0.5))
        .add(ragged.r.mul(0.28));
}

/** Short overlapping tongues of wash advance at different rates
 * along the beach. The sand and the sea sample them at the same point. */
export function readBeachPhase(
    at: Node<"vec2">,
    ragged: Node<"vec4">,
    seconds: Node<"float">,
) {
    const bend = sin(
        at.x.mul(0.84).add(seconds.mul(0.23)).add(ragged.r.mul(4)),
    );
    return readRollerPhase(at, ragged, seconds)
        .add(bend.mul(0.11))
        .add(sin(at.x.mul(0.39).sub(seconds.mul(0.14))).mul(0.065));
}

/** The film and the flat sea meet on two different meshes. At the
 * join both read the same broken teal reflection along the waterline.
 * The sand tones down the brightest foam, so keep this layer dim. */
export function readShallows(ragged: Node<"vec4">) {
    const shimmer = ragged.g.add(ragged.b.sub(0.5).mul(0.46));
    return mix(
        vec3(0.028, 0.185, 0.24),
        vec3(0.31, 0.43, 0.49),
        smoothstep(0.34, 0.71, shimmer),
    );
}

/** Sea height above still water where a breaker runs up the beach.
 * The land uses this same displacement to place the edge of the film. */
export function readWashHeight(phase: Node<"float">, grain: Node<"float">) {
    const rise = cos(phase.sub(0.1).mul(2 * Math.PI));
    return rise.mul(0.083).add(grain.sub(0.5).mul(0.145));
}
