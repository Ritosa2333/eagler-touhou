import {createReadStream} from 'node:fs';
import {readFile, stat, mkdir, rename, writeFile, open} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {pipeline} from 'node:stream/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {readRetailArchive, readRetailBgmIndex, parseBgmTracks} from '../../../common/browser/touhou-archive.mjs';

// This offline equivalent of the shared browser importer reads the native index;
// no guessed durations or offsets, and no unpacked game graphics are produced.
export async function convertMusic(datPath, bgmPath, output, {ffmpeg = process.env.FFMPEG || 'ffmpeg', signal} = {}) {
  const dat = new Blob([await readFile(datPath)]), size = (await stat(bgmPath)).size;
  const fd = await open(bgmPath, 'r');
  const header = Buffer.alloc(16);
  try {await fd.read(header, 0, 16, 0);} finally {await fd.close();}
  if (header.toString('ascii', 0, 4) !== 'ZWAV' || header.readUInt32LE(4) !== 1) throw Error('Not a supported original thbgm.dat');
  const tracks = parseBgmTracks(await readRetailBgmIndex(dat, 'th143', await readRetailArchive(dat, 'th143')), size);
  await mkdir(output, {recursive: true});
  const manifest = {schema: 'th143/ogg-conversion/1', sampleRate: 44100, channels: 2, tracks: []};
  for (const track of tracks) {
    signal?.throwIfAborted();
    const target = resolve(output, track.name), temp = target + '.partial';
    const loopStart = track.intro / 4, loopEnd = track.length / 4;
    const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', '44100', '-ac', '2', '-i', 'pipe:0',
      '-c:a', 'libvorbis', '-q:a', '6', '-metadata', `LOOPSTART=${loopStart}`, '-metadata', `LOOPEND=${loopEnd}`, '-f', 'ogg', temp];
    const child = spawn(ffmpeg, args, {windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'], signal});
    let error = ''; child.stderr.on('data', data => error += data);
    const completion = new Promise((yes, no) => {child.on('error', no); child.on('exit', code => code === 0 ? yes() : no(Error(`ffmpeg: ${error || code}`)));});
    await Promise.all([pipeline(createReadStream(bgmPath, {start: track.offset, end: track.offset + track.length - 1}), child.stdin), completion]);
    const bytes = await readFile(temp);
    if (bytes.toString('ascii', 0, 4) !== 'OggS') throw Error('Encoder did not produce OGG');
    await rename(temp, target);
    manifest.tracks.push({file: track.name, frames: loopEnd, loopStart, loopEnd, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')});
    console.log(`OGG ${track.name}: ${loopEnd} samples, loop ${loopStart}..${loopEnd}`);
  }
  await writeFile(resolve(output, 'loops.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const [dat, bgm, output] = process.argv.slice(2);
  if (!dat || !bgm || !output) throw Error('Usage: node convert-music.mjs th143.dat thbgm.dat output-directory');
  await convertMusic(resolve(dat), resolve(bgm), resolve(output));
}
