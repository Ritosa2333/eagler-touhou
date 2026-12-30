// Compile the host implementation with small stand-ins for platform objects.
export function definition(source, name) {
  const start = source.search(new RegExp('(?:bool|void)\\s+' + name + '\\s*\\([^;{}]*\\)\\s*(?:const\\s*)?\\{'));
  if (start >= 0) {
    let depth = 1;
    for (let i = source.indexOf('{', start) + 1; i < source.length; ++i) {
      if (source[i] === '{') ++depth;
      if (source[i] === '}' && !--depth) return source.slice(start, i + 1);
    }
  }
  throw Error('Missing input function ' + name);
}
