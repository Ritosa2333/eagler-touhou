import 'dart:async';
import 'dart:math' as math;

import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';
import 'package:touhouonline/features/site/presentation/loading_scene_art.dart';

/// Launcher loading paintings from `main`, with the loading tips beneath.
class DrawerPreload extends StatefulWidget {
  const DrawerPreload({super.key});

  @override
  State<DrawerPreload> createState() => _DrawerPreloadState();
}

class _DrawerPreloadState extends State<DrawerPreload>
    with SingleTickerProviderStateMixin {
  late final AnimationController _motion;
  Timer? _tips;
  Timer? _scenes;
  bool? _reduced;
  int _tip = 0;
  int _scene = 0;

  @override
  void initState() {
    super.initState();
    _motion = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 3600),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final reduced = MediaQuery.disableAnimationsOf(context);
    if (_reduced == reduced) return;
    _reduced = reduced;
    _tips?.cancel();
    _scenes?.cancel();
    if (reduced) {
      _motion.stop();
      return;
    }
    _motion.repeat();
    _tips = Timer.periodic(const Duration(seconds: 5), (_) {
      if (mounted) setState(() => _tip += 1);
    });
    _scenes = Timer.periodic(const Duration(seconds: 12), (_) {
      if (mounted) setState(() => _scene += 1);
    });
  }

  @override
  void dispose() {
    _tips?.cancel();
    _scenes?.cancel();
    _motion.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final reduced = _reduced ?? MediaQuery.disableAnimationsOf(context);
    final scenes = loadingScenes(theme.brightness);
    final scene = scenes[_scene % scenes.length];
    final tips = _loadingTips(Localizations.localeOf(context));
    final tip = tips[_tip % tips.length];
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Column(
        children: [
          AnimatedSwitcher(
            duration: reduced
                ? Duration.zero
                : const Duration(milliseconds: 280),
            child: _PaintedScene(
              key: ValueKey(scene.id),
              scene: scene,
              motion: reduced ? null : _motion,
            ),
          ),
          const SizedBox(height: 12),
          AnimatedSwitcher(
            duration: reduced
                ? Duration.zero
                : const Duration(milliseconds: 220),
            child: Text(
              tip,
              key: ValueKey(tip),
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
                fontSize: 13,
                height: 1.8,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _PaintedScene extends StatelessWidget {
  const _PaintedScene({super.key, required this.scene, required this.motion});

  final LoadingSceneArt scene;
  final Animation<double>? motion;

  @override
  Widget build(BuildContext context) {
    if (motion == null) return _frame(0);
    return AnimatedBuilder(
      animation: motion!,
      builder: (context, _) => _frame(motion!.value),
    );
  }

  Widget _frame(double t) {
    final drift = _sample(t, const [0, .5, 1], const [0, 1, 0]);
    final late = _sample((t + .5) % 1, const [0, .5, 1], const [0, 1, 0]);
    final breathe = _sample(t, const [0, .5, 1], const [1, .48, 1]);
    final lid = _sample(
      t,
      const [0, .14, .30, .42, .59, 1],
      const [0, 0, 1, 1, 0, 0],
    );
    final pluck = _sample(
      t,
      const [0, .18, .33, .47, .66, 1],
      const [0, 0, 1, 1, 0, 0],
    );
    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth;
        final height = width * 226 / 480;
        final unit = width / 480;
        return SizedBox(
          width: width,
          height: height,
          child: DecoratedBox(
            decoration: BoxDecoration(
              gradient: RadialGradient(
                radius: .69,
                colors: [
                  scene.land.withValues(alpha: .32),
                  scene.land.withValues(alpha: 0),
                ],
              ),
            ),
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                _art(scene.background),
                _art(
                  scene.drift,
                  offset: Offset(3 * unit * drift, -2 * unit * drift),
                  opacity: .55 + .37 * drift,
                ),
                _art(
                  scene.driftLate,
                  offset: Offset(3 * unit * late, -2 * unit * late),
                  opacity: .55 + .37 * late,
                ),
                _art(scene.breathe, opacity: breathe),
                for (final actor in scene.cast) _actor(actor, width, height, t),
                _art(scene.foreground),
                _art(scene.lid, offset: Offset(0, -3 * unit * lid)),
                _art(scene.pluck, offset: Offset(0, -6 * unit * pluck)),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _art(
    String? source, {
    Offset offset = Offset.zero,
    double opacity = 1,
  }) {
    if (source == null) return const SizedBox.shrink();
    return Positioned.fill(
      child: Opacity(
        opacity: opacity,
        child: Transform.translate(
          offset: offset,
          child: SvgPicture.string(
            source,
            fit: BoxFit.contain,
            alignment: Alignment.center,
            clipBehavior: Clip.none,
            excludeFromSemantics: true,
          ),
        ),
      ),
    );
  }

  Widget _actor(LoadingActor actor, double width, double height, double t) {
    final size = width * actor.size / 480;
    final pose = _pose(actor.action, t, width);
    return Positioned(
      left: width * actor.x / 480 - size / 2 + pose.dx,
      top: height * actor.y / 226 - size / 2 + pose.dy,
      width: size,
      height: size,
      child: Transform.rotate(
        angle: pose.angle,
        child: SvgPicture.asset(
          actor.asset,
          fit: BoxFit.cover,
          alignment: Alignment.centerLeft,
          excludeFromSemantics: true,
        ),
      ),
    );
  }
}

class _Pose {
  const _Pose(this.dx, this.dy, this.angle);
  final double dx;
  final double dy;
  final double angle;
}

_Pose _pose(String? action, double t, double width) {
  switch (action) {
    case 'search':
      final reach = _sample(
        t,
        const [0, .14, .28, .35, .42, .59, 1],
        const [0, 0, .75, 1, .75, 0, 0],
      );
      final tilt = _sample(
        t,
        const [0, .14, .28, .35, .42, .59, 1],
        const [0, 0, 4, 5, 4, 0, 0],
      );
      return _Pose(
        width * .01 * reach,
        width * .0085 * reach,
        tilt * math.pi / 180,
      );
    case 'forage':
      final lift = _sample(
        t,
        const [0, .18, .33, .47, .66, 1],
        const [0, 0, 1, 1, 0, 0],
      );
      return _Pose(0, -width * .0045 * lift, 0);
    default:
      return const _Pose(0, 0, 0);
  }
}

double _sample(double t, List<double> stops, List<double> values) {
  if (t <= stops.first) return values.first;
  for (var i = 1; i < stops.length; i++) {
    if (t <= stops[i]) {
      final span = stops[i] - stops[i - 1];
      final local = span == 0 ? 0.0 : (t - stops[i - 1]) / span;
      return values[i - 1] + (values[i] - values[i - 1]) * local;
    }
  }
  return values.last;
}

List<String> _loadingTips(Locale locale) => switch (locale.languageCode) {
  'en' => const [
    'Forgot the controls? Select the ? in the top-right corner while in game.',
    'A button out of reach? Move or resize it in Controls & Touch.',
    'Have a replay file? Drop it into the Watch Replay window to import it.',
    'Only seeing quick messages? Sign in to type in chat.',
    'Only looking for versus rooms? Check PvP in the room filters.',
    'Waiting for the next round? Grab a spectator seat in rooms that support it.',
    'Installing another game? Add it to the queue and it will wait its turn.',
    'Keep losing track of a game? Star it to find it later in My Favorites.',
  ],
  'ja' => const [
    '操作を忘れたら、ゲーム中に右上の「？」から確認できます。',
    'ボタンに指が届きませんか？「キーとタッチ」で位置や大きさを調整できます。',
    'リプレイファイルは「リプレイ鑑賞」ウィンドウにドロップして取り込めます。',
    '定型文しか送れませんか？ログインすると自由に入力できます。',
    '対戦部屋だけ探したいときは、ルームの絞り込みで PvP を選びましょう。',
    '次の対戦を待つなら、対応している部屋の観戦席に入れます。',
    '別の作品もインストールしたい？キューに追加すれば順番にインストールされます。',
    'よく遊ぶ作品に星を付けると、次から「お気に入り」で見つけられます。',
  ],
  _ => const [
    '忘了怎么操作？进游戏后点右上角的「？」就能看操作说明。',
    '手机按键够不到？在「按键与触控」里可以拖动按键，也能调大小。',
    '手上有录像文件？直接拖进「观赏 Replay」窗口就能导入。',
    '只能发快捷消息？登录后就可以打字聊天啦～',
    '只想找对战房？在「筛选房间」里勾选 PvP。',
    '想等下一局再上场？支持观战的房间可以先坐观战席。',
    '想装另一部作品？可以先把它加入队列，游戏会按顺序安装。',
    '常玩的作品找不到？点一下旁边的星星，下次去「我的收藏」找。',
  ],
};
