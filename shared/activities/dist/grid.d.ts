import type { GridDirection, GridPosition } from './answer-formats.js';
export interface GridSelection {
    start: GridPosition;
    end: GridPosition;
}
export declare function gridKey({ row, col }: GridPosition): string;
export declare function gridEntry(start: GridPosition, direction: GridDirection, length: number): {
    row: number;
    col: number;
}[];
/** Board coordinates are independent of the interface's writing direction. */
export declare function gridSelectionCells(grid: string[][], { start, end }: GridSelection): {
    row: number;
    col: number;
}[] | null;
export declare function gridSelectionKey({ start, end }: GridSelection): string;
