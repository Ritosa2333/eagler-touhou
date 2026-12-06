import 'package:material_ui/material_ui.dart';

import 'package:touhouonline/features/account/data/account_api.dart';

class AccountAvatar extends StatelessWidget {
  const AccountAvatar({
    super.key,
    required this.api,
    required this.username,
    this.address,
    this.size = 40,
  });

  final AccountApi api;
  final String? username;
  final Uri? address;
  final double size;

  @override
  Widget build(BuildContext context) {
    final fallback = CircleAvatar(
      radius: size / 2,
      backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest,
      foregroundColor: Theme.of(context).colorScheme.onSurfaceVariant,
      child: Icon(Icons.person_outline, size: size * .55),
    );
    Widget photo(Uri url) => ClipOval(
      child: Image(
        image: switch (url.data) {
          final UriData embedded => MemoryImage(embedded.contentAsBytes()),
          _ => NetworkImage(url.toString()),
        },
        width: size,
        height: size,
        fit: BoxFit.cover,
        frameBuilder: (_, child, frame, _) => frame == null ? fallback : child,
        errorBuilder: (_, _, _) => fallback,
      ),
    );
    if (address case final Uri url) return photo(url);
    final name = username;
    if (name == null) return fallback;
    return StreamBuilder<ProfileChange>(
      stream: api.profileChanges.where(
        (change) => change.username == name.toLowerCase(),
      ),
      builder: (_, _) => FutureBuilder<Uri?>(
        key: ValueKey((api, name.toLowerCase())),
        future: api.avatar(name),
        builder: (context, snapshot) => switch (snapshot.data) {
          final Uri url => photo(url),
          null => fallback,
        },
      ),
    );
  }
}
