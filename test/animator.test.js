import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Animator } from '../src/render/animator.js';

/** An entity that has already made these moves, one after another. */
function mover(id, ...path) {
    const points = path.map(([x, y]) => ({ x, y }));
    const entity = { id, ...points.at(-1) };
    const moves = points.slice(1).map((to, i) => ({ entity, from: points[i], to, glides: true }));
    return { entity, moves };
}

/** How long one glide lasts, found by asking. */
const GLIDE = (() => {
    const animator = new Animator();
    animator.play(mover('x', [0, 0], [1, 0]).moves, 0);
    let time = 0;
    while (animator.isBusy(time)) time++;
    return time;
})();

describe('playing moves', () => {
    it('glides one after another, each waiting where it was until its turn', () => {
        const hero = mover('hero', [0, 0], [1, 0]);
        const ghost = mover('ghost', [5, 5], [5, 6]);
        const animator = new Animator();
        animator.play([...hero.moves, ...ghost.moves], 1000);
        const where = (time) => [hero, ghost].map(({ entity }) => animator.positionOf(entity, 1000 + time));

        assert.deepEqual(where(0), [{ x: 0, y: 0 }, { x: 5, y: 5 }]);
        const [heroHalfway, ghostWaiting] = where(GLIDE / 2);
        assert.ok(Math.abs(heroHalfway.x - 0.5) < 0.01);
        assert.deepEqual(ghostWaiting, { x: 5, y: 5 });
        const [heroThere, ghostHalfway] = where(GLIDE * 1.5);
        assert.deepEqual(heroThere, { x: 1, y: 0 });
        assert.ok(Math.abs(ghostHalfway.y - 5.5) < 0.01);
        assert.deepEqual(where(GLIDE * 2), [{ x: 1, y: 0 }, { x: 5, y: 6 }]);
    });

    it('goes round a corner step by step', () => {
        const { entity, moves } = mover('ghost', [0, 0], [1, 0], [1, 1]);
        const animator = new Animator();
        animator.play(moves, 0);
        assert.deepEqual(animator.positionOf(entity, GLIDE), { x: 1, y: 0 });
        for (let time = 0; time <= GLIDE * 2; time += 10) {
            const { x, y } = animator.positionOf(entity, time);
            assert.ok(y === 0 || x === 1, `cut the corner at ${x},${y}`);
        }
    });

    it('takes no time over moves nobody watches', () => {
        const unseen = mover('unseen', [0, 0], [1, 0]);
        const seen = mover('seen', [5, 5], [5, 6]);
        const animator = new Animator();
        animator.play([{ ...unseen.moves[0], glides: false }, ...seen.moves], 0);
        assert.deepEqual(animator.positionOf(unseen.entity, 0), { x: 1, y: 0 });
        assert.equal(animator.isBusy(GLIDE - 1), true);
        assert.equal(animator.isBusy(GLIDE), false);

        animator.play([{ ...unseen.moves[0], glides: false }], 1000);
        assert.equal(animator.isBusy(1000), false);
    });

    it('takes no time over the unseen steps of a creature that is seen for others', () => {
        const { entity, moves } = mover('ghost', [0, 0], [1, 0], [2, 0]);
        const [first, second] = moves;
        for (const [glides, start, halfway] of [[[false, true], 1, 1.5], [[true, false], 0, 0.5]]) {
            const animator = new Animator();
            animator.play([{ ...first, glides: glides[0] }, { ...second, glides: glides[1] }], 0);
            assert.deepEqual(animator.positionOf(entity, 0), { x: start, y: 0 });
            assert.ok(Math.abs(animator.positionOf(entity, GLIDE / 2).x - halfway) < 0.01);
            assert.equal(animator.isBusy(GLIDE - 1), true);
            assert.equal(animator.isBusy(GLIDE), false);
            assert.deepEqual(animator.positionOf(entity, GLIDE), { x: 2, y: 0 });
        }
    });

    it('forgets the moves it played before', () => {
        const ghost = mover('ghost', [0, 0], [1, 0]);
        const zombie = mover('zombie', [5, 5], [5, 6]);
        const animator = new Animator();
        animator.play([...ghost.moves, ...zombie.moves], 0);
        // Next round the ghost moves on unseen, while the zombie glides back.
        const [away] = mover('ghost', [1, 0], [2, 0]).moves;
        Object.assign(ghost.entity, away.to);
        Object.assign(zombie.entity, { x: 5, y: 5 });
        const back = { entity: zombie.entity, from: { x: 5, y: 6 }, to: { x: 5, y: 5 }, glides: true };
        animator.play([{ ...away, entity: ghost.entity, glides: false }, back], 1000);
        assert.deepEqual(animator.positionOf(ghost.entity, 1000), { x: 2, y: 0 });
        assert.deepEqual(animator.positionOf(zombie.entity, 1000), { x: 5, y: 6 });
        assert.equal(animator.tracks.size, 1);
        assert.equal(animator.tracks.get('zombie').length, 1);
        assert.equal(animator.isBusy(1000 + GLIDE), false);
    });

    it('is over when the time is up, whether or not anyone was drawn', () => {
        const { entity, moves } = mover('ghost', [0, 0], [1, 0]);
        const animator = new Animator();
        animator.play(moves, 0);
        assert.equal(animator.isBusy(GLIDE - 1), true);
        assert.equal(animator.isBusy(GLIDE), false);
        entity.x = 7;
        assert.deepEqual(animator.positionOf(entity, GLIDE), { x: 7, y: 0 });
    });

    it('stops at once when cleared', () => {
        const { entity, moves } = mover('hero', [0, 0], [1, 0]);
        const animator = new Animator();
        animator.play(moves, 0);
        animator.clear();
        assert.equal(animator.isBusy(1), false);
        assert.deepEqual(animator.positionOf(entity, 1), { x: 1, y: 0 });
    });
});

describe('a bump', () => {
    it('nudges towards the wall and back, and keeps the animator busy meanwhile', () => {
        const hero = { id: 'hero', x: 3, y: 3 };
        const animator = new Animator();
        animator.bump(hero, 'e', 0);
        assert.equal(animator.isBusy(50), true);
        const { x, y } = animator.positionOf(hero, 100);
        assert.ok(x > 3 && x < 3.5);
        assert.equal(y, 3);
        assert.equal(animator.isBusy(1000), false);
        assert.deepEqual(animator.positionOf(hero, 1000), { x: 3, y: 3 });
    });
});
