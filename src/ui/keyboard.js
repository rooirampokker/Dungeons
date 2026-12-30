import $ from 'jquery';

/**
 * Keyboard → movement direction. Uses physical key positions (event.code), so WASD works on any keyboard layout.
 * @type {Object<string, import('../core/directions.js').Direction>}
 */
export const KEY_DIRECTIONS = {
    KeyW: 'n',
    ArrowUp: 'n',
    KeyD: 'e',
    ArrowRight: 'e',
    KeyS: 's',
    ArrowDown: 's',
    KeyA: 'w',
    ArrowLeft: 'w',
    KeyQ: 'nw',
    KeyE: 'ne',
    KeyZ: 'sw',
    Backquote: 'sw',
    KeyC: 'se',
};

const TYPING_TARGETS = 'input[type=text], input[type=number], select, textarea';
const CONTROLS = 'button, input';

/**
 * Calls `handler` with a direction whenever a movement key is pressed, except while the user is typing in a field.
 * @param {(direction: import('../core/directions.js').Direction) => void} handler
 */
export function onDirectionKey(handler) {
    $(document).on('keydown', (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || $(event.target).is(TYPING_TARGETS)) return;
        const direction = KEY_DIRECTIONS[event.originalEvent.code];
        if (!direction) return;
        event.preventDefault();
        handler(direction);
    });
}

/**
 * Calls `handler` when a key (an event.code such as 'KeyI') is pressed, except while the user is typing in a field.
 * @param {string} code
 * @param {() => void} handler
 */
export function onKey(code, handler) {
    $(document).on('keydown', (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.originalEvent.repeat || $(event.target).is(TYPING_TARGETS)) return;
        if (event.originalEvent.code !== code) return;
        event.preventDefault();
        handler();
    });
}

/**
 * Calls `handler` when Space is pressed, which waits a turn. Holding it down doesn't wait again: with nobody in sight to
 * watch, rounds would fly by.
 *
 * Space also scrolls the page, and presses the button or checkbox that has the focus, which it keeps after a click. So
 * those are stopped, except for a control the user has gone to with Tab: Space is how to work it from the keyboard.
 * @param {() => void} handler
 */
export function onWaitKey(handler) {
    let tabbed = false;
    $(document).on('pointerdown', () => { tabbed = false; });
    $(document).on('keydown keyup', (event) => {
        const { code, repeat } = event.originalEvent;
        if (code === 'Tab') tabbed = true;
        if (code !== 'Space' || event.ctrlKey || event.metaKey || event.altKey || $(event.target).is(TYPING_TARGETS)) return;
        if (tabbed && $(event.target).is(CONTROLS)) return;
        event.preventDefault(); // on keyup too, which is when some browsers press a button
        if (event.type === 'keydown' && !repeat) handler();
    });
}
