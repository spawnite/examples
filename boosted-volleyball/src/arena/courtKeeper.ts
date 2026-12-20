import {
    addAudienceMember,
    addOrSetTrait,
    createQuery,
    definePlugin,
    defineSystem,
    DevWorldTrait,
    isPlayer,
    Not,
    onTraitAdd,
    Phase,
    PlayerTrait,
    readAudienceMembers,
    readEach,
    readVisibility,
    removeAudienceMember,
    setVisibility,
    spawnAudience,
    type AudienceEntity,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { BallTrait } from "../ball/ball";
import { CarTrait } from "../car/car";
import { lobbies } from "../lobby/lobby";
import { drills, DrillTrait } from "../practice/drills";
import { MatchTrait } from "../rules/matchState";
import { rallies } from "../rules/rallies";
import {
    CourtAudienceTrait,
    keepCourtAudiences,
    PracticeCourtTrait,
    privateCourtCount,
    markCourtsMoved,
    readCourtAudiences,
    readCourtsInUse,
    takeCourtsMoved,
    readEntityCourt,
    sharedCourt,
} from "./courts";

//  The keeper of the courts: each person in the audience of their own
//  court alone, and every entity of a court visible to that audience
//  alone. The audiences stand on the room's first pass, before any player
//  joins. A spawn takes its court's visibility at once and a joining
//  player their court's audience, so the keeper's own pass runs only on
//  a tick a player or a car changed court or a car was made.

/** Each court's audience. An audience lives as long as the room, since
 *  one an entity still names may not be destroyed. */
function standAudiences(authority: Authority, world: World): AudienceEntity[] {
    const stood: AudienceEntity[] = [];
    for (let court = sharedCourt; court <= privateCourtCount; court++) {
        const audience = spawnAudience(authority);
        addOrSetTrait(authority, audience, CourtAudienceTrait, { court });
        stood.push(audience);
    }
    keepCourtAudiences(world, stood);
    return stood;
}

const people = createQuery(PlayerTrait);
const courted = createQuery(PracticeCourtTrait);
//  Scratch for one pass: the memberships to end once visibility moved.
const leaving: [AudienceEntity, PlayerEntity][] = [];

/** Keeps the courts apart, after every court has stepped. A person who
 *  moves joins the new audience before their car's visibility moves, and
 *  leaves the old one after, so the person's page never loses the car it
 *  drives. */
function keepCourtsApart(step: AuthoritativeStep) {
    const { world } = step;
    if (world.has(DevWorldTrait) && readCourtsInUse(world).length > 1)
        requireCourtTags(world);
    let byCourt = readCourtAudiences(world);
    //  The first pass stands the audiences and places what stood before.
    if (!byCourt) byCourt = standAudiences(step, world);
    else if (!takeCourtsMoved(world)) return;
    //  A bot player joins its court's audience too: the engine releases a
    //  car's control when its visibility stops reaching its driver.
    readEach(world, people, (_traits, player) => {
        if (!isPlayer(player)) return;
        const court = readEntityCourt(player);
        for (const [each, audience] of byCourt.entries()) {
            const isMember = readAudienceMembers(world, audience).includes(
                player,
            );
            if (each === court && !isMember)
                addAudienceMember(step, audience, player);
            else if (each !== court && isMember)
                leaving.push([audience, player]);
        }
    });
    readEach(world, courted, ([{ court }], entity) => {
        //  A bot player carries its court too, and every page holds a
        //  player entity.
        if (isPlayer(entity)) return;
        const audience = byCourt[court];
        if (audience && readVisibility(world, entity) !== audience)
            setVisibility(step, entity, audience);
    });
    for (const [audience, player] of leaving)
        removeAudienceMember(step, audience, player);
    leaving.length = 0;
}

/** Each kind of entity that belongs to one court, with no court tag. */
const untagged = [BallTrait, CarTrait, DrillTrait, MatchTrait].map(
    (trait) => [trait, createQuery(trait, Not(PracticeCourtTrait))] as const,
);

/** Throws, in development, on an entity of a court's kind spawned with no
 *  court: every page would receive it, whatever its court. A deployed room
 *  keeps such an entity on every page rather than stop. */
function requireCourtTags(world: World) {
    for (const [trait, query] of untagged)
        readEach(world, query, (_traits, entity) => {
            throw new Error(
                `Entity ${entity} holds ${trait.name ?? "a court's trait"} with no court while a private court is open, so every page receives it. Spawn it with spawnInCourt, which tags it with the court being stepped.`,
            );
        });
}

/** A court's entity spawned once the audiences stand takes its court's
 *  visibility at once, so no page of another court receives it. A car
 *  asks for the keeper's pass instead, which runs after the match places
 *  its fillers: the engine releases a car's control when its visibility
 *  stops reaching its driver, and a joining driver joins the audience
 *  only on that pass. A player entity reaches every page. */
function placeTaggedEntity(world: World, entity: Entity, authority: Authority) {
    if (isPlayer(entity)) return;
    if (entity.has(CarTrait)) return markCourtsMoved(world);
    const audience = readCourtAudiences(world)?.[readEntityCourt(entity)];
    if (audience) setVisibility(authority, entity, audience);
}

/** The courts: keeps each private court apart from the others. */
export const courts = definePlugin(() => ({
    name: "courts",
    //  A join reaches only the joining player, so the keeper's next pass
    //  adds the player to their court's audience.
    onPlayerJoin: ({ step }) => markCourtsMoved(step.world),
    setup: (world, writer) =>
        onTraitAdd(writer, PracticeCourtTrait, (entity, authority) => {
            if (authority) placeTaggedEntity(world, entity, authority);
        }),
    systems: [
        defineSystem({
            name: "keepCourtsApart",
            phase: Phase.Rules,
            after: [
                drills.systems.drills,
                lobbies.systems.lobby,
                lobbies.systems.privateMatchCommands,
                rallies.systems.matchCommands,
                rallies.systems.rally,
                rallies.systems.referee,
            ],
            run: keepCourtsApart,
        }),
    ],
}));
