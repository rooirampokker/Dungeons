import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { POOLS, STATS, addModifier, changePool, removeModifier, setBase, statTotals } from '../src/character/stats.js';
import { createCreatureCatalogue, spawnCreature, spritePath } from '../src/creatures/creatures.js';
import { findSpawnProblems, rollSpawns } from '../src/creatures/spawns.js';
import { generateDungeon } from '../src/generation/generator.js';
import { createTileset } from '../src/tileset/tileset.js';
import { PUBLIC_DIR, SHIPPED, shippedTileset, tinyTilesetData } from './support.js';

const shippedData = () => JSON.parse(readFileSync(new URL('../src/data/creatures.json', import.meta.url), 'utf8'));

/** A small creature list of the tests' own, so tuning the shipped numbers never breaks a test. */
function data(creatures = [
    { id: 'zombie', name: 'Zombie', sprite: 'Zombie.png', pools: { health: 30 }, stats: { strength: 7 } },
    { id: 'lich', name: 'Lich', sprite: 'Lich.png', palette: 2, pools: { mana: 60 }, stats: { intelligence: 12 } },
]) {
    return {
        sprites: { path: 'creatures/{size}/Pallete {palette}/{file}', sizes: ['small', 'large'], palettes: 3 },
        defaults: { pools: { health: 20, mana: 0 }, stats: { strength: 5, speed: 4 } },
        creatures,
    };
}

const catalogue = () => createCreatureCatalogue(data());

/** One creature, "imp", with these spawn rules. */
const imp = (spawn) => ({ id: 'imp', name: 'Imp', sprite: 'Imp.png', spawn });

/** The message of the error `action` throws. */
function messageOf(action) {
    try {
        action();
    } catch (error) {
        return error.message;
    }
    return assert.fail('nothing was thrown');
}

describe('the creature catalogue', () => {
    it('fills in what a creature leaves out from the defaults, and anything they leave out with 0', () => {
        const zombie = catalogue().get('zombie');
        assert.deepEqual(zombie.pools, { health: 30, mana: 0 });
        assert.deepEqual(zombie.stats, { strength: 7, dexterity: 0, intelligence: 0, speed: 4, initiative: 0, armour: 0 });
        assert.equal(zombie.palette, 1);
        assert.equal(catalogue().get('lich').palette, 2);
    });

    it('can\'t be changed, nor changed through the data it was made from', () => {
        const source = data([{ ...imp({ tiny: { tile: 'corner', chance: 10 } }), stats: { strength: 1 } }]);
        const creatures = createCreatureCatalogue(source);
        source.creatures[0].stats.strength = 99;
        source.creatures[0].spawn.tiny.chance = 99;
        source.sprites.sizes.push('huge');
        const definition = creatures.get('imp');
        assert.equal(definition.stats.strength, 1);
        assert.equal(definition.spawn.tiny.chance, 10);
        assert.deepEqual(creatures.sprites.sizes, ['small', 'large']);
        for (const part of [definition, definition.pools, definition.stats, definition.spawn, definition.spawn.tiny]) {
            assert.ok(Object.isFrozen(part));
        }
    });

    it('reports every mistake at once, each naming its entry', () => {
        const message = messageOf(() => createCreatureCatalogue(data([
            { id: 'a', name: 'A', sprite: 'A.png', stats: { luck: 1 }, pools: { stamina: 2 } },
            { id: 'a', name: 'A again', sprite: 'A.png' },
            { id: 'b', name: 'B' },
            { id: 'c', name: 'C', sprite: 'C.png', palette: 4, stats: { strength: 'big' }, pools: { health: -1 } },
            { id: 'd', name: 'D', sprite: 'D.png', stat: { strength: 1 } },
            { id: 'e', name: 'E', sprite: 'E.png', stats: 5 },
            { name: 'No id', sprite: 'F.png' },
            null,
        ])));
        for (const problem of [
            /creature "a": no stat called "luck"/,
            /creature "a": no pool called "stamina"/,
            /creature "a": duplicate id/,
            /creature "b": needs an id, a name and a sprite/,
            /creature "c": palette 4 /,
            /creature "c": strength must be a number/,
            /creature "c": health must be 0 or more/,
            /creature "d": no such field as "stat"/,
            /creature "e": stats must be an object/,
            /creature number 7: needs an id, a name and a sprite/,
            /creature number 8: must be an object/,
        ]) assert.match(message, problem);
    });

    it('reports mistakes in the defaults and the sprite settings', () => {
        const message = messageOf(() => createCreatureCatalogue({
            sprites: { path: 'creatures/{sise}/{file}', sizes: [], palettes: 0 },
            defaults: { stats: { luck: 1 } },
            creatures: [],
        }));
        assert.match(message, /sprites: .*"\{sise\}"/);
        assert.match(message, /sprites: sizes/);
        assert.match(message, /sprites: palettes/);
        assert.match(message, /defaults: no stat called "luck"/);
        assert.match(messageOf(() => createCreatureCatalogue({})), /sprites[^]*creatures must be a list/);
    });

    it('refuses a misspelt block, but does without defaults', () => {
        const { defaults, ...rest } = data();
        assert.match(messageOf(() => createCreatureCatalogue({ ...rest, default: defaults })), /no such field as "default"/);
        assert.match(messageOf(() => createCreatureCatalogue({ ...rest, defaults: { ...defaults, stat: {} } })), /defaults: no such field as "stat"/);
        const sprites = { ...rest.sprites, pallettes: 3 };
        assert.match(messageOf(() => createCreatureCatalogue({ ...rest, sprites })), /sprites: no such field as "pallettes"/);
        for (const wrong of [null, 5, []]) {
            assert.throws(() => createCreatureCatalogue({ ...rest, defaults: wrong }), /defaults: must be an object/);
            assert.throws(() => createCreatureCatalogue({ ...rest, sprites: wrong }), /sprites: must be an object/);
        }
        assert.deepEqual(createCreatureCatalogue(rest).get('zombie').pools, { health: 30, mana: 0 });
    });

    it('refuses anything but text for an id, name, sprite, tile or size', () => {
        const message = messageOf(() => createCreatureCatalogue(data([
            { id: 'a', name: ['Y'], sprite: 7 },
            { id: 5, name: 'B', sprite: 'B.png' },
            { id: 'c', sprite: 'C.png' },
            { id: 'd', name: '', sprite: 'D.png' },
            imp({ tiny: { tile: ['corner'], chance: 5 } }),
        ])));
        for (const problem of [
            /creature "a": name must be text/,
            /creature "a": sprite must be text/,
            /creature "5": id must be text/,
            /creature "c": needs an id, a name and a sprite/,
            /creature "d": needs an id, a name and a sprite/,
            /creature "imp": the spawn rule for "tiny" tile must be text/,
        ]) assert.match(message, problem);
        for (const sizes of [['small', 5], ['small', ''], 'small']) {
            const source = data();
            source.sprites.sizes = sizes;
            assert.throws(() => createCreatureCatalogue(source), /sprites: sizes must be a list of names/);
        }
    });

    it('refuses data that is not an object with its own message', () => {
        for (const wrong of [null, undefined, 5, []]) {
            assert.throws(() => createCreatureCatalogue(wrong), /^Error: The creature list is invalid:\n {2}it must be an object/);
        }
    });

    it('refuses spawn rules that are not an object, and misspelt fields in one', () => {
        const attempt = (spawn) => () => createCreatureCatalogue(data([imp(spawn)]));
        for (const wrong of [null, 5, []]) assert.throws(attempt(wrong), /creature "imp": spawn must be an object/);
        assert.throws(attempt({ tiny: { tile: 'corner', chance: 5, chanse: 50 } }), /creature "imp": .*"tiny" has no such field as "chanse"/);
    });

    it('refuses a chance outside 0 to 100, and a rule without a tile', () => {
        const attempt = (rule) => () => createCreatureCatalogue(data([imp({ tiny: rule })]));
        for (const chance of [-1, 100.5, '50', null, undefined]) {
            assert.throws(attempt({ tile: 'corner', chance }), /creature "imp": .*"tiny".* chance must be a number from 0 to 100/);
        }
        assert.throws(attempt({ chance: 50 }), /creature "imp": .*"tiny".* needs a tile/);
        assert.throws(attempt(50), /creature "imp": .*"tiny".* must be an object/);
        for (const chance of [0, 0.5, 100]) assert.doesNotThrow(attempt({ tile: 'corner', chance }));
    });

    it('gives the picture for a size and palette, from the pattern in the data', () => {
        const creatures = catalogue();
        const lich = creatures.get('lich');
        assert.equal(spritePath(creatures, lich, 'small'), 'creatures/small/Pallete 2/Lich.png');
        assert.equal(spritePath(creatures, lich, 'large', 3), 'creatures/large/Pallete 3/Lich.png');
        assert.equal(spritePath(creatures, spawnCreature(creatures, 'zombie', { palette: 3 }), 'small'), 'creatures/small/Pallete 3/Zombie.png');
        assert.throws(() => spritePath(creatures, lich, 'huge'), /"huge"/);
        assert.throws(() => spritePath(creatures, lich, 'small', 9), /palette 9/);

        const renamed = data();
        renamed.sprites.path = 'monsters/{file}/{palette}-{size}';
        const other = createCreatureCatalogue(renamed);
        assert.equal(spritePath(other, other.get('lich'), 'small'), 'monsters/Lich.png/2-small');
    });
});

describe('a spawned creature', () => {
    it('starts from the defaults with every pool full', () => {
        assert.deepEqual(spawnCreature(catalogue(), 'zombie'), {
            type: 'zombie',
            name: 'Zombie',
            palette: 1,
            sprite: 'Zombie.png',
            base: { health: 30, mana: 0, strength: 7, dexterity: 0, intelligence: 0, speed: 4, initiative: 0, armour: 0 },
            pools: { health: 30, mana: 0 },
            modifiers: [],
        });
    });

    it('can be given its own name, palette, pools and stats', () => {
        const brute = spawnCreature(catalogue(), 'zombie', { name: 'Brute', palette: 3, pools: { health: 80 }, stats: { strength: 9 } });
        assert.equal(brute.name, 'Brute');
        assert.equal(brute.palette, 3);
        assert.equal(brute.pools.health, 80);
        assert.deepEqual(statTotals(brute).strength, { base: 9, bonus: 0, total: 9 });
        assert.equal(statTotals(brute).speed.total, 4);
    });

    it('has the same numbers whatever its palette', () => {
        const { palette: one, ...plain } = spawnCreature(catalogue(), 'zombie');
        const { palette: three, ...recoloured } = spawnCreature(catalogue(), 'zombie', { palette: 3 });
        assert.deepEqual([one, three], [1, 3]);
        assert.deepEqual(recoloured, plain);
    });

    it('is refused when anything asked for does not exist, naming it', () => {
        const attempt = (id, overrides) => () => spawnCreature(catalogue(), id, overrides);
        assert.throws(attempt('dragon'), /no creature called "dragon"/);
        assert.throws(attempt('zombie', { stats: { luck: 1 } }), /"zombie": no stat called "luck"/);
        assert.throws(attempt('zombie', { pools: { strength: 1 } }), /"zombie": no pool called "strength"/);
        assert.throws(attempt('zombie', { palette: 4 }), /"zombie": palette 4 /);
        assert.throws(attempt('zombie', { stats: { strength: NaN } }), /"zombie": strength must be a number/);
        assert.throws(attempt('zombie', { strength: 9 }), /"zombie": no such field as "strength"/);
    });

    it('is refused a name that is not text, and takes null for no overrides', () => {
        for (const name of ['', {}, 5, null]) {
            assert.throws(() => spawnCreature(catalogue(), 'zombie', { name }), /"zombie": name must be text/);
        }
        assert.throws(() => spawnCreature(catalogue(), 'zombie', 5), /"zombie": overrides must be an object/);
        assert.deepEqual(spawnCreature(catalogue(), 'zombie', null), spawnCreature(catalogue(), 'zombie'));
    });

    it('is independent of every other creature and of the catalogue', () => {
        const creatures = catalogue();
        const overrides = { stats: { strength: 9 }, pools: { health: 40 } };
        const aura = { id: 'aura', bonuses: { strength: 2 } };
        const changed = spawnCreature(creatures, 'zombie', overrides);
        const twin = spawnCreature(creatures, 'zombie', overrides);
        const untouched = structuredClone(twin);
        const definition = structuredClone(creatures.get('zombie'));

        setBase(changed, 'strength', 1);
        setBase(changed, 'health', 5);
        changePool(changed, 'health', -3);
        addModifier(changed, aura);
        changed.modifiers[0].bonuses.strength = 50;

        assert.deepEqual(twin, untouched);
        assert.deepEqual(creatures.get('zombie'), definition);
        assert.deepEqual(spawnCreature(creatures, 'zombie', overrides), untouched);
        assert.deepEqual(overrides, { stats: { strength: 9 }, pools: { health: 40 } });
        assert.deepEqual(aura, { id: 'aura', bonuses: { strength: 2 } });
    });

    it('takes hits and modifiers with the same calls as the hero', () => {
        const zombie = spawnCreature(catalogue(), 'zombie');
        assert.equal(changePool(zombie, 'health', -7), 23);
        addModifier(zombie, { id: 'lich-aura', bonuses: { strength: 2 } });
        assert.deepEqual(statTotals(zombie).strength, { base: 7, bonus: 2, total: 9 });
        assert.equal(removeModifier(zombie, 'lich-aura'), true);
        assert.deepEqual(statTotals(zombie).strength, { base: 7, bonus: 0, total: 7 });
    });

    it('is never healthier for having had its maximum changed and put back', () => {
        for (const [left, bonus, after] of [[1, -80, 0], [0, -10, 0], [5, -10, 5], [5, 10, 5], [30, -10, 20]]) {
            const zombie = spawnCreature(catalogue(), 'zombie');
            zombie.pools.health = left;
            addModifier(zombie, { id: 'spell', bonuses: { health: bonus } });
            removeModifier(zombie, 'spell');
            assert.equal(zombie.pools.health, after, `${left} health, ${bonus}`);
        }
        for (const value of [10, 50]) {
            const zombie = spawnCreature(catalogue(), 'zombie');
            zombie.pools.health = 5;
            setBase(zombie, 'health', value);
            setBase(zombie, 'health', 30);
            assert.equal(zombie.pools.health, 5, `set to ${value}`);
        }
    });
});

describe('spawn rules', () => {
    const tiny = createTileset(tinyTilesetData());
    const dungeonFor = (seed) => generateDungeon(tiny, { cols: 12, rows: 10, seed, rooms: { enabled: false } });
    const roll = (dungeon, ...creatures) => rollSpawns(dungeon, createCreatureCatalogue(data(creatures)), tiny);
    const at = (chance, id = 'imp') => ({ ...imp({ tiny: { tile: 'corner', chance } }), id });
    const corners = (dungeon) => [...dungeon].filter((cell) => cell.tile.id === 'corner');

    it('at 100 always spawn, once for every placement of the tile, mirrored or not', () => {
        let mirrored = 0;
        for (let seed = 0; seed < 30; seed++) {
            const dungeon = dungeonFor(seed);
            const cells = corners(dungeon);
            assert.ok(cells.length > 1);
            mirrored += new Set(cells.map((cell) => cell.exits)).size > 1 ? 1 : 0;
            assert.deepEqual(roll(dungeon, at(100)), cells.map(({ row, col }) => ({ creature: 'imp', row, col })));
        }
        assert.ok(mirrored > 0);
    });

    it('at 0 never spawn', () => {
        for (let seed = 0; seed < 30; seed++) assert.deepEqual(roll(dungeonFor(seed), at(0)), []);
    });

    it('in between spawn about as often as they say', () => {
        let placed = 0;
        let spawned = 0;
        for (let seed = 0; seed < 200; seed++) {
            const dungeon = dungeonFor(seed);
            placed += corners(dungeon).length;
            spawned += roll(dungeon, at(25)).length;
        }
        assert.ok(placed > 2000, `${placed} placed`);
        assert.ok(Math.abs(spawned / placed - 0.25) < 0.04, `${spawned} of ${placed}`);
    });

    it('never apply in a tile set the creature has no rule for', () => {
        const dungeon = dungeonFor('here');
        assert.deepEqual(roll(dungeon, imp(undefined), { ...imp({ manor: { tile: 'corner', chance: 100 } }), id: 'imp2' }), []);
    });

    it('give the same result every time for the same seed, and leave the dungeon alone', (t) => {
        const dungeon = dungeonFor('again');
        const before = structuredClone({ ...dungeon });
        t.mock.method(Math, 'random', () => assert.fail('Math.random was used'));
        const first = roll(dungeon, at(50));
        assert.ok(first.length > 0 && first.length < corners(dungeon).length);
        assert.deepEqual(roll(dungeon, at(50)), first);
        assert.deepEqual(roll(dungeonFor('again'), at(50)), first);
        assert.deepEqual({ ...dungeon }, before);
        assert.notDeepEqual(roll(dungeonFor('another'), at(50)), first);
    });

    /** Twenty rows and columns of the one tile, so that only the seed and the place can make a difference. */
    const square = (seed) => Object.assign(
        Array.from({ length: 400 }, (_, i) => ({ row: Math.floor(i / 20), col: i % 20, tile: { id: 'corner' } })), { seed },
    );

    it('depend on the seed, not only on where the tile is', () => {
        assert.notDeepEqual(roll(square('one'), at(50)), roll(square('two'), at(50)));
    });

    for (const line of ['row', 'col']) {
        it(`roll separately for each tile along a ${line}`, () => {
            const spawns = roll(square('one'), at(50));
            for (let i = 0; i < 20; i++) {
                const count = spawns.filter((spawn) => spawn[line] === i).length;
                assert.ok(count > 0 && count < 20, `${line} ${i}: ${count} of 20`);
            }
        });
    }

    it('roll separately for each creature, so changing one never moves another', () => {
        const dungeon = dungeonFor('apart');
        const imps = (spawns) => spawns.filter((spawn) => spawn.creature === 'imp');
        const alone = roll(dungeon, at(50));
        const together = roll(dungeon, at(50, 'ogre'), at(50));
        assert.deepEqual(imps(together), alone);
        assert.notDeepEqual(together.filter((s) => s.creature === 'ogre').map((s) => [s.row, s.col]), alone.map((s) => [s.row, s.col]));
    });

    it('only gain spawns when the chance is raised', () => {
        const dungeon = dungeonFor('more');
        let fewer = [];
        for (let chance = 0; chance <= 100; chance += 10) {
            const keys = roll(dungeon, at(chance)).map((spawn) => `${spawn.row},${spawn.col}`);
            assert.ok(fewer.every((key) => keys.includes(key)), `${chance}%`);
            fewer = keys;
        }
    });

    it('that name a missing tile set or tile are all reported', () => {
        const creatures = createCreatureCatalogue(data([
            imp({ tiny: { tile: 'corner', chance: 5 } }),
            { ...imp({ tiny: { tile: 'cornr', chance: 0 }, tinny: { tile: 'corner', chance: 5 } }), id: 'ogre' },
        ]));
        const problems = findSpawnProblems(creatures, [tiny]);
        assert.equal(problems.length, 2);
        assert.match(problems[0], /creature "ogre".*"tiny".*"cornr"/);
        assert.match(problems[1], /creature "ogre".*"tinny"/);
    });
});

describe('the shipped creatures', () => {
    it('load without errors, with a number for every pool and stat', () => {
        const creatures = createCreatureCatalogue(shippedData());
        assert.ok(creatures.size > 0);
        for (const id of creatures.keys()) {
            const totals = statTotals(spawnCreature(creatures, id));
            for (const { id: stat } of [...POOLS, ...STATS]) assert.ok(Number.isFinite(totals[stat].total), `${id}: ${stat}`);
        }
    });

    it('have a picture for every size and palette', () => {
        const creatures = createCreatureCatalogue(shippedData());
        const { sizes, palettes } = creatures.sprites;
        for (const definition of creatures.values()) {
            for (const size of sizes) {
                for (let palette = 1; palette <= palettes; palette++) {
                    // Looked up in the folder's listing, since Windows would find a file whose capitals are wrong.
                    const path = spritePath(creatures, definition, size, palette);
                    const slash = path.lastIndexOf('/');
                    assert.ok(readdirSync(new URL(path.slice(0, slash), PUBLIC_DIR)).includes(path.slice(slash + 1)), path);
                }
            }
        }
    });

    it('spawn only on tiles that exist', () => {
        assert.deepEqual(findSpawnProblems(createCreatureCatalogue(shippedData()), SHIPPED.map(shippedTileset)), []);
    });
});
