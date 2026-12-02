import type {GameId} from '../../../src/contracts/product-catalog.mts';
import type {LibraryProduct} from './products';
import {bookGameArtwork as standardArtwork} from './book-artwork';
import th128 from '../../../docs/assets/game-covers/th128.png?url';

export const bookGameArtwork = (game: GameId) => game === 'th128' ? th128 : standardArtwork(game);
export const bookArtwork = (product: Pick<LibraryProduct, 'gameId'>) => bookGameArtwork(product.gameId);
