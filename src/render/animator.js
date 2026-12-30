import { STEP } from '../core/directions.js';

/**
 * Smooths movement on screen. Game state changes instantly; the animator only works out where to draw each entity
 * while a list of moves is played one after another, or while someone bumps against a wall and back.
 *
 * @typedef {import('../world/world.js').Entity} Entity
 * @typedef {import('../world/turns.js').Move} Move
 * @typedef {import('../core/directions.js').Direction} Direction
 *
 * @typedef {Move & {glides: boolean}} PlayedMove  A move that doesn't glide takes no time.
 *
 * @typedef {object} Track
 * @property {number} start            performance.now() timestamp. It can be in the future.
 * @property {number} duration         Milliseconds.
 * @property {(progress: number) => {x: number, y: number}} position  Where to draw the entity, in walk cells.
 */

const MOVE_MS = 150;
const BUMP_MS = 200;
/** How far a blocked move nudges towards the wall, in walk cells. */
const BUMP_DISTANCE = 0.25;

// jQuery's default "swing" easing, which the old movement code used.
const swing = (progress) => 0.5 - Math.cos(progress * Math.PI) / 2;

export class Animator {
    constructor() {
        /** @type {Map<string, Track[]>} By entity id, each in the order they play. */
        this.tracks = new Map();
        /** When the last track is over. Goes by the clock, since an entity nobody sees is never drawn. */
        this.end = 0;
    }

    /**
     * Glides through moves that have already been made, each starting when the one before is over. Until an entity's
     * first glide starts, it's drawn where it was. Replaces anything still playing.
     * @param {PlayedMove[]} moves
     * @param {number} [now]
     */
    play(moves, now = performance.now()) {
        this.clear();
        const gliding = new Set(moves.filter(({ glides }) => glides).map(({ entity }) => entity.id));
        let start = now;
        for (const { entity, from, to, glides } of moves) {
            if (!gliding.has(entity.id)) continue;
            const duration = glides ? MOVE_MS : 0;
            const position = (progress) => ({
                x: from.x + (to.x - from.x) * swing(progress),
                y: from.y + (to.y - from.y) * swing(progress),
            });
            this.add(entity, { start, duration, position });
            start += duration;
        }
    }

    /**
     * Nudge towards a direction and back, for a move that was blocked.
     * @param {Entity} entity
     * @param {Direction} direction
     * @param {number} [now]
     */
    bump(entity, direction, now = performance.now()) {
        const { x, y } = entity;
        const { dx, dy } = STEP[direction];
        const position = (progress) => {
            const reach = BUMP_DISTANCE * Math.sin(progress * Math.PI);
            return { x: x + dx * reach, y: y + dy * reach };
        };
        this.clear();
        this.add(entity, { start: now, duration: BUMP_MS, position });
    }

    /**
     * Where to draw the entity right now, in walk cells.
     * @param {Entity} entity
     * @param {number} now
     */
    positionOf(entity, now) {
        const tracks = this.tracks.get(entity.id);
        if (!tracks || !this.isBusy(now)) return { x: entity.x, y: entity.y };
        const track = tracks.findLast(({ start }) => start <= now);
        if (!track) return tracks[0].position(0);
        return track.position(track.duration ? Math.min(1, (now - track.start) / track.duration) : 1);
    }

    /** Whether anything is still playing, on screen or not. */
    isBusy(now = performance.now()) {
        return now < this.end;
    }

    clear() {
        this.tracks.clear();
        this.end = 0;
    }

    /**
     * @param {Entity} entity
     * @param {Track} track
     */
    add(entity, track) {
        if (!this.tracks.has(entity.id)) this.tracks.set(entity.id, []);
        this.tracks.get(entity.id).push(track);
        this.end = Math.max(this.end, track.start + track.duration);
    }
}
