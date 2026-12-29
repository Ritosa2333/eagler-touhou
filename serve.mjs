import {fileURLToPath} from 'node:url';
import {startServer} from './scripts/static-server.mjs';
startServer({host:process.env.TH19_HOST,routes:[
 {prefix:'/',directory:fileURLToPath(new URL('.',import.meta.url))},
]});
