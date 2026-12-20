//  The stall, for `spawnite play profile --scenario stall`: the stall's
//  enemies down and the character before its counter, both Play tools
//  actions a creator presses. The profile waits for the shadow caches to
//  settle after this script, before it records.

export default async (): Promise<string> => {
    const actions = window.__GAME_PLAYTEST_ACTIONS__;
    if (!actions)
        throw new Error(
            "The page lists no playtest actions: the profile mounts the devtools under a scenario's prepare.",
        );
    const cleared = await actions.run("Clear the stall");
    const stood = await actions.run("At the stall");
    return `${cleared} ${stood}`;
};
