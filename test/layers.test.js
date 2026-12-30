import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateDungeon } from '../src/generation/generator.js';
import { drawEntities, isWatched } from '../src/render/layers.js';
import { createWorld } from '../src/world/world.js';
import { shippedTileset } from './support.js';

const CELL = 10;

/** The ids of the sprites drawEntities paints, bottom to top, using a stand-in for the canvas. */
function drawn(world, fog, overrides = {}) {
    const painted = [];
    const image = (id) => ({ id, naturalWidth: 32, naturalHeight: 32 });
    const ctx = { drawImage: ({ id }) => painted.push(id) };
    const view = {
        cellSize: CELL,
        rect: (x, y, width, height) => ({ x, y, width, height }),
        entityPosition: ({ x, y }) => ({ x, y }),
        ...overrides,
    };
    const sprites = new Map(world.entities.map(({ sprite }) => [sprite, image(sprite)]));
    drawEntities(ctx, view, { world, sprites, fog });
    return painted;
}

describe('drawing entities', () => {
    const tileset = shippedTileset('manor');
    const world = createWorld(generateDungeon(tileset, { cols: 20, rows: 9, seed: 'fog' }), tileset, { sight: 6 });
    const { hero, fog } = world;
    for (const [sprite, distance] of [['near', 2], ['explored', 9], ['far', 30]]) {
        world.entities.push({ id: sprite, kind: 'creature', sprite, x: hero.x, y: hero.y + distance });
    }
    // The hero has been far enough in to have seen 'explored', and come back.
    fog.look(hero.x, hero.y + 6);
    fog.look(hero.x, hero.y);

    it('leaves out creatures the hero can\'t see now while the fog is on, even where they have explored', () => {
        assert.ok(fog.isExplored(hero.x, hero.y + 9));
        assert.deepEqual(drawn(world, true), ['near', 'hero']);
    });

    it('draws everyone while the fog is off', () => {
        assert.deepEqual(drawn(world, false), ['near', 'explored', 'far', 'hero']);
    });

    it('leaves out creatures off the edge of the screen', () => {
        const screen = { firstX: hero.x, lastX: hero.x + 5, firstY: hero.y, lastY: hero.y + 8 };
        assert.deepEqual(drawn(world, false, screen), ['near', 'hero']);
        // Part of a cell on screen is enough.
        const entityPosition = (entity) => (entity.id === 'far' ? { x: hero.x - 0.9, y: hero.y + 8.9 } : entity);
        assert.deepEqual(drawn(world, false, { ...screen, entityPosition }), ['near', 'far', 'hero']);
    });

    it('draws a creature for as long as any of its cell is on screen, at every edge', () => {
        const screen = { firstX: hero.x, lastX: hero.x + 5, firstY: hero.y, lastY: hero.y + 8 };
        const shows = (dx, dy) => {
            const entityPosition = (entity) => (entity.id === 'far' ? { x: hero.x + dx, y: hero.y + dy } : entity);
            return drawn(world, false, { ...screen, entityPosition }).includes('far');
        };
        for (const [edge, on, off] of [
            ['left', [-0.9, 4], [-1, 4]],
            ['right', [5.9, 4], [6, 4]],
            ['top', [2, -0.9], [2, -1]],
            ['bottom', [2, 8.9], [2, 9]],
        ]) {
            assert.equal(shows(...on), true, `partly over the ${edge} edge`);
            assert.equal(shows(...off), false, `past the ${edge} edge`);
        }
    });

    it('goes by where a gliding creature is drawn, not the cell it is bound for', () => {
        const entityPosition = (entity) => (entity.id === 'near' ? { x: hero.x, y: hero.y + 20 } : entity);
        assert.deepEqual(drawn(world, true, { entityPosition }), ['hero']);
    });

    it('has the player watch a move that starts or ends where they can see', () => {
        const [, near] = world.entities;
        const screen = { firstX: hero.x, lastX: hero.x + 20, firstY: hero.y, lastY: hero.y + 20 };
        const south = (distance) => ({ x: hero.x, y: hero.y + distance });
        const watched = (entity, from, to, fogOn) => isWatched(screen, { world, fog: fogOn }, { entity, from: south(from), to: south(to) });
        assert.equal(watched(near, 5, 6, true), true);
        assert.equal(watched(near, 6, 5, true), true);
        assert.equal(watched(near, 6, 7, true), false); // out of sight
        assert.equal(watched(near, 6, 7, false), true);
        assert.equal(watched(near, 20, 21, false), true);
        assert.equal(watched(near, 21, 22, false), false); // off the screen
        assert.equal(watched(near, 0, -1, true), true);
        assert.equal(watched(near, -1, -2, true), false); // in sight, but off the screen
        assert.equal(watched(hero, 21, 22, true), true);
    });
});
