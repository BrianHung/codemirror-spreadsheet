export const ROW_HEIGHT = 32;
export const HEADER_HEIGHT = 32;
export const MARKER_WIDTH = 44;
export const CELL_PADDING = 10;

/** The grid's height for this many rows, with its borders, so the page can reserve it before the grid loads. */
export const gridHeight = (rows: number) => HEADER_HEIGHT + rows * ROW_HEIGHT + 3;
