import { controls } from "@spawnite/engine";
import { defineGame } from "@spawnite/engine/core";
import { behaviours } from "@spawnite/engine/behaviours";
import { cameras } from "@spawnite/engine/cameras";
import { characters } from "@spawnite/engine/characters";
import { cooldowns } from "@spawnite/engine/cooldowns";
import { blink } from "../../src/combat/blink";
import { chainBolt } from "../../src/combat/chainBolt";
import { comboBurst } from "../../src/combat/comboBurst";
import { dashCut } from "../../src/combat/dashCut";
import { gateRoots } from "../../src/combat/gateRoot";
import { hopStrike } from "../../src/combat/hopStrike";
import { mouseGuide } from "../../src/combat/mouseGuide";
import { projectiles } from "../../src/combat/projectiles";
import { rootcleaver } from "../../src/combat/rootcleaver";
import { runeCircle } from "../../src/combat/runeCircle";
import { burns } from "../../src/combat/skillHits";
import { skillWheel } from "../../src/combat/skillWheel";
import { skyfall } from "../../src/combat/skyfall";
import { staff } from "../../src/combat/staff";
import { swordplay } from "../../src/combat/swordplay";
import { tripleSlash } from "../../src/combat/tripleSlash";
import { weapons } from "../../src/combat/weapons";
import { worldDamage } from "../../src/combat/worldDamage";
import { farmerSpeeds } from "../../src/farm/farmer";

//  The combat copy's plugins in the farm's order, unwrapped: the farm's
//  binding and its play-alone gate are the Gatewick tests' to read, and a
//  fight test stands a character with no player seated. The speed is the
//  farmer's run, his base pace, with no jump, as the farm lists the
//  characters plugin.
/** Homestead's combat, as the fight tests step it. */
export const game = defineGame({
    name: "homestead-combat",
    start: "gatewick",
    plugins: [
        cameras(),
        behaviours(),
        characters({
            keys: { jump: [] },
            movement: { speed: farmerSpeeds.run },
        }),
        cooldowns(),
        weapons(),
        mouseGuide(),
        swordplay(),
        burns(),
        projectiles(),
        staff(),
        rootcleaver(),
        dashCut(),
        blink(),
        runeCircle(),
        chainBolt(),
        tripleSlash(),
        skyfall(),
        hopStrike(),
        comboBurst(),
        skillWheel(),
        gateRoots(),
        worldDamage(),
        //  The keys the sword's moves need, freed here; the farm unbinds
        //  the combat's keys instead, and these tests hold the inputs.
        controls({
            keys: {
                orbitLeft: [],
                orbitRight: [],
                interact: [],
                cameraLock: [],
                pushToTalk: [],
            },
        }),
    ],
});
