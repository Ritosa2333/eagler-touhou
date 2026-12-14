// Spares exclude the current life. Omitted settings preserve the previous room value.
const within = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

export function validInitialStock(stock, {initialSpares, initialBombs}) {
  return (initialSpares === undefined || within(initialSpares, stock?.maxSpares)) &&
    (initialBombs === undefined || within(initialBombs, stock?.maxBombs));
}

export function initialStockSettings(stock, patch = {}, previous = {}) {
  if (!stock) return {};
  return {
    initialSpares: patch.initialSpares ?? previous.initialSpares ?? stock.spares,
    initialBombs: patch.initialBombs ?? previous.initialBombs ?? stock.bombs,
  };
}
