import { POOLS, STATS, baseProblem } from '../character/stats.js';

/**
 * The creatures that can live in a dungeon, and the numbers each starts with. They're plain JSON
 * (src/data/creatures.json) and share the hero's pools and stats, so a creature works with everything in
 * character/stats.js. An entry lists only what differs from the file's `defaults`. A tougher variant is another entry
 * with the same picture in a different palette.
 *
 * The catalogue holds the starting numbers and never changes. spawnCreature() makes one creature from it, with
 * numbers of its own that can change in play.
 *
 * @typedef {import('../character/stats.js').Modifier} Modifier
 *
 * @typedef {object} SpriteSettings
 * @property {string} path                      Where the pictures are, relative to index.html, with {size}, {palette}
 *                                              and {file} filled in for each.
 * @property {string[]} sizes                   What {size} can be, e.g. 'small'.
 * @property {number} palettes                  How many colourings each picture comes in, numbered from 1.
 *
 * @typedef {object} SpawnRule
 * @property {string} tile                      Id of the tile the creature spawns on.
 * @property {number} chance                    Percentage, rolled each time the tile is placed: 0 never, 100 always.
 *
 * @typedef {object} CreatureData               An entry in the file.
 * @property {string} id
 * @property {string} name
 * @property {string} sprite                    File name of its picture.
 * @property {number} [palette]                 Which colouring it has (default 1). Only for looks.
 * @property {Object<string, number>} [pools]   Pool maxima that differ from the defaults, e.g. { "health": 40 }.
 * @property {Object<string, number>} [stats]   Stats that differ from the defaults.
 * @property {Object<string, SpawnRule>} [spawn]  Tileset id → where it spawns. It never spawns in a tileset not listed.
 *
 * @typedef {object} CreaturesData              src/data/creatures.json
 * @property {SpriteSettings} sprites
 * @property {{pools?: Object<string, number>, stats?: Object<string, number>}} [defaults]  Any left out are 0.
 * @property {CreatureData[]} creatures
 *
 * @typedef {Required<CreatureData>} CreatureDef  An entry with the defaults filled in.
 *
 * @typedef {Map<string, CreatureDef> & {sprites: SpriteSettings}} CreatureCatalogue
 *
 * @typedef {object} Creature                   One creature in play.
 * @property {string} type                      Its id in the catalogue.
 * @property {string} name
 * @property {number} palette
 * @property {string} sprite                    File name; spritePath() gives the whole path.
 * @property {Object<string, number>} base      Its own stats and pool maxima, before modifiers.
 * @property {Object<string, number>} pools     How much of each pool is left.
 * @property {Modifier[]} modifiers
 *
 * @typedef {object} CreatureOverrides          What to change for one creature. Numbers replace the default.
 * @property {string} [name]
 * @property {number} [palette]
 * @property {Object<string, number>} [pools]
 * @property {Object<string, number>} [stats]
 */

const FILE_FIELDS = ['sprites', 'defaults', 'creatures'];
const SPRITE_FIELDS = ['path', 'sizes', 'palettes'];
const ENTRY_FIELDS = ['id', 'name', 'sprite', 'palette', 'pools', 'stats', 'spawn'];
const DEFAULT_FIELDS = ['pools', 'stats'];
const RULE_FIELDS = ['tile', 'chance'];
const OVERRIDE_FIELDS = ['name', 'palette', 'pools', 'stats'];

/**
 * Checks the creature list, fills in the defaults and indexes it by id. Throws if it has errors, listing them all.
 * Whether spawn rules name real tiles is checked separately, by findSpawnProblems() in spawns.js.
 * @param {CreaturesData} data
 * @returns {CreatureCatalogue}
 */
export function createCreatureCatalogue(data) {
    if (!isObject(data)) throw new Error('The creature list is invalid:\n  it must be an object');
    const { sprites = {}, defaults = {} } = data;
    const errors = fieldErrors(data, FILE_FIELDS);
    errors.push(...spriteErrors(sprites).map((problem) => `sprites: ${problem}`));
    errors.push(...defaultErrors(defaults).map((problem) => `defaults: ${problem}`));
    if (!Array.isArray(data.creatures)) errors.push('creatures must be a list');

    const catalogue = new Map();
    for (const [index, entry] of (Array.isArray(data.creatures) ? data.creatures : []).entries()) {
        const where = entry?.id ? `creature "${entry.id}"` : `creature number ${index + 1}`;
        const problems = isObject(entry) ? entryErrors(entry, sprites ?? {}) : ['must be an object'];
        if (entry?.id && catalogue.has(entry.id)) problems.push('duplicate id');
        errors.push(...problems.map((problem) => `${where}: ${problem}`));
        if (entry?.id) catalogue.set(entry.id, errors.length ? null : define(entry, defaults));
    }
    if (errors.length) throw new Error(`The creature list is invalid:\n  ${errors.join('\n  ')}`);
    return Object.assign(catalogue, { sprites: Object.freeze({ ...sprites, sizes: Object.freeze([...sprites.sizes]) }) });
}

/**
 * Makes one creature, with its own copy of the numbers and every pool full.
 * @param {CreatureCatalogue} catalogue
 * @param {string} id
 * @param {CreatureOverrides|null} [overrides]
 * @returns {Creature}
 */
export function spawnCreature(catalogue, id, overrides) {
    const definition = catalogue.get(id);
    if (!definition) throw new Error(`There's no creature called "${id}"`);
    const own = overrides ?? {};
    const palette = own.palette ?? definition.palette;
    const errors = isObject(own) ? overrideErrors(own) : ['overrides must be an object'];
    errors.push(...paletteErrors(palette, catalogue.sprites));
    if (errors.length) throw new Error(`Can't spawn creature "${id}": ${errors.join('; ')}`);

    const pools = { ...definition.pools, ...own.pools };
    return {
        type: id,
        name: own.name ?? definition.name,
        palette,
        sprite: definition.sprite,
        base: { ...pools, ...definition.stats, ...own.stats },
        pools,
        modifiers: [],
    };
}

/**
 * Where a creature's picture is, relative to index.html.
 * @param {CreatureCatalogue} catalogue
 * @param {CreatureDef|Creature} creature  From the catalogue, or in play.
 * @param {string} size                    One of the catalogue's sprites.sizes.
 * @param {number} [palette]               Default: the creature's own.
 * @returns {string}
 */
export function spritePath(catalogue, creature, size, palette = creature.palette) {
    const { sprites } = catalogue;
    const errors = paletteErrors(palette, sprites);
    if (!sprites.sizes.includes(size)) errors.push(`size "${size}" must be one of ${sprites.sizes.join(', ')}`);
    if (errors.length) throw new Error(`No picture of "${creature.name}": ${errors.join('; ')}`);
    const values = { size, palette, file: creature.sprite };
    return sprites.path.replace(/\{(\w+)\}/g, (_, key) => values[key]);
}

/**
 * @param {CreatureData} entry
 * @param {CreaturesData['defaults']} defaults
 * @returns {CreatureDef}
 */
function define(entry, defaults) {
    const resolve = (list, kind) => Object.freeze(Object.fromEntries(
        list.map(({ id }) => [id, entry[kind]?.[id] ?? defaults[kind]?.[id] ?? 0]),
    ));
    const rules = Object.entries(entry.spawn ?? {}).map(([tileset, rule]) => [tileset, Object.freeze({ ...rule })]);
    return Object.freeze({
        id: entry.id,
        name: entry.name,
        sprite: entry.sprite,
        palette: entry.palette ?? 1,
        pools: resolve(POOLS, 'pools'),
        stats: resolve(STATS, 'stats'),
        spawn: Object.freeze(Object.fromEntries(rules)),
    });
}

function defaultErrors(defaults) {
    if (!isObject(defaults)) return ['must be an object'];
    return [...fieldErrors(defaults, DEFAULT_FIELDS), ...numberErrors(defaults)];
}

function overrideErrors(overrides) {
    const errors = [...fieldErrors(overrides, OVERRIDE_FIELDS), ...numberErrors(overrides)];
    if (overrides.name !== undefined && !isText(overrides.name)) errors.push('name must be text');
    return errors;
}

function entryErrors(entry, sprites) {
    const errors = [...fieldErrors(entry, ENTRY_FIELDS), ...numberErrors(entry)];
    const texts = ['id', 'name', 'sprite'];
    if (texts.some((key) => isMissing(entry[key]))) errors.push('needs an id, a name and a sprite');
    for (const key of texts) {
        if (!isMissing(entry[key]) && !isText(entry[key])) errors.push(`${key} must be text`);
    }
    if (entry.palette !== undefined) errors.push(...paletteErrors(entry.palette, sprites));
    if (entry.spawn !== undefined && !isObject(entry.spawn)) return [...errors, 'spawn must be an object'];
    for (const [tileset, rule] of Object.entries(entry.spawn ?? {})) {
        errors.push(...ruleErrors(rule).map((problem) => `the spawn rule for "${tileset}" ${problem}`));
    }
    return errors;
}

function ruleErrors(rule) {
    if (!isObject(rule)) return ['must be an object'];
    const errors = fieldErrors(rule, RULE_FIELDS).map((problem) => `has ${problem}`);
    if (isMissing(rule.tile)) errors.push('needs a tile');
    else if (!isText(rule.tile)) errors.push('tile must be text');
    if (!(Number.isFinite(rule.chance) && rule.chance >= 0 && rule.chance <= 100)) {
        errors.push('chance must be a number from 0 to 100');
    }
    return errors;
}

function spriteErrors(sprites) {
    if (!isObject(sprites)) return ['must be an object'];
    const errors = fieldErrors(sprites, SPRITE_FIELDS);
    if (typeof sprites.path !== 'string' || !sprites.path.includes('{file}')) errors.push('path must be a path with {file} in it');
    for (const [placeholder] of String(sprites.path).matchAll(/\{[^}]*\}/g)) {
        if (!['{size}', '{palette}', '{file}'].includes(placeholder)) errors.push(`path can't use "${placeholder}"`);
    }
    if (!Array.isArray(sprites.sizes) || !sprites.sizes.length || !sprites.sizes.every(isText)) {
        errors.push('sizes must be a list of names, with at least one');
    }
    if (!Number.isInteger(sprites.palettes) || sprites.palettes < 1) errors.push('palettes must be a whole number of at least 1');
    return errors;
}

/** Problems with the `pools` and `stats` of an entry, the defaults or a set of overrides. */
function numberErrors(source) {
    const errors = [];
    for (const [kind, label, list] of [['pools', 'pool', POOLS], ['stats', 'stat', STATS]]) {
        const values = source[kind];
        if (values !== undefined && !isObject(values)) {
            errors.push(`${kind} must be an object`);
            continue;
        }
        for (const [id, value] of Object.entries(values ?? {})) {
            const problem = list.some((def) => def.id === id) ? baseProblem(id, value) : `no ${label} called "${id}"`;
            if (problem) errors.push(problem);
        }
    }
    return errors;
}

function paletteErrors(palette, sprites) {
    const known = Number.isInteger(palette) && palette >= 1 && palette <= sprites.palettes;
    return known ? [] : [`palette ${palette} must be a whole number from 1 to ${sprites.palettes}`];
}

/** Misspelt fields, which would otherwise be ignored without a word. */
function fieldErrors(source, allowed) {
    return Object.keys(source).filter((key) => !allowed.includes(key)).map((key) => `no such field as "${key}"`);
}

function isMissing(value) {
    return value === undefined || value === null || value === '';
}

function isText(value) {
    return typeof value === 'string' && value !== '';
}

function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
