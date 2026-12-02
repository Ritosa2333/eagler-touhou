import { DEFAULT_BUILD_GAMES, FORMAL_PACKAGE_GAMES, FORMAL_RELEASE_GAMES } from "../lib/product-selection.mjs";

const selection = process.argv[2];
const games = selection === "--formal" ? FORMAL_RELEASE_GAMES
  : selection === "--downloadable" ? FORMAL_PACKAGE_GAMES : DEFAULT_BUILD_GAMES;
process.stdout.write(`${JSON.stringify(games)}\n`);
