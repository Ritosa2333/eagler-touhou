import {resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

export const sourceDependencyTool=fileURLToPath(import.meta.url);

// Only inventory files the compiler read from the title, common or an
// explicitly selected source tree. SDK headers still affect object reuse.
export function isSourceDependency(root, name, common = resolve(root, '../../common'), extraRoots = []) {
  const path=resolve(root,name);
  if(path===sourceDependencyTool)return true;
  return [resolve(root), common, ...extraRoots].some(owner=>{
    const relativeName=relative(owner,path);
    return relativeName!=='..'&&!relativeName.startsWith('..'+sep)&&!isAbsolute(relativeName);
  });
}

// Clang's Make depfiles escape drive colons and spaces, but Windows directory
// separators remain backslashes. Decode Make escapes without deleting those.
export function parseMakeDependencies(contents) {
  const logical = contents.replace(/\\\r?\n/g, '');
  if (!logical.startsWith('source:')) throw Error('Unexpected Clang dependency target');
  const body = logical.slice('source:'.length);
  return (body.match(/(?:\\.|[^\s])+/g) ?? []).map(token =>
    token.replace(/\\([\\ \t:#])/g, '$1').replace(/\$\$/g, '$'));
}
