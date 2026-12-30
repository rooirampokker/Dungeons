import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateDungeon } from '../src/generation/generator.js';
import { entitiesToDraw, entityAt, isSeen } from '../src/world/entities.js';
import { createWorld, moveEntity } from '../src/world/world.js';
import { shippedTileset } from './support.js';

const tileset = shippedTileset('manor');

/** A world with the hero at the front door and a rat `distance` cells south of them, seeing 6 cells. */
function worldWithRat(distance) {
    const world = createWorld(generateDungeon(tileset, { cols: 20, rows: 9, seed: 'fog' }), tileset, { sight: 6 });
    const rat = { id: 'rat', kind: 'creature', sprite: 'rat', x: world.hero.x, y: world.hero.y + distance };
    world.entities.push(rat);
    return { world, hero: world.hero, rat };
}

describe('which entities are seen', () => {
    it('is everyone with the fog off, however far away', () => {
        const { world, hero, rat } = worldWithRat(30);
        assert.ok(isSeen(world, rat, false));
        assert.ok(isSeen(world, hero, false));
    });

    it('is the hero, and creatures in sight, with the fog on', () => {
        for (const [distance, seen] of [[1, true], [5, true], [6, false], [30, false]]) {
            const { world, hero, rat } = worldWithRat(distance);
            assert.equal(isSeen(world, rat, true), seen, `${distance} cells away`);
            assert.ok(isSeen(world, hero, true));
        }
    });

    it('changes as the hero comes and goes, though the place stays explored', () => {
        const { world, hero, rat } = worldWithRat(6);
        assert.equal(isSeen(world, rat, true), false);
        assert.ok(moveEntity(world, hero, 's'));
        assert.equal(isSeen(world, rat, true), true);
        assert.ok(moveEntity(world, hero, 'n'));
        assert.ok(world.fog.isExplored(rat.x, rat.y));
        assert.equal(isSeen(world, rat, true), false);
    });

    it('follows the sight radius', () => {
        const { world, rat } = worldWithRat(8);
        world.fog.setRadius(12);
        assert.equal(isSeen(world, rat, true), true);
        world.fog.setRadius(6);
        assert.equal(isSeen(world, rat, true), false);
    });

    it('can be asked about another cell than the one they are on', () => {
        const { world, rat } = worldWithRat(30);
        assert.equal(isSeen(world, rat, true, { x: world.hero.x, y: world.hero.y + 1 }), true);
        assert.equal(isSeen(world, rat, true, { x: rat.x, y: rat.y }), false);
    });

    it('goes by where they are drawn while they glide', () => {
        const { world, hero, rat } = worldWithRat(30);
        const nearby = (entity) => (entity === rat ? { x: hero.x, y: hero.y + 2 } : entity);
        assert.deepEqual(entitiesToDraw(world, true, nearby), [rat, hero]);
        rat.y = hero.y + 2;
        assert.deepEqual(entitiesToDraw(world, true, () => ({ x: hero.x, y: hero.y + 30 })), [hero]);
    });

    it('is drawn with the hero on top', () => {
        const near = worldWithRat(0);
        assert.deepEqual(entitiesToDraw(near.world, true), [near.rat, near.hero]);
        const far = worldWithRat(30);
        assert.deepEqual(entitiesToDraw(far.world, true), [far.hero]);
        assert.deepEqual(entitiesToDraw(far.world, false), [far.rat, far.hero]);
        assert.deepEqual(far.world.entities, [far.hero, far.rat]);
    });
});

describe('entityAt', () => {
    it('finds who is on a walk cell, if anyone', () => {
        const { world, hero, rat } = worldWithRat(3);
        assert.equal(entityAt(world, hero.x, hero.y), hero);
        assert.equal(entityAt(world, rat.x, rat.y), rat);
        assert.equal(entityAt(world, rat.x, rat.y + 1), undefined);
    });
});
