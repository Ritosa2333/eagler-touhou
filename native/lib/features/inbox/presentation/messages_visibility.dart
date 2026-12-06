import 'package:material_ui/material_ui.dart';

bool messagesVisible(BuildContext context) =>
    ModalRoute.of(context)?.isCurrent ?? true;
