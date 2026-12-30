import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateDungeon } from '../src/generation/generator.js';
import { drawEntities } from '../src/render/layers.js';
import { createWorld } from '../src/world/world.js';
import { shippedTileset } from './support.js';

const CELL = 10;

/** The ids of the sprites drawEntities paints, bottom to top, using a stand-in for the canvas. */
function drawn(world, fog) {
    const painted = [];
    const image = (id) => ({ id, naturalWidth: 32, naturalHeight: 32 });
    const ctx = { drawImage: ({ id }) => painted.push(id) };
    const view = {
        cellSize: CELL,
        rect: (x, y, width, height) => ({ x, y, width, height }),
        entityPosition: ({ x, y }) => ({ x, y }),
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
});
