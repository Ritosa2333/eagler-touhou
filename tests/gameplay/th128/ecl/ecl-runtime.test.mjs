import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

const sanitize = process.env.TH128_ECL_SANITIZE === '1';

function build(sources, flags = []) {
  return compileWasm(sources, ['-std=c++17', ...warnings, '-fexceptions', ...rawFiles, '-sASSERTIONS=2', ...flags, ...(sanitize ? ubsan : [])]);
}

function actualFiles() {
  const catalogFile = path.join(root, 'local/catalog.json');
  assert.ok(fs.existsSync(catalogFile), 'local/catalog.json is required; import original assets first');
  const catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
  const manifestFile = path.resolve(path.dirname(catalogFile), catalog.variants.ja.manifest);
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const names = manifest.files.filter(entry => entry.name.endsWith('.ecl')).map(entry => entry.name);
  assert.equal(names.length, 33);
  return names.map(name => path.resolve(path.dirname(manifestFile), 'raw', name));
}

test('bounded C++ ECL reader: synthetic corrupt inputs and all actual resources', () => {
  const output = build([path.join(import.meta.dirname, 'ecl-program.cpp'), 'src/ecl/EclProgram.cpp']);
  assert.match(runWasm(output), /PASS ECL reader synthetic/);
  assert.match(runWasm(output, actualFiles()), /33 files, 1459 subroutines, 49097 instructions/);
});

test('bounded C++ ECL VM: numeric/control/host faults and actual main fail-stop', () => {
  const output = build([path.join(import.meta.dirname, 'ecl-vm.cpp'), 'src/ecl/EclProgram.cpp', 'src/ecl/EclVm.cpp']);
  assert.match(runWasm(output), /PASS ECL explicit host acceptance/);
  assert.match(runWasm(output, actualFiles()), /16 actual mains stop explicitly at opcode 402 offset 20, before 22/);
});

test('C++ ECL API with an exception-disabled nonthrowing host', () => {
  const output = build([path.join(import.meta.dirname, 'ecl-noexceptions.cpp'), 'src/ecl/EclProgram.cpp', 'src/ecl/EclVm.cpp'], ['-fno-exceptions']);
  assert.match(runWasm(output), /PASS ECL exception-disabled host contract/);
});

test('ECL include linkage and explicit typed game reference providers',()=>{
  const output=build([path.join(import.meta.dirname, 'ecl-link.cpp'),'src/ecl/EclProgram.cpp','src/ecl/EclVm.cpp']);
  assert.match(runWasm(output,actualFiles()),/all 16 actual stages link/);
});
