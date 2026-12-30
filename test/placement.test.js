import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { addModifier, changePool, statTotals } from '../src/character/stats.js';
import { IDENTITY } from '../src/core/directions.js';
import { createCreatureCatalogue, spawnCreature, spritePath } from '../src/creatures/creatures.js';
import { rollSpawns } from '../src/creatures/spawns.js';
import { Dungeon } from '../src/generation/dungeon.js';
import { generateDungeon } from '../src/generation/generator.js';
import { createTileset } from '../src/tileset/tileset.js';
import { createWorld, moveEntity } from '../src/world/world.js';
import { SHIPPED, shippedTileset, tinyTilesetData } from './support.js';

const tiny = createTileset(tinyTilesetData());
const shipped = createCreatureCatalogue(JSON.parse(readFileSync(new URL('../src/data/creatures.json', import.meta.url), 'utf8')));

const variant = (id, { flipH, flipV } = IDENTITY) => tiny.variants(tiny.tilesById.get(id).role)
    .find((v) => v.tile.id === id && v.orientation.flipH === flipH && v.orientation.flipV === flipV);

/** A dungeon of one row: the start tile, then the tiles given. */
function row(seed, ...tiles) {
    const dungeon = new Dungeon(tiles.length + 1, 1);
    [variant('start'), ...tiles].forEach((tile, col) => dungeon.place(0, col, tile));
    dungeon.start = { row: 0, col: 0 };
    dungeon.seed = seed;
    return dungeon;
}

/** A catalogue of creatures called c0, c1 and so on, each spawning on `tile`. */
function catalogue(tile, { count = 1, chance = 100, palette = 1 } = {}) {
    return createCreatureCatalogue({
        sprites: { path: '{size}/{palette}/{file}', sizes: ['small'], palettes: 3 },
        defaults: { pools: { health: 20 }, stats: { strength: 5 } },
        creatures: Array.from({ length: count }, (_, i) => (
            { id: `c${i}`, name: `C${i}`, sprite: `C${i}.png`, palette, spawn: { tiny: { tile, chance } } }
        )),
    });
}

const creaturesIn = (world) => world.entities.filter((entity) => entity.kind === 'creature');
const cellsOf = (entities) => entities.map(({ x, y }) => `${x},${y}`);
const seeds = (count) => Array.from({ length: count }, (_, i) => `seed-${i}`);

describe('placing creatures', () => {
    it('leaves the hero alone in a world without a catalogue', () => {
        const { entities, hero } = createWorld(row('a', variant('straight')), tiny);
        assert.deepEqual(entities, [hero]);
    });

    it('adds each spawn after the hero, as a creature of its own', () => {
        const creatures = catalogue('straight');
        const { entities, hero } = createWorld(row('a', variant('straight'), variant('rock'), variant('straight')), tiny, { creatures });
        assert.equal(entities.length, 3);
        assert.equal(entities[0], hero);
        for (const entity of entities.slice(1)) {
            assert.equal(entity.kind, 'creature');
            assert.deepEqual(entity.creature, spawnCreature(creatures, 'c0'));
        }
        assert.equal(new Set(entities.map(({ id }) => id)).size, 3);
    });

    it('uses every cell of the tile that can be stood on, however rare the creature', () => {
        for (const chance of [100, 5]) {
            const used = new Set();
            for (const seed of seeds(1000)) {
                const world = createWorld(row(seed, variant('straight')), tiny, { creatures: catalogue('straight', { chance }) });
                for (const cell of cellsOf(creaturesIn(world))) used.add(cell);
            }
            assert.deepEqual([...used].sort(), ['2,0', '2,1', '3,0', '3,1'], `at ${chance}%`);
        }
    });

    it('goes by the walk cells of the tile as it is mirrored', () => {
        // 'cross' can only be stood on at its top left, which is its bottom right once turned half way round.
        for (const seed of seeds(20)) {
            const world = createWorld(row(seed, variant('cross', { flipH: true, flipV: true })), tiny, { creatures: catalogue('cross') });
            assert.deepEqual(cellsOf(creaturesIn(world)), ['3,1']);
        }
    });

    it('never uses the hero\'s cell', () => {
        for (const seed of seeds(50)) {
            const world = createWorld(row(seed, variant('rock')), tiny, { creatures: catalogue('start') });
            assert.equal(creaturesIn(world).length, 1);
            assert.notDeepEqual(cellsOf(creaturesIn(world)), cellsOf([world.hero]));
        }
    });

    it('gives creatures that share a tile a cell each, and skips those left without one', () => {
        for (const seed of seeds(50)) {
            const world = createWorld(row(seed, variant('straight')), tiny, { creatures: catalogue('straight', { count: 6 }) });
            assert.deepEqual(creaturesIn(world).map(({ creature }) => creature.type), ['c0', 'c1', 'c2', 'c3']);
            assert.equal(new Set(cellsOf(creaturesIn(world))).size, 4);
        }
    });

    it('skips a spawn on a tile with nowhere to stand, or with only the hero\'s cell', () => {
        for (const tile of ['rock', 'hallway']) {
            const world = createWorld(row('a', variant(tile)), tiny, { creatures: catalogue(tile) });
            assert.deepEqual(world.entities, [world.hero], tile);
        }
        const dungeon = row('a', variant('cross'));
        dungeon.start = { row: 0, col: 1 };
        const world = createWorld(dungeon, tiny, { creatures: catalogue('cross') });
        assert.deepEqual(cellsOf(world.entities), ['2,0']);
        assert.equal(world.entities[0], world.hero);
    });

    it('carries on after a spawn it skips', () => {
        // Six creatures for each four-cell tile, so two are skipped on the first before the second gets its own.
        const dungeon = row('a', variant('straight'), variant('straight'));
        const world = createWorld(dungeon, tiny, { creatures: catalogue('straight', { count: 6 }) });
        const tiles = creaturesIn(world).map(({ x }) => Math.floor(x / tiny.subGrid));
        assert.deepEqual(tiles, [1, 1, 1, 1, 2, 2, 2, 2]);
    });

    it('gives each type and palette a sprite id of its own, never the hero\'s, that goes with its picture', () => {
        // The page loads each creature's picture under its sprite id, so one id must never stand for two pictures.
        const pictures = new Map();
        for (const palette of [1, 2]) {
            const creatures = catalogue('straight', { count: 2, palette });
            const world = createWorld(row('a', variant('straight')), tiny, { creatures });
            assert.equal(creaturesIn(world).length, 2);
            for (const { sprite, creature } of creaturesIn(world)) {
                assert.notEqual(sprite, world.hero.sprite);
                assert.equal(pictures.has(sprite), false, `"${sprite}" is used twice`);
                pictures.set(sprite, spritePath(creatures, creature, 'small'));
            }
        }
        assert.deepEqual([...pictures.values()], ['small/1/C0.png', 'small/1/C1.png', 'small/2/C0.png', 'small/2/C1.png']);
    });

    it('gives each creature numbers of its own', () => {
        const creatures = catalogue('straight');
        const world = createWorld(row('a', variant('straight'), variant('straight')), tiny, { creatures });
        const [first, second] = creaturesIn(world).map(({ creature }) => creature);
        changePool(first, 'health', -7);
        addModifier(first, { id: 'curse', bonuses: { strength: -2 } });
        assert.equal(first.pools.health, 13);
        assert.equal(statTotals(first).strength.total, 3);
        assert.deepEqual(second, spawnCreature(creatures, 'c0'));
        assert.equal(creatures.get('c0').pools.health, 20);
    });

    it('doesn\'t get in the hero\'s way', () => {
        // The start tile leads east from the hero's cell; c0 and c1 fill the only other cells.
        const world = createWorld(row('a', variant('rock')), tiny, { creatures: catalogue('start', { count: 2 }) });
        assert.deepEqual(cellsOf(creaturesIn(world)).sort(), ['1,0', '1,1']);
        assert.equal(moveEntity(world, world.hero, 'e'), true);
        assert.deepEqual(cellsOf([world.hero]), ['1,0']);
    });

    for (const id of SHIPPED) {
        it(`puts every creature that has room on its own tile in ${id} dungeons, the same way every time`, (t) => {
            const tileset = shippedTileset(id);
            const size = tileset.subGrid;
            let placed = 0;
            let unreachable = 0;
            const generate = (seed) => generateDungeon(tileset, { cols: 30, rows: 20, seed });
            t.mock.method(Math, 'random', () => assert.fail('Math.random was used'));
            for (const seed of seeds(10)) {
                const dungeon = generate(seed);
                const before = structuredClone({ ...dungeon });
                const world = createWorld(dungeon, tileset, { creatures: shipped });
                const entities = creaturesIn(world);

                assert.deepEqual({ ...dungeon }, before);
                assert.deepEqual(world.hero, createWorld(generate(seed), tileset).hero);
                assert.deepEqual(world.entities, createWorld(generate(seed), tileset, { creatures: shipped }).entities);
                assert.equal(new Set(cellsOf(world.entities)).size, world.entities.length);
                assert.equal(new Set(world.entities.map((entity) => entity.id)).size, world.entities.length);

                const key = (creature, tileRow, col) => `${creature} on ${tileRow},${col}`;
                const at = entities.map(({ x, y, creature }) => key(creature.type, Math.floor(y / size), Math.floor(x / size)));
                assert.deepEqual(at, rollSpawns(dungeon, shipped, tileset).map((spawn) => key(spawn.creature, spawn.row, spawn.col)));
                for (const { x, y } of entities) {
                    assert.ok(world.walk.isWalkable(x, y));
                    if (!dungeon.isReachable(Math.floor(y / size), Math.floor(x / size))) unreachable++;
                }
                placed += entities.length;
            }
            // No creature has a rule for some of the tile sets.
            assert.equal(placed > 0, [...shipped.values()].some(({ spawn }) => spawn[id]?.chance > 0));
            if (id === 'dundjinni' || id === 'gormenghast') assert.ok(unreachable > 0, 'expected some out of the hero\'s reach');
        });
    }
});
