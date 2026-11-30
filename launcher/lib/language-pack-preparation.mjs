import { PRODUCT_CONTENT } from "./content-definition.mjs";

const TH16_LANGUAGE_PACK = Object.freeze({
  kind: "thcrap-runtime-compiler",
  inputMode: "archive",
  archive: "th16.dat",
  developmentEnv: "EAGLER_TH16_ARCHIVES",
  developmentFiles: Object.freeze(["th16.dat", "assets-ogg/th16.data"]),
  preparedArchive: "assets-ogg/th16.data",
});

export function languagePackPreparation(game) {
  return game === "th16" ? TH16_LANGUAGE_PACK : PRODUCT_CONTENT[game]?.hostPreparation?.languagePack;
}
