import {isMultiplayerProductId, multiplayerConfigForProduct} from './product-catalog.mjs';
export const PC98_INITIAL_STOCK=Object.freeze({spares:2,bombs:2});
export const isPc98StockProduct=product=>isMultiplayerProductId(product)&&multiplayerConfigForProduct(product)?.initialStock===true;
export const validPc98InitialSpares=value=>Number.isInteger(value)&&value>=0&&value<=5;
export const validPc98InitialBombs=value=>Number.isInteger(value)&&value>=0&&value<=2;
