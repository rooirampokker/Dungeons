import $ from 'jquery';
import { createCharacter } from './character/character.js';
import { createItemCatalogue } from './character/items.js';
import { createCreatureCatalogue, spritePath } from './creatures/creatures.js';
import { findSpawnProblems } from './creatures/spawns.js';
import characterData from './data/character.json';
import creatureData from './data/creatures.json';
import itemData from './data/items.json';
import sprites from './data/sprites.json';
import dundjinni from './data/tilesets/dundjinni.json';
import fairywood from './data/tilesets/fairywood.json';
import gormenghast from './data/tilesets/gormenghast.json';
import manor from './data/tilesets/manor.json';
import starbase from './data/tilesets/starbase.json';
import { generateDungeon } from './generation/generator.js';
import { loadImages } from './render/images.js';
import { Renderer } from './render/renderer.js';
import { createTileset } from './tileset/tileset.js';
import { readSettings, setUpTileSizes, setUpTilesets, showDebugLegend, showSummary } from './ui/controls.js';
import { onDirectionKey, onKey, onWaitKey } from './ui/keyboard.js';
import { setUpSidebar } from './ui/sidebar.js';
import { endTurn, stepHero } from './world/turns.js';
import { createWorld } from './world/world.js';

/**
 * Entry point: connects the page's controls to generation, the game world and the renderer.
 *
 * @typedef {import('./world/world.js').World} World
 * @typedef {import('./tileset/tileset.js').Tileset} Tileset
 * @typedef {import('./creatures/creatures.js').CreatureCatalogue} CreatureCatalogue
 */

/** Tilesets in the order the picker lists them; the first is the default. */
const TILESET_DATA = [dundjinni, gormenghast, starbase, fairywood, manor];

$(() => {
    const tilesets = TILESET_DATA.map(createTileset);
    for (const tileset of tilesets) {
        if (tileset.warnings.length) {
            console.info(`Tileset "${tileset.name}" has ${tileset.warnings.length} warnings:\n${tileset.warnings.join('\n')}`);
        }
    }
    const selectedTileset = () => tilesets.find((tileset) => tileset.id === readSettings().tileset) ?? tilesets[0];

    const $viewport = $('#viewport');
    const renderer = new Renderer($viewport[0]);
    /** @type {World|null} */
    let world = null;
    let showRequest = 0;

    // The hero's character lives outside any one dungeon, so they keep their things when a new one is generated.
    const character = createCharacter(characterData, createItemCatalogue(itemData));
    const sidebar = setUpSidebar($('#sidebar')[0], character, {
        // The map has just got narrower or wider; keep the hero in view.
        onToggle: () => world && renderer.follow(world.hero),
    });
    onKey('KeyI', () => sidebar.toggle());

    const creatures = createCreatureCatalogue(creatureData);
    const spawnProblems = findSpawnProblems(creatures, tilesets);
    if (spawnProblems.length) throw new Error(`The creatures' spawn rules are invalid:\n  ${spawnProblems.join('\n  ')}`);

    async function generate() {
        const settings = readSettings();
        const tileset = selectedTileset();
        const dungeon = generateDungeon(tileset, {
            cols: settings.cols,
            rows: settings.rows,
            seed: settings.seed,
            rooms: { enabled: settings.rooms },
        });
        world = createWorld(dungeon, tileset, { sight: settings.sight * tileset.subGrid, creatures, character });
        if (process.env.NODE_ENV !== 'production') {
            window.game = { world, renderer, tileset, character, sidebar, creatures }; // for poking around in the browser console
        }
        showSummary(world);
        await show();
        renderer.follow(world.hero, { centre: true });
        $viewport.trigger('focus');
    }

    /** Draws the current world at the selected tile size, once its images have loaded. */
    async function show() {
        const request = ++showRequest;
        const { tileSize } = readSettings();
        const images = await loadSceneImages(world.tileset, tileSize, world, creatures);
        if (request !== showRequest) return; // a newer request has started
        const { debug, fog } = readSettings(); // may have been toggled while the images loaded
        renderer.show({ world, images: images.tiles, sprites: images.sprites, tileSize, debug, fog });
        showDebugLegend(debug);
    }

    $('#settings').on('submit', (event) => {
        event.preventDefault();
        generate();
    });
    $('#tileset').on('change', () => {
        setUpTileSizes(selectedTileset());
        generate();
    });
    $('#tileSize').on('change', async () => {
        await show();
        renderer.follow(world.hero, { centre: true });
    });
    $('#debug').on('change', () => {
        const { debug } = readSettings();
        renderer.setDebug(debug);
        showDebugLegend(debug);
    });
    $('#fog').on('change', () => renderer.setFog(readSettings().fog));
    $('#sight').on('change', () => {
        if (!world) return;
        world.fog.setRadius(readSettings().sight * world.tileset.subGrid);
        renderer.requestRender();
        $viewport.trigger('focus'); // so the arrow keys move the hero rather than change the setting
    });

    /** Keys do nothing until everyone has finished moving, nor while a new dungeon isn't on screen yet. */
    const isHerosTurn = () => world !== null && renderer.scene?.world === world && !renderer.isAnimating();

    onDirectionKey((direction) => {
        if (!isHerosTurn()) return;
        const moves = stepHero(world, direction);
        if (moves.length) {
            renderer.animateMoves(moves);
            renderer.follow(world.hero);
        } else {
            renderer.animateBump(world.hero, direction);
        }
    });
    onWaitKey(() => {
        if (isHerosTurn()) renderer.animateMoves(endTurn(world));
    });

    setUpTilesets(tilesets);
    setUpTileSizes(tilesets[0]);
    generate();
});

/**
 * @param {Tileset} tileset
 * @param {number} tileSize
 * @param {World} world
 * @param {CreatureCatalogue} catalogue
 */
async function loadSceneImages(tileset, tileSize, world, catalogue) {
    const folder = tileset.resolutions[tileSize];
    const files = new Set();
    for (const cell of world.dungeon) {
        files.add(cell.tile.image);
        for (const decoration of cell.decorations) files.add(decoration.overlay.image);
    }
    const tileUrls = Object.fromEntries([...files].map((file) => [file, folder + file]));
    // Only the pictures of creatures that are in this dungeon.
    const creatureUrls = {};
    for (const { sprite, creature } of world.entities) {
        if (creature) creatureUrls[sprite] = spritePath(catalogue, creature, 'small');
    }
    // A tileset can bring its own sprites, such as a hero who suits it.
    const [tiles, spriteImages] = await Promise.all([
        loadImages(tileUrls),
        loadImages({ ...sprites, ...tileset.sprites, ...creatureUrls }),
    ]);
    return { tiles, sprites: spriteImages };
}
