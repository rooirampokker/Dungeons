import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createCharacter, equip, unequip } from '../src/character/character.js';
import { createItemCatalogue } from '../src/character/items.js';
import { addModifier, setBase } from '../src/character/stats.js';
import { DIRECTIONS, STEP, toMask } from '../src/core/directions.js';
import { createCreatureCatalogue, spawnCreature } from '../src/creatures/creatures.js';
import { Dungeon } from '../src/generation/dungeon.js';
import { generateDungeon } from '../src/generation/generator.js';
import { WALKABLE, createTileset } from '../src/tileset/tileset.js';
import { endTurn, initiativeOf, speedOf, stepHero } from '../src/world/turns.js';
import { createWorld, moveEntity } from '../src/world/world.js';
import { SHIPPED, shippedTileset, tinyTilesetData } from './support.js';

const json = (file) => JSON.parse(readFileSync(new URL(`../src/data/${file}`, import.meta.url), 'utf8'));
const shipped = createCreatureCatalogue(json('creatures.json'));

const tiny = createTileset(tinyTilesetData());
const startTile = tiny.variants('start')[0];
const OPEN = WALKABLE | toMask(DIRECTIONS);

const imps = createCreatureCatalogue({
    sprites: { path: '{file}', sizes: ['small'], palettes: 1 },
    defaults: { stats: { speed: 1 } },
    creatures: [{ id: 'imp', name: 'Imp', sprite: 'Imp.png' }],
});

/** A hero with these stats, carrying a pair of boots worth 1 speed. */
function character(stats) {
    const items = createItemCatalogue([{ id: 'boots', name: 'Boots', type: 'feet', bonuses: { speed: 1 } }]);
    return createCharacter({ name: 'Test', pools: {}, stats, inventorySize: 2, inventory: ['boots'] }, items);
}

/**
 * A world drawn as text: '#' is rock, '.' floor open in all eight directions, '@' the hero, and any other letter a
 * creature called that. Creatures are placed in reading order, with the stats given for their letter.
 */
function arena(map, { stats = {}, hero, seed = 'arena' } = {}) {
    const size = Math.ceil(Math.max(map.length, map[0].length) / tiny.subGrid);
    const dungeon = new Dungeon(size, size);
    for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) dungeon.place(row, col, startTile);
    dungeon.start = { row: 0, col: 0 };
    dungeon.seed = seed;
    const world = createWorld(dungeon, tiny, { character: hero });
    world.walk.cells.fill(0);
    map.forEach((line, y) => [...line].forEach((mark, x) => {
        if (mark === '#') return;
        world.walk.cells[y * world.walk.width + x] = OPEN;
        if (mark === '@') Object.assign(world.hero, { x, y });
        else if (mark !== '.') {
            const creature = spawnCreature(imps, 'imp', { stats: stats[mark] ?? {} });
            world.entities.push({ id: mark, kind: 'creature', sprite: 'imp', x, y, creature });
        }
    }));
    world.fog.look(world.hero.x, world.hero.y);
    return world;
}

const find = (world, id) => world.entities.find((entity) => entity.id === id);
const at = ({ x, y }) => `${x},${y}`;
const ids = (moves) => moves.map(({ entity }) => entity.id);
const cells = (world) => world.entities.map(at);

describe('an entity\'s speed and initiative', () => {
    it('are the totals of the creature or the hero\'s character', () => {
        const world = arena(['@a'], { hero: character({ speed: 1, initiative: 5 }), stats: { a: { speed: 2, initiative: 7 } } });
        const imp = find(world, 'a');
        assert.deepEqual([speedOf(world.hero), initiativeOf(world.hero)], [1, 5]);
        assert.deepEqual([speedOf(imp), initiativeOf(imp)], [2, 7]);
        equip(world.hero.character, 0);
        addModifier(imp.creature, { id: 'curse', bonuses: { speed: -1, initiative: -4 } });
        assert.equal(speedOf(world.hero), 2);
        assert.deepEqual([speedOf(imp), initiativeOf(imp)], [1, 3]);
    });

    it('are one step and no initiative for someone without numbers', () => {
        const world = arena(['@.']);
        assert.deepEqual([speedOf(world.hero), initiativeOf(world.hero)], [1, 0]);
    });

    it('count whole steps only, and never less than none', () => {
        const world = arena(['@a'], { stats: { a: { speed: 1.9 } } });
        const imp = find(world, 'a');
        assert.equal(speedOf(imp), 1);
        setBase(imp.creature, 'speed', -3);
        assert.equal(speedOf(imp), 0);
    });
});

describe('the hero\'s turn', () => {
    it('is one step at speed 1, and then every creature moves', () => {
        const world = arena(['@....', '.....', '..a.b'], { hero: character({ speed: 1 }) });
        const moves = stepHero(world, 'e');
        assert.deepEqual(ids(moves), ['hero', 'a', 'b']);
        assert.deepEqual([moves[0].from, moves[0].to], [{ x: 0, y: 0 }, { x: 1, y: 0 }]);
        assert.equal(at(world.hero), '1,0');
    });

    it('is as many steps as their speed with what they wear', () => {
        const world = arena(['@.....', '......', '.....a'], { hero: character({ speed: 1 }) });
        equip(world.hero.character, 0);
        for (let round = 0; round < 2; round++) {
            assert.deepEqual(ids(stepHero(world, 'e')), ['hero']);
            assert.deepEqual(ids(stepHero(world, 'e')), ['hero', 'a']);
        }
    });

    it('goes on after a bump into a wall or a creature, which uses no step and moves nobody', () => {
        const world = arena(['@a.', '#..'], { hero: character({ speed: 1 }) });
        const before = structuredClone(world.entities);
        for (const direction of ['e', 's', 'n']) assert.deepEqual(stepHero(world, direction), []);
        assert.deepEqual(world.entities, before);
        assert.deepEqual(world.turn, { round: 1, steps: 0 });
    });

    it('ends at once by waiting, whatever steps were left', () => {
        const world = arena(['@....', '....a'], { hero: character({ speed: 3 }) });
        stepHero(world, 'e');
        assert.deepEqual(ids(endTurn(world)), ['a']);
        assert.equal(at(world.hero), '1,0');
        assert.deepEqual(ids(stepHero(world, 'e')), ['hero']);
        assert.deepEqual(ids(stepHero(world, 'w')), ['hero']);
        assert.deepEqual(ids(stepHero(world, 'e')), ['hero', 'a']);
    });

    it('can end though the hero is boxed in', () => {
        const world = arena(['@a..', 'bc..']);
        for (const direction of DIRECTIONS) assert.deepEqual(stepHero(world, direction), []);
        assert.ok(endTurn(world).length > 0);
    });

    it('has no steps in it at speed 0, only waiting', () => {
        const world = arena(['@....', '....a'], { hero: character({ speed: 0 }) });
        assert.deepEqual(stepHero(world, 'e'), []);
        assert.deepEqual(ids(endTurn(world)), ['a']);
    });

    it('goes by the speed they have now when it changes halfway', () => {
        const world = arena(['@......', '.......', '......a'], { hero: character({ speed: 1 }) });
        const { character: sheet } = world.hero;
        equip(sheet, 0);
        assert.deepEqual(ids(stepHero(world, 'e')), ['hero']);
        unequip(sheet, 'feet');
        // Without the boots that step was the whole turn, so the creature moves before the hero's next one.
        assert.deepEqual(stepHero(world, 'n'), []);
        assert.deepEqual(ids(stepHero(world, 'e')), ['a', 'hero', 'a']);
        assert.equal(at(world.hero), '2,0');
    });
});

describe('the creatures\' turns', () => {
    const open = (marks) => [`@.${marks}`, ...Array(marks.length).fill('.'.repeat(marks.length + 2))];

    it('go by initiative, highest first, and by placement when it is the same', () => {
        const world = arena(open('abcde'), {
            stats: { a: { initiative: 2 }, b: { initiative: 9 }, c: { initiative: 2 }, d: { initiative: 5 }, e: { initiative: 9 } },
        });
        assert.deepEqual(ids(endTurn(world)), ['b', 'e', 'd', 'a', 'c']);
        assert.deepEqual(world.entities.map(({ id }) => id), ['hero', 'a', 'b', 'c', 'd', 'e']);
    });

    it('go by the initiative each has at the time, modifiers included', () => {
        const world = arena(open('ab'), { stats: { a: { initiative: 2 }, b: { initiative: 3 } } });
        assert.deepEqual(ids(endTurn(world)), ['b', 'a']);
        addModifier(find(world, 'a').creature, { id: 'aura', bonuses: { initiative: 5 } });
        assert.deepEqual(ids(endTurn(world)), ['a', 'b']);
    });

    it('are as many steps as their speed, each a move of its own to a cell next door', () => {
        const world = arena(open('abc'), { stats: { a: { speed: 3, initiative: 2 }, b: { speed: 0 } } });
        addModifier(find(world, 'c').creature, { id: 'haste', bonuses: { speed: 1 } });
        const moves = endTurn(world);
        assert.deepEqual(ids(moves), ['a', 'a', 'a', 'c', 'c']);
        for (const { from, to } of moves) assert.equal(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)), 1);
        assert.deepEqual(moves[1].from, moves[0].to);
        assert.deepEqual(moves[2].from, moves[1].to);
        assert.equal(at(moves[2].to), at(find(world, 'a')));
    });

    it('take each direction that is free about equally often, and no other', () => {
        // North is rock, east the hero, south-west another creature; that leaves five.
        const counts = {};
        const rounds = 5000;
        const world = arena(['.#.', '.a@', 'b..'], { stats: { b: { speed: 0 } } });
        const imp = find(world, 'a');
        for (let i = 0; i < rounds; i++) {
            Object.assign(imp, { x: 1, y: 1 });
            const [{ from, to }] = endTurn(world);
            const direction = DIRECTIONS.find((d) => STEP[d].dx === to.x - from.x && STEP[d].dy === to.y - from.y);
            counts[direction] = (counts[direction] ?? 0) + 1;
        }
        assert.deepEqual(Object.keys(counts).sort(), ['ne', 'nw', 's', 'se', 'w']);
        for (const count of Object.values(counts)) assert.ok(Math.abs(count / rounds - 0.2) < 0.03, JSON.stringify(counts));
    });

    it('go only where the walk grid lets them', () => {
        const world = arena(['a..', '...', '..@']);
        world.walk.cells[0] = WALKABLE | toMask(['e']);
        assert.equal(at(endTurn(world)[0].to), '1,0');
    });

    it('are spent standing still when there is nowhere to go', () => {
        const world = arena(['a#@', '##.'], { stats: { a: { speed: 2 } } });
        assert.deepEqual(endTurn(world), []);
        assert.equal(at(find(world, 'a')), '0,0');
        assert.deepEqual(ids(stepHero(world, 's')), ['hero']);
    });

    it('see the cells as those before them left them', () => {
        // Only a can move at first, and only by its doing so can b.
        const world = arena(['@ba.', '####'], { stats: { a: { initiative: 2 }, b: { initiative: 1 } } });
        assert.deepEqual(endTurn(world).map(({ entity, to }) => `${entity.id} ${at(to)}`), ['a 3,0', 'b 2,0']);
        // The other way round b is still shut in when its turn comes.
        const other = arena(['@ba.', '####'], { stats: { a: { initiative: 1 }, b: { initiative: 2 } } });
        assert.deepEqual(endTurn(other).map(({ entity, to }) => `${entity.id} ${at(to)}`), ['a 3,0']);
    });

    it('do not depend on how many dice another creature has thrown', () => {
        const path = (speed) => {
            const world = arena(['@#.....', '.#.....', '.######', '...#...', '.b.#.a.', '...#...'], { stats: { b: { speed } } });
            return Array.from({ length: 20 }, () => endTurn(world).filter(({ entity }) => entity.id === 'a').map(({ to }) => at(to)));
        };
        assert.ok(path(1).every((steps) => steps.length === 1));
        assert.deepEqual(path(1), path(4));
    });

    it('differ from creature to creature', () => {
        // Both have all eight directions free every time, so only the dice can tell them apart.
        const world = arena(['@......', '.......', '.......', '.a...b.', '.......']);
        const [a, b] = ['a', 'b'].map((id) => find(world, id));
        let alike = 0;
        for (let round = 0; round < 200; round++) {
            Object.assign(a, { x: 1, y: 3 });
            Object.assign(b, { x: 5, y: 3 });
            const [first, second] = endTurn(world);
            if (first.to.x - 1 === second.to.x - 5 && first.to.y === second.to.y) alike++;
        }
        assert.ok(alike < 60, `${alike} of 200 rounds alike`); // one in eight by chance
    });

    it('differ from seed to seed', () => {
        const map = ['@......', '.......', '...a...', '.......', '.......'];
        const ends = Array.from({ length: 50 }, (_, i) => at(endTurn(arena(map, { seed: `s${i}` }))[0].to));
        assert.equal(new Set(ends).size, 8);
    });
});

describe('rounds in shipped dungeons', () => {
    for (const id of SHIPPED) {
        it(`never put two on a ${id} cell or anyone in a wall, and are the same every time`, (t) => {
            const tileset = shippedTileset(id);
            const play = (seed) => {
                const hero = createCharacter(json('character.json'), createItemCatalogue(json('items.json')));
                const world = createWorld(generateDungeon(tileset, { cols: 20, rows: 12, seed }), tileset, { creatures: shipped, character: hero });
                const { length } = world.entities;
                const rounds = world.turn.round;
                const log = [cells(world)];
                for (let turn = 0; turn < 60; turn++) {
                    // Any fixed sequence of keys will do; some of these bump.
                    const direction = DIRECTIONS[(turn * 5 + (turn >> 3)) % 8];
                    const moves = turn % 7 ? stepHero(world, direction) : endTurn(world);
                    for (const { entity, from, to } of moves) {
                        assert.notEqual(at(from), at(to));
                        log.push(`${entity.id} ${at(from)} ${at(to)}`);
                    }
                    assert.equal(new Set(cells(world)).size, length);
                    for (const { x, y } of world.entities) assert.ok(world.walk.isWalkable(x, y));
                }
                assert.ok(world.turn.round > rounds + 8);
                if (length > 1) assert.ok(log.some((line) => line.includes('/')), 'expected a creature to move');
                return log;
            };
            t.mock.method(Math, 'random', () => assert.fail('Math.random was used'));
            for (let i = 0; i < 5; i++) assert.deepEqual(play(`round-${i}`), play(`round-${i}`));
        });
    }
});

describe('bodies', () => {
    it('block a move, the hero\'s and a creature\'s alike', () => {
        const world = arena(['@a.']);
        assert.equal(moveEntity(world, world.hero, 'e'), false);
        assert.equal(moveEntity(world, find(world, 'a'), 'w'), false);
        assert.equal(moveEntity(world, find(world, 'a'), 'e'), true);
        assert.equal(moveEntity(world, world.hero, 'e'), true);
    });
});

describe('the shipped numbers for turns', () => {
    it('give everyone one step, and each creature its place in the order', () => {
        const initiative = {
            ghost: 9, wendigo: 9, banshee: 8, vampire: 8, ghoul: 7, skeleton: 5, lich: 4, monster: 4, 'cursed-armour': 3, zombie: 2,
        };
        assert.deepEqual(Object.fromEntries([...shipped.values()].map(({ id, stats }) => [id, stats.initiative])), initiative);
        for (const { stats } of shipped.values()) assert.equal(stats.speed, 1);
        const items = createItemCatalogue(json('items.json'));
        const hero = createCharacter(json('character.json'), items);
        assert.deepEqual([hero.base.speed, hero.base.initiative], [1, 5]);
        assert.deepEqual(items.get('boots-of-haste').bonuses, { speed: 1 });
        assert.deepEqual(items.get('wooden-shield').bonuses, { armour: 2 });
    });
});
