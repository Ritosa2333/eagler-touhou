// Extract only the desktop runtime files from an existing verified TH05 pack.
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {decodeContent} from '../web/data.mjs';

const [source='artifacts/content/th05.data', output='artifacts/native']=process.argv.slice(2);
const files=await decodeContent(await readFile(source));
await mkdir(join(output,'se'),{recursive:true});
for(const [path,data] of files){
    if(/^(kaiki[12]\.dat|zun\.com|music\.dat|practice\.bmp|replay\.bmp|se\/s[0-9]{2}\.wav)$/.test(path))
        await writeFile(join(output,path),data);
}
