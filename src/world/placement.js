import { createRng } from '../core/rng.js';
import { spawnCreature } from '../creatures/creatures.js';
import { rollSpawns } from '../creatures/spawns.js';
import { entityAt } from './entities.js';

/**
 * Puts a new dungeon's creatures on the map: rolls the spawn rules, and makes each spawn a creature on a walk cell.
 *
 * @typedef {import('../creatures/creatures.js').CreatureCatalogue} CreatureCatalogue
 * @typedef {import('./world.js').World} World
 */

/**
 * Adds a creature to the world's entities for every spawn, on a random free walk cell of the tile it spawned on,
 * whether or not the hero can get there. A spawn whose tile has no free cell is skipped.
 *
 * Like the spawn rolls, each cell is chosen with dice of its own, so the same seed always gives the same places and
 * the dungeon's own dice aren't touched.
 * @param {World} world
 * @param {CreatureCatalogue} catalogue
 */
export function placeCreatures(world, catalogue) {
    const { dungeon, tileset, entities } = world;
    for (const { creature: type, row, col } of rollSpawns(dungeon, catalogue, tileset)) {
        // Not the seed of the spawn roll: that one is known to have come up low, which would favour the first cells.
        const dice = createRng(`${dungeon.seed}/creatures/${type}/${row},${col}/cell`);
        const cell = dice.pick(freeCells(world, row, col));
        if (!cell) continue;
        const creature = spawnCreature(catalogue, type);
        entities.push({
            id: `${type}/${row},${col}`, // a creature spawns at most once on a tile
            kind: 'creature',
            sprite: `${type}/${creature.palette}`,
            ...cell,
            creature,
        });
    }
}

/**
 * The walk cells of a tile that can be stood on and have nobody on them.
 * @param {World} world
 * @param {number} row  Of the tile.
 * @param {number} col
 * @returns {{x: number, y: number}[]}
 */
function freeCells(world, row, col) {
    const size = world.tileset.subGrid;
    const cells = [];
    for (let y = row * size; y < (row + 1) * size; y++) {
        for (let x = col * size; x < (col + 1) * size; x++) {
            if (world.walk.isWalkable(x, y) && !entityAt(world, x, y)) cells.push({ x, y });
        }
    }
    return cells;
}
