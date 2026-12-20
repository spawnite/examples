import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { Vector3, type Group, type Mesh } from "three";
import { Emitter, useQuery, useWorld } from "@spawnite/engine";
import {
    readGameSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { SiegeShadeTrait } from "../night/siege";
import { pineBossStrike } from "./bossRules";
import { drawnShades, shadeAnchors } from "../creatures/anchors";
import { wardenEmbers } from "../effects/effectFiles";
import { groundGlowSquare } from "../effects/groundGlow";
import { useFrameSieges } from "../night/frameSieges";
import {
    bossGlowSizes,
    createBossGlowMaterial,
    groundLift,
    measureBossLight,
    measureRisingEmbers,
    measureWindUpLight,
    paintBossGlow,
    readBossGlowMetres,
    readBossKneel,
    readWindUpShare,
    risingEmbers,
} from "./bossGlow";
import { PineBossTrait } from "./eventTrait";

//  The Pine's boss's ground glow and the embers rising off it on a page:
//  `bossGlow.ts` holds what they draw, how a strike's wind-up swells them
//  and how the kneel lowers them. The heavies round it lay none.

/** Every Pine's boss on the page, each with its glow. */
export function PineBossLights() {
    const bosses = useQuery(PineBossTrait);
    return (
        <>
            {bosses.map((boss) => (
                <PineBossLight key={boss.id()} boss={boss} />
            ))}
        </>
    );
}

/** One boss's ground glow, one draw, standing at its feet, and the embers
 *  rising off its chest and antlers, which turn with its body. */
function PineBossLight({ boss }: { boss: Entity }) {
    const world = useWorld();
    const sieges = useFrameSieges();
    const material = useMemo(() => createBossGlowMaterial(), []);
    useEffect(() => () => material.dispose(), [material]);
    const rootRef = useRef<Group>(null);
    const glowRef = useRef<Mesh>(null);
    const bodyRef = useRef<Group>(null);
    //  A share of the embers' rate, set only as it changes: a few times a
    //  kneel. None until a frame has placed the view and read the boss's
    //  kneel, since the emitter attaches and prewarms before this view's
    //  first frame, which would raise embers at the origin or off a
    //  kneeling boss.
    const [embersRate, setEmbersRate] = useState(0);
    const feet = useMemo(() => new Vector3(), []);
    //  This view's memory of the boss's kneels, which goes with the view.
    const kneelOwner = useMemo(() => ({ boss, world }), [boss, world]);
    useFrame(() => {
        const root = rootRef.current;
        const glow = glowRef.current;
        const body = bodyRef.current;
        const record = boss.isAlive() ? boss.get(PineBossTrait) : undefined;
        const at = boss.isAlive() ? boss.get(TransformTrait)?.position : null;
        if (!root || !glow || !body) return;
        root.visible = record !== undefined && !!at;
        if (!record || !at) {
            if (embersRate !== 0) setEmbersRate(0);
            return;
        }
        //  Where its herd draws its feet, which on a page trails the newest
        //  state the room sent and takes a hit's shove; its view's root
        //  before the herd draws it, and its transform before either.
        const drawn = drawnShades.get(boss);
        const anchor = shadeAnchors.get(boss);
        if (drawn) feet.copy(drawn.feet);
        else if (anchor) anchor.getWorldPosition(feet);
        else feet.set(at.x, at.y, at.z);
        const { sinceKneel, sinceRise } = readBossKneel(boss, kneelOwner);
        //  It swells through a strike's wind-up on the tree.
        const light = measureWindUpLight(
            measureBossLight(sinceKneel, sinceRise),
            readWindUpShare(
                boss.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1,
                readGameSeconds(world),
                pineBossStrike.windUpSeconds,
            ),
        );
        paintBossGlow(
            material.color,
            light,
            sieges.readLampShareAt(feet.x, feet.z),
        );
        root.position.set(feet.x, feet.y + groundLift, feet.z);
        glow.scale.setScalar(readBossGlowMetres(light));
        if (drawn) body.rotation.y = drawn.heading;
        const rate = measureRisingEmbers(light, (drawn?.dying ?? -1) >= 0);
        if (rate !== embersRate) setEmbersRate(rate);
    });
    return (
        <group ref={rootRef} name="pine-boss-light" visible={false}>
            <mesh
                ref={glowRef}
                geometry={groundGlowSquare}
                material={material}
                rotation-x={-Math.PI / 2}
                scale={bossGlowSizes.ground}
                renderOrder={1}
            />
            <group ref={bodyRef}>
                {[risingEmbers.chest, risingEmbers.crown].map((from) => (
                    <group key={from.at.join()} position={from.at}>
                        <Emitter
                            effect={wardenEmbers}
                            scale={from.spread}
                            rateMultiplier={from.rate * embersRate}
                        />
                    </group>
                ))}
            </group>
        </group>
    );
}
