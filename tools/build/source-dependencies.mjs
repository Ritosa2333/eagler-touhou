import {resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

export const sourceDependencyTool=fileURLToPath(import.meta.url);

// A title's compiler closure may include the shared common owner. Other title
// sources, SDK headers and unrelated workspace files remain outside this scope.
export function isSourceDependency(root, name, common = resolve(root, '../../common')) {
  const path=resolve(root,name);
  if(path===sourceDependencyTool)return true;
  return [resolve(root), common].some(owner=>{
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
