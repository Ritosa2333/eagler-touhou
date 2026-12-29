import {fileURLToPath} from 'node:url';
import {startServer} from './scripts/static-server.mjs';
startServer({host:process.env.TH19_HOST,routes:[
 {prefix:'/tests/',directory:fileURLToPath(new URL('../../tests/th19/browser/',import.meta.url))},
 {prefix:'/',directory:fileURLToPath(new URL('.',import.meta.url))},
]});
