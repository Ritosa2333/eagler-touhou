import type {GameId} from '../../../src/contracts/product-catalog.mts';
import type {LibraryProduct} from './products';
import {bookGameArtwork as standardArtwork} from './book-artwork';
import th16 from '../../../docs/assets/game-covers/thumbnails/th16.jpg?url';

export const bookGameArtwork = (game: GameId) => game === 'th16' ? th16 : standardArtwork(game);
export const bookArtwork = (product: Pick<LibraryProduct, 'gameId'>) => bookGameArtwork(product.gameId);
