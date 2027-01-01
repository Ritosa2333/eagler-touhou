import { parseStoredZip, readStoredZipEntry } from "./stored-zip.mjs";
import { validatePackageDescriptor } from "./package-descriptor.mjs";
import { packageMimeType } from "./package-store.mjs";

export const PACKAGE_ZIP_DESCRIPTOR = "package.json";
const textDecoder = new TextDecoder("utf-8", { fatal: true });

async function readPackageZipIndex(blob) {
  if (!(blob instanceof Blob)) throw new Error("Package ZIP must be a Blob");
  const entries = await parseStoredZip(blob);
  const descriptorEntry = entries.get(PACKAGE_ZIP_DESCRIPTOR);
  if (!descriptorEntry) throw new Error(`Package ZIP is missing ${PACKAGE_ZIP_DESCRIPTOR}`);
  let descriptor;
  try {
    descriptor = JSON.parse(textDecoder.decode(await readStoredZipEntry(blob, descriptorEntry)));
  } catch (error) {
    throw new Error(`invalid Package Descriptor JSON: ${error?.message || error}`);
  }
  validatePackageDescriptor(descriptor);
  return { descriptor, entries };
}

// Published archives must be self-contained. Interactive import may reuse
// installed files or import selected components from a larger archive.
export async function verifyOfflinePackageIndex(blob, expectedGame) {
  const { descriptor, entries } = await readPackageZipIndex(blob);
  if (descriptor.game !== expectedGame) {
    throw new Error(`${expectedGame}: package game mismatch: ${descriptor.game}`);
  }
  const declared = new Set([PACKAGE_ZIP_DESCRIPTOR, ...Object.values(descriptor.files).map(file => file.source)]);
  for (const name of entries.keys()) {
    if (!declared.has(name)) throw new Error(`${expectedGame}: undeclared file ${name}`);
  }
  for (const [fileId, declaration] of Object.entries(descriptor.files)) {
    const entry = entries.get(declaration.source);
    if (!entry) throw new Error(`${expectedGame}: package is missing declared file ${fileId}`);
    if (entry.uncompressedSize !== declaration.bytes) throw new Error(`${expectedGame}: byte length mismatch for ${fileId}`);
  }
  return { descriptor, entries };
}

export async function parsePackageZip(blob) {
  const { descriptor, entries } = await readPackageZipIndex(blob);
  const files = new Map();
  for (const [fileId, declaration] of Object.entries(descriptor.files)) {
    const entry = entries.get(declaration.source);
    if (!entry) continue;
    const payload = await readStoredZipEntry(blob, entry);
    files.set(fileId, {
      fileId,
      declaration,
      blob: new Blob([payload], { type: packageMimeType(declaration.source) }),
      bytes: payload.length,
    });
  }
  return { descriptor, files, entries };
}
