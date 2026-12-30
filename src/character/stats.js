/**
 * The numbers the hero and creatures share: pools that go up and down in play (health, mana), and stats that only
 * change with what is worn or with a modifier such as a curse. Items and modifiers raise either through their
 * `bonuses`, keyed by the ids below; a bonus to a pool raises its maximum.
 *
 * @typedef {import('./character.js').Character} Character
 * @typedef {import('../creatures/creatures.js').Creature} Creature
 *
 * @typedef {object} Modifier                   Something that changes the numbers until it's removed: a curse, an aura.
 * @property {string} id
 * @property {Object<string, number>} bonuses   Stat or pool id → amount added, e.g. { "strength": -2 }.
 *
 * @typedef {object} StatDef
 * @property {string} id
 * @property {string} label
 * @property {string} description
 *
 * @typedef {object} StatTotal
 * @property {number} base
 * @property {number} bonus    From equipped items and modifiers.
 * @property {number} total
 */

/** @type {StatDef[]} Shown as bars, in this order. */
export const POOLS = [
    { id: 'health', label: 'Health', description: 'How much harm the hero can take.' },
    { id: 'mana', label: 'Mana', description: 'What the hero spends to cast spells.' },
];

/** @type {StatDef[]} Shown as a list, in this order. */
export const STATS = [
    { id: 'strength', label: 'Strength', description: 'Hits harder in close combat and carries more.' },
    { id: 'dexterity', label: 'Dexterity', description: 'Hits more often, and with ranged weapons.' },
    { id: 'intelligence', label: 'Intelligence', description: 'Casts stronger spells.' },
    { id: 'speed', label: 'Speed', description: 'How many steps to take in a turn.' },
    { id: 'initiative', label: 'Initiative', description: 'Creatures with more of it act first, once the hero has moved.' },
    { id: 'armour', label: 'Armour', description: 'Turns blows aside.' },
];

/** Everything an item or a modifier can give a bonus to. */
export const BONUS_IDS = [...POOLS, ...STATS].map((stat) => stat.id);

/**
 * Each stat and pool maximum: the hero's or creature's own value, plus bonuses from everything they wear and every
 * modifier on them. Carried items give nothing.
 * @param {Character|Creature} character
 * @returns {Object<string, StatTotal>}
 */
export function statTotals(character) {
    const sources = [...Object.values(character.equipment ?? {}), ...(character.modifiers ?? [])];
    const totals = {};
    for (const id of BONUS_IDS) {
        let bonus = 0;
        for (const source of sources) bonus += source?.bonuses?.[id] ?? 0;
        const base = character.base[id] ?? 0;
        totals[id] = { base, bonus, total: base + bonus };
    }
    return totals;
}

/**
 * Puts a modifier on the hero or a creature. One with the same id is replaced, so the same aura never adds up twice.
 * The modifier and its bonuses are copied, so one can be put on any number of creatures. It can have other fields, which
 * are copied as they are: an object in one is shared, not copied. Throws, changing nothing, if it has errors.
 * @param {Character|Creature} character
 * @param {Modifier} modifier
 */
export function addModifier(character, modifier) {
    if (!modifier?.id) throw new Error('A modifier needs an id');
    if (typeof modifier.bonuses !== 'object' || modifier.bonuses === null || Array.isArray(modifier.bonuses)) {
        throw new Error(`modifier "${modifier.id}": bonuses must be an object`);
    }
    for (const [id, amount] of Object.entries(modifier.bonuses)) {
        if (!BONUS_IDS.includes(id)) throw new Error(`modifier "${modifier.id}": no stat called "${id}"`);
        if (!Number.isFinite(amount)) throw new Error(`modifier "${modifier.id}": the ${id} bonus must be a number`);
    }
    character.modifiers = character.modifiers.filter((other) => other.id !== modifier.id);
    character.modifiers.push({ ...modifier, bonuses: { ...modifier.bonuses } });
    capPools(character);
}

/**
 * @param {Character|Creature} character
 * @param {string} id  The modifier's.
 * @returns {boolean} Whether there was one to remove.
 */
export function removeModifier(character, id) {
    const index = character.modifiers.findIndex((modifier) => modifier.id === id);
    if (index < 0) return false;
    character.modifiers.splice(index, 1);
    capPools(character);
    return true;
}

/**
 * Changes the hero's or a creature's own value of a stat, or of a pool's maximum, for good.
 * @param {Character|Creature} character
 * @param {string} id
 * @param {number} value
 */
export function setBase(character, id, value) {
    if (!BONUS_IDS.includes(id)) throw new Error(`There's no stat called "${id}"`);
    const problem = baseProblem(id, value);
    if (problem) throw new Error(problem);
    character.base[id] = value;
    capPools(character);
}

/**
 * Empties or fills a pool, such as health when hit or healed. It stays between 0 and its current maximum.
 * @param {Character|Creature} character
 * @param {string} id
 * @param {number} amount  Below 0 to take away.
 * @returns {number} How much is left.
 */
export function changePool(character, id, amount) {
    if (!POOLS.some((pool) => pool.id === id)) throw new Error(`There's no pool called "${id}"`);
    if (!Number.isFinite(amount)) throw new Error(`The change in ${id} must be a number`);
    character.pools[id] = clampPool(character.pools[id] + amount, statTotals(character)[id].total);
    return character.pools[id];
}

/**
 * Call after anything that may have changed a pool's maximum. What's left in a pool stays as it is, unless that's now
 * more than the maximum: then it's lowered to it, never below 0. So a bigger maximum doesn't heal, and neither does
 * lifting a penalty.
 * @param {Character|Creature} character
 */
export function capPools(character) {
    const totals = statTotals(character);
    for (const { id } of POOLS) character.pools[id] = clampPool(character.pools[id], totals[id].total);
}

/**
 * What's wrong with a stat's or pool's own value, if anything.
 * @param {string} id
 * @param {number} value
 * @returns {string|null}
 */
export function baseProblem(id, value) {
    if (!Number.isFinite(value)) return `${id} must be a number`;
    if (value < 0 && POOLS.some((pool) => pool.id === id)) return `${id} must be 0 or more`;
    return null;
}

function clampPool(value, maximum) {
    return Math.max(0, Math.min(maximum, value));
}
