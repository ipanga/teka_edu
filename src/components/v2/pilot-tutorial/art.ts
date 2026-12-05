/**
 * STAND-IN drawings (the Phase 01 sprites star / balloon / mouse were not available). data: URLs
 * under CSP img-src 'self' data:, rendered as <img> so that the .tuto-* styles apply unchanged.
 */
const svg = (body: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100" stroke="#4A3426" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`)}`;

export const STAR_SRC = svg('<path fill="#FFC93C" d="M50 7l12 27 29 3-22 20 6 29-25-15-25 15 6-29L9 37l29-3Z"/>');
export const BALLOON_SRC = svg('<path fill="#E4572E" d="M50 8c19 0 31 14 31 31S65 70 50 72C35 70 19 56 19 39S31 8 50 8Z"/><path fill="none" d="M50 72c-8 8 8 12 0 22"/>');
export const BASKET_SRC = svg('<path fill="none" d="M28 46c0-34 44-34 44 0"/><path fill="#C98A4B" d="M12 46h76L77 90H23Z"/><path fill="none" d="M18 64h64M22 78h56"/>');

const mouse = (button: string) =>
  svg(`<rect x="24" y="8" width="52" height="84" rx="26" fill="#fff"/><path fill="${button}" d="M50 8C35 8 24 19 24 34v8h26Z"/><path fill="none" d="M24 42h52M50 8v34"/>`);

export const MOUSE_SRC = mouse("#fff");
export const MOUSE_BUTTON_SRC = mouse("#F28C28");
