import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

const [upstream, ...options] = process.argv.slice(2);
if (!upstream) throw Error('Usage: node portable/generate-thprac.mjs <thprac_purple> [--check]');
const read = name => readFileSync(resolve(upstream, name), 'utf8').replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
const sourceDir = 'thprac/src/thprac/';
const source = read(sourceDir + 'thprac_th16.cpp');
const defs = JSON.parse(read(sourceDir + 'thprac_games_def.json'));
const versionHeader = read(sourceDir + 'thprac_version.h');
const version = Array.from({length:4}, (_, i) => versionHeader.match(new RegExp('#define THPRAC_VERSION_' + i + ' (\\d+)'))[1]).join('.');
const sha = createHash('sha256').update(source).digest('hex');
const banner = '// Generated from rueee/thprac master_2 (MIT), TH16 source SHA-256 ' + sha + '.\n';
const start = source.indexOf('    void ECLJump(');
const end = source.indexOf('    __declspec(noinline) void THSectionPatch()');
if (start < 0 || end <= start) throw Error('TH16 patch extraction boundary changed');
const patches = source.slice(start, end).replaceAll('__declspec(noinline) ', '').replaceAll('THPrac::TH16::', '')
  .replaceAll('th_sections_t', 'i32').replace('void THPatchSP(ECLHelper& ecl)\n    {\n        uint32_t spell_id = *(int32_t*)(0x4a57c8);',
    'void THPatchSP(ECLHelper& ecl, i32 spell_id)\n    {');
if (/GetMem|__declspec|0x4a57c8|THPrac::/.test(patches)) throw Error('Unmapped TH16 native address');

const glossary = Object.assign({}, ...Object.values(defs).map(game => game.glossary));
const groups = Object.assign({}, ...Object.values(defs).map(game => game.groups));
const entries = Object.entries(defs.th16.sections);
const main = source.indexOf('        bool SectionHasDlg(');
const dialogue = new Set([...source.slice(main, source.indexOf('        void SectionWidget()', main))
  .matchAll(/case (TH16_\w+):/g)].map(match => match[1]));
const tuple = labels => '{' + labels.map(label => JSON.stringify(label)).join(', ') + '}';
const names = (entry, rank) => {
  const label = Object.entries(entry).find(([key]) => key.startsWith('!') && key.includes('ENHLX'[rank]))?.[1];
  if (!label) return tuple(['', '', '']);
  return tuple(Array.isArray(label) ? label : glossary[label]);
};
let catalog = '#pragma once\nnamespace th16 {\nenum PracticeSection {\n';
for (const [index, [name]] of entries.entries()) catalog += '    ' + name + ' = ' + (index + 1) + ',\n';
catalog += '};\nstruct PracticeSectionInfo { int stage, group, order, bgm; bool spell, dialogue; const char* names[5][3]; };\n';
catalog += 'inline constexpr PracticeSectionInfo practice_sections[] = {\n';
for (const [key, value] of entries) {
  catalog += '    {' + [...value.appearance, value.bgm || 0, !!value.spell, dialogue.has(key)].join(', ') +
    ', {' + Array.from({length:5}, (_, rank) => names(value, rank)).join(', ') + '}},\n';
}
catalog += '};\ninline constexpr const char* practice_version = ' + JSON.stringify(version) + ';\n';
const groupNames = ['TH_MODE_SELECT','TH_STAGE_SELECT','TH_WARP_SELECT','TH_SPELL_PHASE2','TH_PHASE_INF_MODE','TH16_AUTUMN_SPELL',
  'TH16_SUBSEASON_1','TH16_SUBSEASON_2','IGI_DIFF','IGI_PL_16','IGI_PL_16S'];
for (const name of groupNames) {
  catalog += 'inline constexpr const char* practice_' + name + '[][3] = {\n' +
    groups[name].map(label => '    ' + tuple(glossary[label] || label) + ',\n').join('') + '};\n';
}
const tools = read('thprac/src/thprac/thprac_launcher_tools.cpp');
const keys = [...new Set([...tools.match(/\bTHPRAC_TOOLS_REACTION_\w+\b/g), ...source.match(/\b(?:TH|IGI_)[A-Z0-9_]+\b/g),
  'TH_ADV_FORCE_SHIFT_KEY','THPRAC_AUTO_SHOOT','TH_ADV_DISABLE_Z_KEY','TH_ADV_DISABLE_X_KEY','TH_ADV_DISABLE_SHIFT_KEY',
  'TH_ADV_DISABLE_C_KEY_SAMETIME','THPRAC_INFLIVES_MAP','TH_FACTOR_ACB','THPRAC_BACK','THPRAC_KB_OPEN',
  'THPRAC_KB_RECORD_START','THPRAC_KB_RECORD_STOP','THPRAC_FAST_RETRY','TH_FPS_ADJ','TH_FPS_FREE_ADJ',
  'TH_ADV_OPT_APPLY','TH_ABOUT_THPRAC','TH_ABOUT_AUTHOR','TH_ABOUT_WEBSITE','TH_ABOUT_SHOW_LICENCE','TH_ABOUT_HIDE_LICENCE',
  'THPRAC_INGAMEINFO_TH16_CRASH_BUGFIX'])];
for (const key of keys) {
  if (glossary[key]) catalog += 'inline constexpr const char* practice_' + key + '[3] = ' + tuple(glossary[key]) + ';\n';
}
const license = read('LICENCE');
catalog += 'inline constexpr const char* practice_license = ' + JSON.stringify(license) + ';\n}\n';
const bugfix = source.match(/unsigned char th16_spbugfix_ecl1\[448\] = \{([\s\S]*?)\};/)?.[1];
if (!bugfix || bugfix.match(/0x[0-9a-fA-F]{2}/g).length !== 448) throw Error('TH16 spell bug-fix bytecode changed');
const audioHooks = read(sourceDir + 'thprac_games_hooks.cpp');
const licenseStart = audioHooks.lastIndexOf('/***', audioHooks.indexOf(' * NAME: smbPitchShift.cpp'));
const licenseEnd = audioHooks.indexOf('*/', licenseStart) + 2;
const fft = audioHooks.slice(audioHooks.indexOf('void smbFft('), audioHooks.indexOf('void smbPitchShift(')).trim();
const pitchCode = audioHooks.slice(audioHooks.indexOf('void smbPitchShift('), audioHooks.indexOf('void smbPitchShift2('));
const state = pitchCode.slice(pitchCode.indexOf('    static float gInFIFO'), pitchCode.indexOf('    static long gRover'))
  .replaceAll('static float', 'float').replaceAll('MAX_FRAME_LENGTH', 'kWindow');
const processFrame = pitchCode.slice(pitchCode.indexOf('    double magn'), pitchCode.indexOf('    /* initialize our static arrays */'))
  .replaceAll('M_PI', 'kPi').replaceAll('    long i, k,', '    long k,');
const fftWork = pitchCode.slice(pitchCode.indexOf('        /* As long'), pitchCode.lastIndexOf('    }'))
  .replace('indata[i]', 'sample').replace('outdata[i] =', 'const float output =').replaceAll('M_PI', 'kPi');
if (licenseStart < 0 || licenseEnd <= licenseStart || !fftWork.includes('smbFft') || !fftWork.includes('const float output'))
  throw Error('Purple pitch source changed');
const pitchHeader = audioHooks.slice(licenseStart, licenseEnd) + '\n#pragma once\n#include <cmath>\n#include <cstring>\n\n' +
  'namespace th16::sdl {\nclass BgmPitch {\n    static constexpr int kWindow = 2048;\n' +
  '    static constexpr double kPi = 3.14159265358979323846;\n' + state + '    long gRover = 0;\n\n' +
  '    static ' + fft.replaceAll('M_PI','kPi').replaceAll('\n', '\n    ') + '\n\npublic:\n' +
  '    float sample_at_pitch(float sample, float pitchShift, float sampleRate) {\n' +
  '        constexpr long fftFrameSize = kWindow, osamp = 4;\n' + processFrame.trimEnd().split('\n').map(line => '    ' + line).join('\n') + '\n' +
  fftWork.trimEnd() + '\n        return output;\n    }\n};\n} // namespace th16::sdl\n';
const outputs = {
  'PracticePatches.inc': banner + patches + '\n    inline static constexpr u8 stage5_fix[] = {' + bugfix + '};\n',
  'PracticeCatalog.hpp': banner + catalog,
  'THPRAC-LICENSE.txt': license,
  '../sdl/BgmPitch.hpp': pitchHeader.replace(/[ \t]+$/gm, ''),
};
for (const [file, content] of Object.entries(outputs)) {
  const output = resolve(import.meta.dirname, '../web/cpp/game', file);
  if (options.includes('--check')) {
    if (readFileSync(output, 'utf8').replaceAll('\r\n', '\n') !== content) throw Error(file + ' differs from purple');
  } else writeFileSync(output, content);
}
