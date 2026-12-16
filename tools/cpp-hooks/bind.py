"""Compile annotated callbacks into a separate translation unit, never the game input."""
import argparse
from functools import lru_cache
import os
import re
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent

@lru_cache(maxsize=None)
def compiler_environment(compiler):
    info = subprocess.run([compiler, "-v", "-E", "-x", "c++", "-"], input=b"",
                          capture_output=True, check=True, env={**os.environ, "LC_ALL": "C"})
    target = None
    headers = []
    for line in os.fsdecode(info.stderr).splitlines():
        if line.startswith("Target: "):
            target = line.split(":", 1)[1].strip()
        if line.startswith(" ") and Path(line.strip()).is_dir():
            path = Path(line.strip()).resolve()
            # The AST runs in Clang. Use its own intrinsics, including when the
            # target's libstdc++ is supplied by a Debian cross-compiler.
            if not any(part in path.as_posix() for part in ("/lib/gcc/", "/lib/gcc-cross/")):
                headers.extend(("-isystem", str(path)))
    return target, headers


def clang_options(tool, src, flags, compiler):
    resources = list((tool.parent.parent / "lib/clang").glob("*/include/stddef.h"))
    resource = os.environ.get("CLANG_RESOURCE_DIR")
    if not resource and len(resources)==1:
        resource = str(resources[0].parents[1])
    target, host = compiler_environment(compiler)
    # Keep target selection private to libclang. The dependency pass uses
    # the target compiler itself and GCC does not accept Clang's --target.
    if target and not any(arg in ("-target", "--target") or arg.startswith("--target=") for arg in flags):
        flags = [*flags, "--target=" + target]
    options = ["-std=c++20", "-DCPP_HOOKS_WEAVING", "-Werror=ignored-attributes",
               "-I" + str(src.parent), "-I" + str(HERE), *flags, *host]
    if resource:
        options.append("-resource-dir=" + str(resource))
    return options


def bind(tool, src, headers, flags, compiler="g++"):
    options = clang_options(tool, src, flags, compiler)
    prefix = f"#define MOD_UNIT_{src.stem} 1\n"
    prefix += '#include "hooks.hpp"\n'
    prefix += "".join(f'#include "{name}"\n' for name in headers)
    prefix += f"#undef MOD_UNIT_{src.stem}\n"
    return prefix.encode() + src.read_bytes(), [tool, "typed", src.name], options


def route(index, hosts, tool, flags, compiler):
    # Only prefilter by token. Clang resolves fully qualified definitions,
    # then the typed pass checks the selector, capture types and exact hit count.
    cache = {}
    sources = {path: path.read_bytes() for path in hosts}
    chunks = index.decode().split("// hook-target ")
    if chunks[0].strip() or len(chunks) == 1:
        raise ValueError("invalid or empty hook index")
    output = []
    for chunk in chunks[1:]:
        target, declaration = chunk.split("\n", 1)
        target = target.removeprefix("::").strip()
        parts = target.split("::")
        matches = []
        for path, data in sources.items():
            if not all(part.encode() in data for part in parts[-2:]):
                continue
            if path not in cache:
                cmd = [tool, "definitions", path, *clang_options(tool, path, flags, compiler)]
                cache[path] = subprocess.check_output(cmd).decode().splitlines()
            if target in cache[path]:
                matches.append(path)
        if len(matches) != 1:
            raise ValueError(f"{target}: expected one definition, found {len(matches)} in {matches}")
        unit = matches[0].stem
        if sum(path.stem == unit for path in sources) != 1:
            raise ValueError(f"ambiguous compilation unit: {unit}")
        output.append(f"#ifdef MOD_UNIT_{unit}\n{declaration}#endif\n")
    return "".join(output).encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tool", type=Path)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--members", action="append", default=[], metavar="CLASS=FRAGMENT",
                        help="add a C++ class-body fragment to a generated header")
    parser.add_argument("--depfile", type=Path)
    parser.add_argument("--header", action="append", default=[])
    parser.add_argument("--plugin", type=Path, action="append", default=[], help="additional plugin, in injection order")
    parser.add_argument("--host", type=Path, action="append")
    parser.add_argument("--cxx", default="g++")
    parser.add_argument("--gate", help="Fully qualified host boolean guarding this plugin")
    opts, flags = parser.parse_known_args()
    if opts.gate is not None and not re.fullmatch(r"(?:::[A-Za-z_]\w*)+", opts.gate):
        parser.error("--gate must be a fully qualified name")
    src, out = opts.source.resolve(), opts.output.resolve()
    inputs = [src, *opts.plugin, *(opts.host or []), *map(Path,opts.header)]
    members = []
    for spec in opts.members:
        target, sep, path = spec.partition("=")
        fragment = Path(path).resolve()
        if not sep or not fragment.is_file() or not re.fullmatch(r"(?:[a-zA-Z_]\w*::)*[a-zA-Z_]\w*",target):
            parser.error("expected qualified class and an existing fragment")
        inputs.append(fragment)
        members.extend([target, fragment])
    if members and (opts.host or opts.header or opts.gate or opts.plugin or opts.depfile):
        parser.error("member weaving is a separate header generation step")
    if opts.plugin and not opts.host:
        parser.error("--plugin requires --host")
    if any(v.resolve() == out for v in inputs):
        parser.error("output must not overwrite the original unit")
    tool = opts.tool.resolve()
    if members:
        cmd = [tool, "members", src, str(len(opts.members)), *members,
               *clang_options(tool, src, flags, opts.cxx)]
    elif not opts.host and opts.header:
        code, cmd, args = bind(tool, src, opts.header, flags, opts.cxx)
    elif not opts.host:
        parser.error("provide --header or --host")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=out.parent, suffix=".input.cpp", delete=False) as temp:
        stage = Path(temp.name)
    try:
        if members:
            stage.write_bytes(subprocess.check_output(cmd))
            os.replace(stage, out)
            return
        if opts.host:
            plugins = [src, *opts.plugin]
            index = b"".join(subprocess.check_output(
                [tool, "index", unit, "-DCPP_HOOKS_INDEXING", *clang_options(tool, unit, flags, opts.cxx)]
            ) for unit in plugins)
            index = route(index, opts.host, tool, flags, opts.cxx)
            if opts.depfile:
                subprocess.run([opts.cxx, "-std=c++20", "-MM", "-MT", str(out), "-MF",
                                opts.depfile, "-DCPP_HOOKS_INDEXING", "-I"+str(HERE), *flags, *plugins], check=True)
            stage.write_bytes(index)
            os.replace(stage, out)
            return
        stage.write_bytes(code)
        if opts.gate:
            cmd = [opts.tool.resolve(), "typed-gated", src.name, stage, opts.gate]
        else:
            cmd.append(stage)
        run = subprocess.run([*cmd, *args], stdout=subprocess.PIPE)
        if run.returncode:
            raise SystemExit(run.returncode)
        if opts.depfile:
            # Track included game and plugin headers, never the disposable input.
            subprocess.run([opts.cxx, "-std=c++20", "-MM", "-MT", str(out),
                            "-MF", opts.depfile, "-I" + str(src.parent), "-I" + str(HERE),
                            *flags, "-x", "c++", "-"], input=code, check=True)
        stage.write_bytes(run.stdout.replace(b"\r\n", b"\n"))
        os.replace(stage, out)
    finally:
        stage.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
