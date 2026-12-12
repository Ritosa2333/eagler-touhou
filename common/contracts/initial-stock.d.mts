import type {InitialStock} from './product-catalog.mjs';

interface StockSettings { initialSpares?: number; initialBombs?: number }
export function validInitialStock(stock: InitialStock | undefined, values: object): boolean;
export function initialStockSettings(stock: InitialStock | undefined, patch?: StockSettings, previous?: StockSettings): StockSettings;
