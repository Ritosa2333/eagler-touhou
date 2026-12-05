import {prepareTh075Resources} from '../../../launcher/scripts/prepare-th075-resources.mjs';
console.log(JSON.stringify(await prepareTh075Resources(process.argv.slice(2))));
