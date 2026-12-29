import {resolve} from 'node:path';
import {startServer} from '../../../ports/th19/scripts/static-server.mjs';
import {directory} from './build.mjs';

startServer({host:process.env.TH19_HOST || '127.0.0.1', routes:[
  {prefix:'/tests/', directory:import.meta.dirname},
  {prefix:'/runtime/', directory:resolve(directory, 'runtime')},
  {prefix:'/', directory:resolve(import.meta.dirname, '../../../ports/th19')},
]});
