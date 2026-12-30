import { STEP } from '../core/directions.js';
import { parseCellKey } from '../tileset/tileset.js';
import { entityAt } from './entities.js';
import { Fog } from './fog.js';
import { placeCreatures } from './placement.js';
import { buildWalkGrid } from './walkGrid.js';

/**
 * Game state for one dungeon: the map, its walk grid and everything that moves around in it. Positions are in walk
 * cells, never pixels; the renderer works out where to draw things.
 *
 * @typedef {import('../generation/dungeon.js').Dungeon} Dungeon
 * @typedef {import('../tileset/tileset.js').Tileset} Tileset
 * @typedef {import('../core/directions.js').Direction} Direction
 * @typedef {import('./walkGrid.js').WalkGrid} WalkGrid
 * @typedef {import('../character/character.js').Character} Character
 * @typedef {import('../creatures/creatures.js').Creature} Creature
 * @typedef {import('../creatures/creatures.js').CreatureCatalogue} CreatureCatalogue
 *
 * @typedef {object} Entity
 * @property {string} id              Unique in the world.
 * @property {string} kind            'hero' or 'creature'.
 * @property {string} sprite          Sprite id, mapped to an image by the renderer.
 * @property {number} x               Walk-cell column.
 * @property {number} y               Walk-cell row.
 * @property {Creature} [creature]    A creature's own numbers, for everything in character/stats.js.
 * @property {Character} [character]  The same for the hero. It isn't this world's own: it outlives the dungeon.
 *
 * @typedef {object} Turn             Where the round has got to; the rules are in turns.js.
 * @property {number} round           Counts from 1.
 * @property {number} steps           How many the hero has taken this round.
 *
 * @typedef {object} World
 * @property {Dungeon} dungeon
 * @property {Tileset} tileset
 * @property {WalkGrid} walk
 * @property {Entity[]} entities  The hero first, then the creatures.
 * @property {Entity} hero
 * @property {Fog} fog            What the hero sees now and has seen so far.
 * @property {Turn} turn          It's always the hero's between moves.
 */

/** How far the hero sees unless told otherwise, in tiles. */
export const DEFAULT_SIGHT = 2;

/**
 * @param {Dungeon} dungeon
 * @param {Tileset} tileset
 * @param {object} [options]
 * @param {number} [options.sight]                 How far the hero sees, in walk cells. Default DEFAULT_SIGHT tiles.
 * @param {CreatureCatalogue} [options.creatures]  The creatures that can spawn. Without it the hero is alone.
 * @param {Character} [options.character]          The hero's numbers. Without them they take one step a turn.
 * @returns {World}
 */
export function createWorld(dungeon, tileset, { sight = DEFAULT_SIGHT * tileset.subGrid, creatures, character } = {}) {
    const walk = buildWalkGrid(dungeon, tileset);
    const hero = { id: 'hero', kind: 'hero', sprite: 'hero', ...spawnPoint(dungeon, tileset, walk) };
    if (character) hero.character = character;
    const fog = new Fog(walk.width, walk.height, sight);
    fog.look(hero.x, hero.y);
    const world = { dungeon, tileset, walk, entities: [hero], hero, fog, turn: { round: 1, steps: 0 } };
    if (creatures) placeCreatures(world, creatures);
    return world;
}

/**
 * Whether an entity can move one walk cell in a direction: the walk grid allows it, and nobody is standing there.
 * @param {World} world
 * @param {Entity} entity
 * @param {Direction} direction
 */
export function canStep(world, { x, y }, direction) {
    const { dx, dy } = STEP[direction];
    return world.walk.canMove(x, y, direction) && !entityAt(world, x + dx, y + dy);
}

/**
 * Moves an entity one walk cell if nothing is in the way. The hero looks around from wherever they end up. It doesn't
 * ask whose turn it is: the rules of a round are in turns.js.
 * @param {World} world
 * @param {Entity} entity
 * @param {Direction} direction
 * @returns {boolean} Whether it moved.
 */
export function moveEntity(world, entity, direction) {
    if (!canStep(world, entity, direction)) return false;
    entity.x += STEP[direction].dx;
    entity.y += STEP[direction].dy;
    if (entity === world.hero) world.fog.look(entity.x, entity.y);
    return true;
}

/**
 * The start tile's spawn cell, mirrored like the tile; otherwise its first walkable cell, otherwise its centre.
 * @returns {{x: number, y: number}}
 */
function spawnPoint(dungeon, tileset, walk) {
    const size = tileset.subGrid;
    const start = dungeon.get(dungeon.start.row, dungeon.start.col);
    const originX = start.col * size;
    const originY = start.row * size;

    const spawn = start.tile.spawn && parseCellKey(start.tile.spawn, size);
    if (spawn) {
        return {
            x: originX + (start.orientation.flipH ? size - 1 - spawn.col : spawn.col),
            y: originY + (start.orientation.flipV ? size - 1 - spawn.row : spawn.row),
        };
    }
    for (let y = originY; y < originY + size; y++) {
        for (let x = originX; x < originX + size; x++) {
            if (walk.isWalkable(x, y)) return { x, y };
        }
    }
    return { x: originX + Math.floor(size / 2), y: originY + Math.floor(size / 2) };
}
