const steps = {
    ACROSS: [0, 1],
    DOWN: [1, 0],
    DIAGONAL_DOWN: [1, 1],
    DIAGONAL_UP: [-1, 1],
};
export function gridKey({ row, col }) {
    return `${row}:${col}`;
}
export function gridEntry(start, direction, length) {
    const [rowStep, colStep] = steps[direction];
    return Array.from({ length }, (_, index) => ({
        row: start.row + rowStep * index,
        col: start.col + colStep * index,
    }));
}
/** Board coordinates are independent of the interface's writing direction. */
export function gridSelectionCells(grid, { start, end }) {
    if (![start.row, start.col, end.row, end.col].every(Number.isInteger))
        return null;
    if (!grid[start.row]?.[start.col] || !grid[end.row]?.[end.col])
        return null;
    const rows = end.row - start.row;
    const cols = end.col - start.col;
    if (rows && cols && Math.abs(rows) !== Math.abs(cols))
        return null;
    const cells = Array.from({ length: Math.max(Math.abs(rows), Math.abs(cols)) + 1 }, (_, index) => ({
        row: start.row + Math.sign(rows) * index,
        col: start.col + Math.sign(cols) * index,
    }));
    return cells.every(({ row, col }) => Boolean(grid[row]?.[col])) ? cells : null;
}
export function gridSelectionKey({ start, end }) {
    return [gridKey(start), gridKey(end)].sort().join('|');
}
//# sourceMappingURL=grid.js.map