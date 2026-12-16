export const PC98_INITIAL_STOCK=Object.freeze({spares:2,bombs:2});
export const defaultPc98Bombs=(product,difficulty)=>
  product==='th02mp'&&difficulty===4?1:PC98_INITIAL_STOCK.bombs;

// Follow the new difficulty's default only when the room was using the old one.
export function pc98BombsForDifficulty(product,difficulty,room){
  if(room.initialBombs!==undefined&&room.initialBombs!==defaultPc98Bombs(product,room.difficulty))
    return room.initialBombs;
  return defaultPc98Bombs(product,difficulty);
}
export const isPc98StockProduct=product=>product==='th02mp'||product==='th04mp';
export const validPc98InitialSpares=value=>Number.isInteger(value)&&value>=0&&value<=5;
export const validPc98InitialBombs=value=>Number.isInteger(value)&&value>=0&&value<=2;
