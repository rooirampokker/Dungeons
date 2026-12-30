/**
 * Questions about the things in a world: who is on a cell, and who the player gets to see.
 *
 * @typedef {import('./world.js').World} World
 * @typedef {import('./world.js').Entity} Entity
 */

/**
 * @param {Pick<World, 'entities'>} world
 * @param {number} x  Walk-cell column.
 * @param {number} y  Walk-cell row.
 * @returns {Entity|undefined} Who is on the cell; the first of them if there are several.
 */
export function entityAt({ entities }, x, y) {
    return entities.find((entity) => entity.x === x && entity.y === y);
}

/**
 * With the fog on, anyone but the hero is seen only while the hero has their cell in sight; having explored the place
 * earlier isn't enough.
 * @param {World} world
 * @param {Entity} entity
 * @param {boolean} fog  Whether the fog of war is on.
 * @param {{x: number, y: number}} [position]  Where to look for them, in walk cells. Default: the cell they're on.
 */
export function isSeen(world, entity, fog, { x, y } = entity) {
    return !fog || entity === world.hero || world.fog.isVisible(x, y);
}

/**
 * The entities the player sees, bottom to top: the hero comes last, so nothing they share a cell with covers them.
 * @param {World} world
 * @param {boolean} fog  Whether the fog of war is on.
 * @param {(entity: Entity) => {x: number, y: number}} [positionOf]
 *        Where each is drawn, which while they glide isn't the cell they're on.
 * @returns {Entity[]}
 */
export function entitiesToDraw(world, fog, positionOf = (entity) => entity) {
    const others = world.entities.filter((entity) => entity !== world.hero && isSeen(world, entity, fog, positionOf(entity)));
    return [...others, world.hero];
}
