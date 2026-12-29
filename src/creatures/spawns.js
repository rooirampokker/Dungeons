import { createRng } from '../core/rng.js';

/**
 * Decides which creatures spawn where in a generated dungeon, from the spawn rules in src/data/creatures.json. It only
 * says what spawns; nothing is added to the world.
 *
 * @typedef {import('./creatures.js').CreatureCatalogue} CreatureCatalogue
 * @typedef {import('../generation/dungeon.js').Dungeon} Dungeon
 * @typedef {import('../tileset/tileset.js').Tileset} Tileset
 *
 * @typedef {object} Spawn
 * @property {string} creature  Its id in the catalogue.
 * @property {number} row       Of the tile it spawns on.
 * @property {number} col
 */

/**
 * Rolls every creature's chance on every placement of its tile, however the tile is mirrored. More than one creature
 * can spawn on the same tile.
 *
 * Each roll has dice of its own, made from the dungeon's seed, the creature and the place. So the same seed always
 * gives the same creatures, changing one creature never moves another, and raising a chance only ever adds spawns.
 * @param {Dungeon} dungeon
 * @param {CreatureCatalogue} catalogue
 * @param {Tileset} tileset  The one the dungeon was built from, which decides the rules that apply.
 * @returns {Spawn[]} Row by row.
 */
export function rollSpawns(dungeon, catalogue, tileset) {
    const spawns = [];
    for (const { row, col, tile } of dungeon) {
        for (const { id, spawn } of catalogue.values()) {
            const rule = spawn[tileset.id];
            if (rule?.tile !== tile.id) continue;
            const dice = createRng(`${dungeon.seed}/creatures/${id}/${row},${col}`);
            if (dice.chance(rule.chance / 100)) spawns.push({ creature: id, row, col });
        }
    }
    return spawns;
}

/**
 * Spawn rules that could never apply because they name a tileset or a tile that doesn't exist.
 * @param {CreatureCatalogue} catalogue
 * @param {Tileset[]} tilesets  Every tileset in the game.
 * @returns {string[]} One message for each.
 */
export function findSpawnProblems(catalogue, tilesets) {
    const problems = [];
    for (const { id, spawn } of catalogue.values()) {
        for (const [tilesetId, { tile }] of Object.entries(spawn)) {
            const tileset = tilesets.find((candidate) => candidate.id === tilesetId);
            if (!tileset) problems.push(`creature "${id}": no tileset called "${tilesetId}"`);
            else if (!tileset.tilesById.has(tile)) problems.push(`creature "${id}": tileset "${tilesetId}" has no tile called "${tile}"`);
        }
    }
    return problems;
}
