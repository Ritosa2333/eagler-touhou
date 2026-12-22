export const PC98_INITIAL_STOCK: Readonly<{spares:number,bombs:number}>;
export function defaultPc98Bombs(product:string,difficulty?:number): number;
export function pc98BombsForDifficulty(product:string,difficulty:number,room:{difficulty:number,initialBombs?:number}): number;
export function isPc98StockProduct(product:unknown): boolean;
export function validPc98InitialSpares(value:unknown): value is number;
export function validPc98InitialBombs(value:unknown): value is number;
