// Project only the browser game-audio surface. Normal Replay/save/practice UI shares the
// source file but has no owner in the co-op runtime; never copy its dynamic import closure.
export function projectCoopAudio(source,parse){
 const ast=parse(source,{sourceType:'module',ecmaVersion:'latest'}),imports=['../resource-fetch.mjs','./music-output.mjs','./game-audio-mix.mjs'];
 const want=['StageMusic','directSoundPanGains','SoundIdentityHost','originalSoundPCM','GameSoundQueue'];
 const records=ast.body.filter(node=>node.type==='ImportDeclaration'?imports.includes(node.source.value):want.includes((node.declaration??node).id?.name));
 if(records.length!==imports.length+want.length||imports.some(path=>records.filter(node=>node.type==='ImportDeclaration'&&node.source.value===path).length!==1)||
    want.some(name=>records.filter(node=>(node.declaration??node).id?.name===name).length!==1))throw Error('Original game audio surface changed');
 return records.map(node=>source.slice(node.start,node.end)).join('\n')+'\n';
}
