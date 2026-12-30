import { statTotals } from '../character/stats.js';
import { DIRECTIONS } from '../core/directions.js';
import { createRng } from '../core/rng.js';
import { canStep, moveEntity } from './world.js';

/**
 * The rules of a round: the hero takes their steps, then every creature takes its turn, one after another, and then
 * it's the hero's turn again. Speed is how many steps someone has in a turn, and Initiative the order the creatures go
 * in. Until there's more to do in a turn, creatures wander.
 *
 * Everything happens at once, and is returned as a list of moves in the order they were made, for the page to play.
 *
 * @typedef {import('./world.js').World} World
 * @typedef {import('./world.js').Entity} Entity
 * @typedef {import('../core/directions.js').Direction} Direction
 * @typedef {import('../core/rng.js').Rng} Rng
 *
 * @typedef {{x: number, y: number}} Position  A walk cell.
 *
 * @typedef {object} Move  One step that was taken.
 * @property {Entity} entity
 * @property {Position} from
 * @property {Position} to
 */

/** Steps in a turn for someone without numbers of their own, such as a hero without a character. */
const DEFAULT_SPEED = 1;

/**
 * @param {Entity} entity
 * @returns {number} How many steps they have in a turn, with what they wear and any modifiers counted.
 */
export function speedOf(entity) {
    return Math.max(0, Math.floor(totalOf(entity, 'speed') ?? DEFAULT_SPEED));
}

/**
 * @param {Entity} entity
 * @returns {number} The higher, the sooner a creature's turn comes.
 */
export function initiativeOf(entity) {
    return totalOf(entity, 'initiative') ?? 0;
}

/**
 * The hero takes a step. If it's the last their speed gives them, the creatures take their turns.
 *
 * Steps are counted against the hero's speed as it is now. So if it has dropped to what they have already taken, such
 * as by taking off a pair of boots, their turn was over: the creatures move first, and the step belongs to the next.
 * @param {World} world
 * @param {Direction} direction
 * @returns {Move[]} None if the way is blocked or the hero has no speed: that uses no step, and nobody moves.
 */
export function stepHero(world, direction) {
    const { hero, turn } = world;
    const speed = speedOf(hero);
    if (speed === 0 || !canStep(world, hero, direction)) return [];

    const moves = turn.steps >= speed ? endTurn(world) : [];
    const move = step(world, hero, direction);
    if (!move) return moves; // a creature has just got in the way
    moves.push(move);
    turn.steps++;
    if (turn.steps >= speed) moves.push(...endTurn(world));
    return moves;
}

/**
 * Ends the hero's turn, whatever steps they have left, and gives every creature its own: the highest initiative first,
 * and those with the same in the order they were placed.
 * @param {World} world
 * @returns {Move[]} The creatures' moves.
 */
export function endTurn(world) {
    const { dungeon, entities, hero, turn } = world;
    const order = entities
        .filter((entity) => entity !== hero)
        .map((entity) => ({ entity, initiative: initiativeOf(entity) }))
        .sort((a, b) => b.initiative - a.initiative);
    const moves = [];
    for (const { entity } of order) {
        // Dice of its own for each creature and round, so nobody's moves hang on how often another has rolled.
        const dice = createRng(`${dungeon.seed}/creatures/${entity.id}/round/${turn.round}`);
        moves.push(...wander(world, entity, dice));
    }
    turn.round++;
    turn.steps = 0;
    return moves;
}

/**
 * A turn of steps in random directions, each one the entity can take from where it is by then.
 * @param {World} world
 * @param {Entity} entity
 * @param {Rng} dice
 * @returns {Move[]}
 */
function wander(world, entity, dice) {
    const moves = [];
    for (let left = speedOf(entity); left > 0; left--) {
        const direction = dice.pick(DIRECTIONS.filter((candidate) => canStep(world, entity, candidate)));
        if (!direction) break; // shut in, and nobody else moves during its turn
        moves.push(step(world, entity, direction));
    }
    return moves;
}

/** @returns {Move|null} Null if the way is blocked. */
function step(world, entity, direction) {
    const from = { x: entity.x, y: entity.y };
    if (!moveEntity(world, entity, direction)) return null;
    return { entity, from, to: { x: entity.x, y: entity.y } };
}

/** A stat's total, or undefined for someone without numbers. */
function totalOf(entity, stat) {
    const numbers = entity.creature ?? entity.character;
    return numbers && statTotals(numbers)[stat].total;
}
