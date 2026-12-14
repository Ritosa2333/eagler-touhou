import 'package:material_ui/material_ui.dart';

/// Painted loading scenes from the launcher on `main`.
class LoadingActor {
  const LoadingActor(this.asset, this.x, this.y, {this.size = 48, this.action});

  final String asset;
  final double x;
  final double y;
  final double size;
  final String? action;
}

class LoadingSceneArt {
  const LoadingSceneArt({
    required this.id,
    required this.background,
    required this.cast,
    required this.land,
    this.foreground,
    this.lid,
    this.pluck,
    this.drift,
    this.breathe,
    this.driftLate,
  });

  final String id;
  final String background;
  final String? foreground;
  final String? lid;
  final String? pluck;
  final String? drift;
  final String? breathe;
  final String? driftLate;
  final List<LoadingActor> cast;
  final Color land;
}

List<LoadingSceneArt> loadingScenes(Brightness brightness) {
  final light = brightness == Brightness.light;
  return [_shrine(light), _forest(light), _courtyard(light), _lake(light)];
}

LoadingSceneArt _shrine(bool light) {
  final ink = _ink(
    ink: light ? '#aa8799' : '#272132',
    land: light ? '#c6aac0' : '#4c3a57',
    line: light ? '#876180' : '#896c8b',
    gate: light ? '#a54450' : '#bd5b5c',
    moon: light ? '#f8d9a0' : '#ffe2b0',
    glow: light ? '#aa602a' : '#ffc580',
    halo: '#c17554',
  );
  return LoadingSceneArt(
    id: 'shrine',
    land: ink.land,
    cast: const [
      LoadingActor('assets/loading/reimu.svg', 219, 138, action: 'search'),
    ],
    background: _svg(
      [
        _halo(ink, 337, 59, 47),
        _disc(ink.moon, 337, 59, 29),
        _mountains(ink),
        _mist(ink),
        _fill(ink.ink, 'M0 180q62-34 134-5l54 11 104-3q117-24 188-3v25H0Z'),
        _stroke(
          ink.line,
          'M130 204h220m-200-10h180m-162-10h144m-126-10h108m-90-10h72',
        ),
        _fill(
          ink.gate,
          'M189 79h10l-6 94h-10Zm92 0h10l6 94h-10ZM177 101h126v7H177Zm59-23h8v25h-8ZM166 70q74 15 148 0l-5 11q-69 12-138 0Z',
        ),
        _stroke(
          ink.line,
          'M199 107q41 19 82 0m-64 6-3 10 8-3-2 10m41-17 3 10-8-3 2 10',
        ),
        _lantern(ink, 78, 179),
        _lantern(ink, 402, 179),
      ].join(),
    ),
    drift: _svg(
      _dots(ink.glow, const [
        (146, 112, 2.0),
        (296, 150, 1.5),
        (394, 124, 2.0),
      ]),
    ),
    foreground: _svg(
      [
        _shape(ink.gate, ink.line, 'M233 160h48l-4 22h-40Z'),
        _fill(ink.ink, 'm235 160 2-5h39l3 5Z'),
        _stroke(
          ink.line,
          'M242 165l2 12m6-12 1 12m6-12v12m7-12-1 12m8-12-2 12',
        ),
      ].join(),
    ),
    lid: _svg(
      [
        _shape(ink.wood, ink.line, 'm233 160 4-7h39l5 7Z'),
        _stroke(ink.line, 'M242 156h28'),
      ].join(),
    ),
  );
}

LoadingSceneArt _forest(bool light) {
  final ink = _ink(
    ink: light ? '#719381' : '#1d3329',
    land: light ? '#aac6a7' : '#3c604f',
    line: light ? '#53755e' : '#7e9a70',
    moon: light ? '#fff0c6' : '#ffe8bc',
    glow: light ? '#846d0f' : '#e6d37b',
    halo: '#749454',
    petal: light ? '#bd5546' : '#cb735f',
  );
  return LoadingSceneArt(
    id: 'forest',
    land: ink.land,
    cast: const [
      LoadingActor('assets/loading/marisa.svg', 220, 150, action: 'forage'),
    ],
    background: _svg(
      [
        _halo(ink, 259, 92, 75),
        _mountains(ink),
        _mist(ink),
        _fill(ink.ink, 'M0 182q94-29 175-6t166-4q85-21 139 5v27H0Z'),
        _cedar(ink, 54, 177, 1.68),
        _cedar(ink, 98, 172, 1.15),
        _cedar(ink, 146, 174, .85),
        _cedar(ink, 341, 171, .98),
        _cedar(ink, 391, 171, 1.28),
        _cedar(ink, 442, 180, 1.7),
        _stroke(
          ink.line,
          'M123 200h37m9 0h24m85 3h38m-174-19 4-7m0 7 7-5m162 9 3-9m0 10 6-6',
          opacity: .65,
        ),
      ].join(),
    ),
    breathe: _svg(
      _dots(ink.glow, const [(172, 97, 2.0), (318, 118, 1.5), (282, 73, 2.0)]),
    ),
    foreground: _svg(
      [
        _shape(ink.wood, ink.line, 'M184 178h19l-3 9h-13Zm3 0q4-14 13 0Z'),
        _mushroom(ink, 249, 187, .74),
        _mushroom(ink, 278, 184, .63),
      ].join(),
    ),
    pluck: _svg(_mushroom(ink, 257, 177, 1)),
  );
}

LoadingSceneArt _courtyard(bool light) {
  final ink = _ink(
    ink: light ? '#ad96b8' : '#2e223d',
    land: light ? '#c3abce' : '#48355d',
    line: light ? '#89719c' : '#9879ac',
    gate: light ? '#855ca2' : '#8a5ca2',
    moon: light ? '#ffebff' : '#f8ccff',
    glow: light ? '#8860bb' : '#d6b5ff',
    halo: '#9b5bd2',
    petal: light ? '#bb436c' : '#ee9caf',
  );
  return LoadingSceneArt(
    id: 'courtyard',
    land: ink.land,
    cast: const [
      LoadingActor('assets/loading/youmu.svg', 179, 156),
      LoadingActor('assets/loading/yuyuko.svg', 280, 123),
    ],
    background: _svg(
      [
        _halo(ink, 313, 64, 58),
        _disc(ink.moon, 313, 64, 24),
        _mountains(ink),
        _fill(
          ink.ink,
          'M216 96h130v54H216Zm-12 52h152v9H204Zm-198 36q73-23 148-3t182-14q75-7 144 15v21H6Z',
        ),
        _fill(
          ink.gate,
          'M196 98q24-8 41-32h90q10 17 38 32Zm27 4h5v45h-5Zm45 0h5v45h-5Zm69 0h5v45h-5Z',
        ),
        _stroke(
          ink.line,
          'M207 101h146m-141 49h137m-133 12h124m-131 6h117m-125 6h111m-116 6h100m-261 15h87m218-1h63',
        ),
        _fill(ink.wood, 'm85 181 2-66-24-32 6-6 24 24 21-28 7 6-19 38 6 63Z'),
        _fill(
          ink.gate,
          'M42 88q-17-21 9-33 6-23 35-18 27-16 50 7 28 1 29 26-1 18-31 19-10 15-35 6-37 9-57-7Z',
        ),
        _stroke(ink.line, 'M50 69q27-24 48-9m1 16q17-22 47-16', opacity: .65),
      ].join(),
    ),
    drift: _svg(
      [
        '<path fill="${ink.moon}" opacity=".65" d="M145 143q-9-6-5-15-9 4-11 11-3 12 11 12 7 0 10-8Z"/>',
        _petal(ink, 135, 117, 4, -27),
        _petal(ink, 163, 101, 4, -22),
        _petal(ink, 312, 124, 3, -22),
        _petal(ink, 351, 145, 4, -30),
      ].join(),
    ),
  );
}

LoadingSceneArt _lake(bool light) {
  final ink = _ink(
    ink: light ? '#7da6a2' : '#142d35',
    land: light ? '#a1c9c4' : '#25434c',
    line: light ? '#567f80' : '#6c9d9b',
    moon: light ? '#f7fff4' : '#def3e0',
    glow: light ? '#667526' : '#d2eb98',
    halo: '#a0cd8c',
  );
  return LoadingSceneArt(
    id: 'lake',
    land: ink.land,
    cast: const [
      LoadingActor('assets/loading/daiyousei.svg', 179, 128),
      LoadingActor('assets/loading/cirno.svg', 300, 153),
    ],
    background: _svg(
      [
        _halo(ink, 240, 66, 66),
        _disc(ink.moon, 240, 66, 33),
        _mountains(ink),
        _fill(
          ink.ink,
          'M0 171q35-18 86 0H0Zm480 0q-35-18-86 0h86ZM0 206q50-9 99 10H0Zm480 0q-50-9-99 10h99Z',
        ),
        _mist(ink),
        _stroke(
          ink.line,
          'M75 184h48m18 0h53m22-9h52m-75 15h99m-61 8h89m-98 8h39m64-18h73m-253 14h40M42 196h41m314 0h44',
        ),
        _stroke(
          ink.line,
          'M13 213q13-19 4-29m10 29q0-22 12-30m-5 31q11-14 17-13m416 12q-13-19-4-29m-10 29q0-22-12-30m5 31q-11-14-17-13',
          opacity: .65,
        ),
        _shape(ink.floe, ink.line, 'm273 174 30-6 27 6 10 8-20 5-40-2-17-5Z'),
        _stroke(ink.line, 'm287 180 15-4 14 2 7-2'),
      ].join(),
    ),
    drift: _svg(
      _fill(
        ink.floe,
        'm326 145 4-8 4 8-4 5Zm15 10 3-5 3 5-3 4Zm-1-22 2-4 2 4-2 3Z',
      ),
    ),
    breathe: _svg(
      _dots(ink.glow, const [
        (62, 145, 2.5),
        (156, 114, 2.0),
        (315, 127, 2.0),
        (427, 154, 2.5),
      ]),
    ),
    driftLate: _svg(
      _dots(ink.glow, const [(121, 98, 1.5), (350, 93, 1.5), (384, 130, 2.0)]),
    ),
  );
}

class _Ink {
  const _Ink({
    required this.ink,
    required this.land,
    required this.landHex,
    required this.line,
    required this.gate,
    required this.moon,
    required this.glow,
    required this.halo,
    required this.petal,
    required this.wood,
    required this.floe,
  });

  final String ink;
  final Color land;
  final String landHex;
  final String line;
  final String gate;
  final String moon;
  final String glow;
  final String halo;
  final String petal;
  final String wood;
  final String floe;
}

_Ink _ink({
  required String ink,
  required String land,
  required String line,
  required String moon,
  required String glow,
  required String halo,
  String gate = '#bd5b5c',
  String petal = '#ee9caf',
  String wood = '#795141',
  String floe = '#74b8c9',
}) {
  return _Ink(
    ink: ink,
    land: _color(land),
    landHex: land,
    line: line,
    gate: gate,
    moon: moon,
    glow: glow,
    halo: halo,
    petal: petal,
    wood: wood,
    floe: floe,
  );
}

Color _color(String hex) =>
    Color(0xFF000000 | int.parse(hex.substring(1), radix: 16));

String _svg(String body) =>
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 226">$body</svg>';

String _fill(String color, String d) => '<path fill="$color" d="$d"/>';

String _stroke(String color, String d, {double opacity = 1}) =>
    '<path fill="none" stroke="$color" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" opacity="$opacity" d="$d"/>';

String _shape(String fill, String stroke, String d) =>
    '<path fill="$fill" stroke="$stroke" stroke-width="1" stroke-linejoin="round" d="$d"/>';

String _disc(String color, double x, double y, double r) =>
    '<circle fill="$color" cx="$x" cy="$y" r="$r"/>';

String _halo(_Ink ink, double x, double y, double r) =>
    '<circle fill="${ink.halo}" fill-opacity="0.18" cx="$x" cy="$y" r="$r"/>';

String _mountains(_Ink ink) =>
    '<path fill="${ink.landHex}" opacity=".58" d="M0 154 61 120 101 137 174 95 240 134 310 104 375 141 422 117 480 148V188H0Z"/>';

String _mist(_Ink ink) => _stroke(
  ink.line,
  'M16 155H97m22 0h49m153-2h70m16 0h52M39 171h84m247 0h78',
  opacity: .65,
);

String _lantern(_Ink ink, double x, double y) =>
    '<g transform="translate($x $y)">${_halo(ink, 0, -9, 23)}${_fill(ink.ink, 'M-14-16-9-23H9l5 7ZM-11 0H11v4H2v20H-2V4h-9Z')}<rect fill="${ink.glow}" x="-8" y="-15" width="16" height="14" rx="2"/>${_stroke(ink.line, 'M-3-15V-1m6-14V-1')}</g>';

String _cedar(_Ink ink, double x, double y, double scale) =>
    '<path fill="${ink.ink}" transform="translate($x $y) scale($scale)" d="M-4 0v-19h-23l15-25h-10l14-23h-8L0-97l16 30H8l14 23H12l15 25H4V0Z"/>';

String _mushroom(_Ink ink, double x, double y, double scale) =>
    '<g transform="translate($x $y) scale($scale)">${_fill(ink.moon, 'M-2-7h4L3 0h-6Z')}${_fill(ink.petal, 'M-9-6a9 8 0 0 1 18 0Q0-3-9-6Z')}${_disc(ink.moon, -3, -10, 1.35)}</g>';

String _petal(_Ink ink, double x, double y, double rx, double degrees) =>
    '<ellipse fill="${ink.petal}" cx="$x" cy="$y" rx="$rx" ry="2" transform="rotate($degrees $x $y)"/>';

String _dots(String color, List<(double, double, double)> dots) =>
    dots.map((dot) => _disc(color, dot.$1, dot.$2, dot.$3)).join();
