import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/l10n/strings.dart';
import 'package:touhouonline/features/site/presentation/site_documents.dart';

class MessageSignIn extends StatelessWidget {
  const MessageSignIn({super.key, this.padding = const EdgeInsets.all(16)});

  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    final strings = context.strings;
    final theme = Theme.of(context);
    return SingleChildScrollView(
      padding: padding,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 240),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            spacing: 10,
            children: [
              Icon(
                Icons.mail_outline,
                size: 28,
                color: theme.colorScheme.onSurfaceVariant,
              ),
              Text(
                strings.loginForMessages,
                textAlign: TextAlign.center,
                style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
              ),
              FilledButton(
                onPressed: () =>
                    openSiteLink(context, signInFor('/?section=messages')),
                child: Text(strings.signIn),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String messageThreadPath(String username) =>
    '/messages/${Uri.encodeComponent(username)}';
