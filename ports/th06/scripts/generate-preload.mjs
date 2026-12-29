// Both the launcher and the native reader must use exactly the historic offsets.
import {writeFileSync} from 'node:fs';
import {legacySlots} from '../../../common/contracts/legacy-preload-slots.mjs';

let offset = 0;
const rows = legacySlots.th06.map(([path, length]) => {
    const row = '    {' + JSON.stringify(path.slice(1)) + ', ' + offset + ', ' + length + '},';
    offset += length;
    return row;
});
writeFileSync(process.argv[2], [
    'constexpr struct { const char* name; size_t offset, size; } slots[] = {',
    ...rows,
    '};',
    'constexpr size_t preloadBytes = ' + offset + ';',
    '',
].join('\n'));
