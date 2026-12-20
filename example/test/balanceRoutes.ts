//  Walk straight through the approach coin and push the ball, run past
//  the course on a diagonal, or wait. None of these routes should win.
const fields = ["spawnite:match.outcome", "spawnite:match.score"];

export const balanceRoutes = {
    straight: { scene: "run", keys: ["w"], seconds: 5, fields },
    diagonal: { scene: "run", keys: ["w", "d"], seconds: 5, fields },
    idle: { scene: "run", keys: [], seconds: 50, fields },
};
