import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/presentation/account_session.dart';
import 'package:touhouonline/features/inbox/presentation/conversation_pane.dart';
import 'package:touhouonline/features/inbox/presentation/message_highlights.dart';
import 'package:touhouonline/features/inbox/presentation/message_sign_in.dart';

class ConversationPageView extends StatelessWidget {
  const ConversationPageView({
    super.key,
    required this.username,
    required this.highlights,
    this.onBack,
  });

  final String username;
  final MessageHighlights highlights;
  final VoidCallback? onBack;
  AccountSession get session => highlights.session;

  void back(BuildContext context) {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go('/messages');
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      leading: BackButton(onPressed: onBack ?? () => back(context)),
      title: Text('@$username'),
    ),
    body: ListenableBuilder(
      listenable: session,
      builder: (context, _) {
        final member = session.identity;
        return member == null
            ? const MessageSignIn()
            : ConversationPane(
                key: ValueKey(member.username),
                username: username,
                highlights: highlights,
              );
      },
    ),
  );
}
