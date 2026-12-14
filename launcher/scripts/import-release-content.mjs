// Evaluate the public DATA declarations from one Git revision, without reading
// generated contracts or resource bodies from the operator's workstation.
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function contentAtRevision(git, revision) {
  const root = await mkdtemp(join(tmpdir(), 'launcher-content-'));
  try {
    await mkdir(join(root, 'contracts'));
    await writeFile(join(root, 'contracts/product-catalog.mjs'), git('show', revision + ':common/contracts/product-catalog.mjs'));
    // Historical declarations use authored format constants, not workstation
    // contract builds. Old revisions may predate this format dependency.
    const format = git('ls-tree', '--name-only', revision, 'common/formats/th075-content.mjs').trim();
    if (format) await writeFile(join(root, 'contracts/th075-content.mjs'), git('show', revision + ':' + format));
    const files = git('ls-tree', '--name-only', '-r', revision, 'launcher/lib').trim().split('\n')
      .filter(file => /^launcher\/lib\/(?:content-definition|[a-z0-9-]+-layout)\.mjs$/.test(file));
    for (const file of files) await writeFile(join(root, basename(file)), git('show', revision + ':' + file));
    return (await import(pathToFileURL(join(root, 'content-definition.mjs')).href)).PRODUCT_CONTENT;
  } finally {
    await rm(root, {recursive: true, force: true});
  }
}
