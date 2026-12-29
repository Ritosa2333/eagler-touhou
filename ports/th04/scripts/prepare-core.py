"""Prepare the audited js-dos archives in an isolated native build tree."""
from pathlib import Path
import hashlib
import shutil
import sys
import tarfile

# Same two upstream revisions as web/vendor/dosbox-x/NOTICE.md. These hashes
# identify https://codeload.github.com/js-dos/<project>/tar.gz/<revision>.
emulators, dosbox, destination = map(Path, sys.argv[1:])
sources = (
    (emulators, 'emulators', '6bbf0925d221a7304ea8e0dda1e89b8dc01569b2',
     '9b7354c2cc853681b99eb288bcdc7e5e0ff7fd2e821485c9b20c12472fbc822e'),
    (dosbox, 'dosbox-x', '788fde99d3d451eab3621009186e5abe516f2b9c',
     'e72d7c1ec66ae254b3290b859c3083016812c51f95d05b4466be1584fca7d4c4'),
)
for archive, project, revision, digest in sources:
    if hashlib.sha256(archive.read_bytes()).hexdigest() != digest:
        raise SystemExit(f'Expected js-dos/{project} {revision} tar.gz ({digest})')

def replace(file, old, new):
    text = file.read_text()
    if text.count(old) != 1:
        raise SystemExit(f'Unexpected source at {file}: {old}')
    file.write_text(text.replace(old, new))

staging = destination.with_name('jsdos-preparing')
if staging.exists():
    shutil.rmtree(staging)
staging.mkdir(parents=True)
for archive, project, revision, digest in sources:
    with tarfile.open(archive, 'r:gz') as tar:
        tar.extractall(staging, filter='data')
    path = staging / f'{project}-{revision}'
    if project == 'emulators':
        root = staging / 'source'
        path.rename(root)
    else:
        dest = root / 'native/dosbox-x'
        if dest.exists():
            dest.rmdir()
        path.rename(dest)

# Link only the js-dos backend. The shared events file uses the corresponding
# PC-98 CPU declarations, just as in prepare_native_scheduler.py.
source = root / 'native/jsdos'
replace(source / 'jsdos-events.cpp', '../dosbox/include/cpu.h', '../dosbox-x/include/cpu.h')
replace(source / 'jsdos-timer.cpp', 'double now() {',
        'extern double th04_clock();\ndouble now() {\n    return th04_clock();')
sleep = source / 'jsdos-asyncify.cpp'
text = sleep.read_text()
start = text.index('  while (paused) {', text.index('extern "C" void asyncify_sleep('))
end = text.index('#endif', start)
sleep.write_text(text[:start] + '''  th04_wait(ms, nonSkippable);
''' + text[end:])
replace(sleep, 'extern "C" void asyncify_sleep(',
        'extern void th04_wait(unsigned, bool);\nextern "C" void asyncify_sleep(')
target = root / 'targets/dosbox-x-sdl2.cmake'
text = target.read_text()
target.write_text(text[:text.index('add_library(libdosbox-x-sdl2')] +
                  text[text.index('add_library(libdosbox-x-jsdos'):text.index('target_include_directories(libdosbox-x-sdl2')] +
                  text[text.index('target_include_directories(libdosbox-x-jsdos'):text.index('if (GL4ES)')])
if destination.exists():
    shutil.rmtree(destination)
root.rename(destination)
staging.rmdir()
