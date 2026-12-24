// Match the size of the stack and the pitch of the register bell.
export function readSaleTier(coins: number) {
    return coins >= 18 ? 2 : coins >= 12 ? 1 : 0;
}
