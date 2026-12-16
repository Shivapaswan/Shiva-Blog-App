import 'package:flutter/material.dart';
import '../models/cms_models.dart';

class CmsNotificationsTab extends StatelessWidget {
  final List<CmsNotificationItem> notifications;
  final bool loading;
  final Future<void> Function() onRefresh;
  final Future<void> Function() onCheckDraftReminders;
  final Future<void> Function(CmsNotificationItem item) onMarkRead;
  final void Function(CmsNotificationItem item)? onOpenArticle;

  const CmsNotificationsTab({
    super.key,
    required this.notifications,
    required this.loading,
    required this.onRefresh,
    required this.onCheckDraftReminders,
    required this.onMarkRead,
    this.onOpenArticle,
  });

  IconData _iconForType(CmsNotificationType type) {
    switch (type) {
      case CmsNotificationType.submitted:
        return Icons.send_outlined;
      case CmsNotificationType.approved:
        return Icons.verified_outlined;
      case CmsNotificationType.rejected:
        return Icons.cancel_outlined;
      case CmsNotificationType.published:
        return Icons.public;
      case CmsNotificationType.needsRevision:
        return Icons.rate_review_outlined;
      case CmsNotificationType.editorialComment:
        return Icons.chat_bubble_outline;
      case CmsNotificationType.draftReminder:
        return Icons.schedule_outlined;
    }
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final unreadCount = notifications.where((n) => !n.read).length;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 6),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Editorial Alerts & Reminders',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                    ),
                    Text(
                      '$unreadCount unread · ${notifications.length} total',
                      style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
              FilledButton.tonalIcon(
                onPressed: loading ? null : onCheckDraftReminders,
                icon: const Icon(Icons.alarm_on_outlined, size: 16),
                label: const Text('Check Drafts'),
              ),
            ],
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: onRefresh,
            child: notifications.isEmpty
                ? ListView(
                    padding: const EdgeInsets.all(24),
                    children: [
                      Center(
                        child: Text(
                          'No editorial notifications yet. Submissions, approvals, rejections, published posts, revision requests, comments, and stale draft reminders (>24h) appear here.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: scheme.onSurfaceVariant),
                        ),
                      ),
                    ],
                  )
                : ListView.builder(
                    padding: const EdgeInsets.all(12),
                    itemCount: notifications.length,
                    itemBuilder: (_, i) {
                      final item = notifications[i];
                      final isErrorStyle = item.type == CmsNotificationType.rejected;
                      final isHighlight = !item.read;

                      return Card(
                        margin: const EdgeInsets.only(bottom: 10),
                        color: isHighlight
                            ? (isErrorStyle ? scheme.errorContainer : scheme.secondaryContainer)
                            : null,
                        child: ListTile(
                          leading: CircleAvatar(
                            backgroundColor: isErrorStyle ? scheme.error : scheme.primary,
                            foregroundColor: isErrorStyle ? scheme.onError : scheme.onPrimary,
                            child: Icon(_iconForType(item.type), size: 18),
                          ),
                          title: Text(
                            item.title,
                            style: TextStyle(
                              fontWeight: item.read ? FontWeight.w600 : FontWeight.w800,
                              fontSize: 14,
                            ),
                          ),
                          subtitle: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const SizedBox(height: 4),
                              Text(item.message, style: const TextStyle(fontSize: 13)),
                              const SizedBox(height: 4),
                              Text(
                                '${formatCmsNotificationTypeLabel(item.type)} · ${item.actorName} · ${item.createdAt.split('.').first}',
                                style: TextStyle(fontSize: 11, color: scheme.onSurfaceVariant),
                              ),
                            ],
                          ),
                          trailing: item.read
                              ? const Icon(Icons.done_all, size: 18)
                              : TextButton(
                                  onPressed: () => onMarkRead(item),
                                  child: const Text('Mark Read'),
                                ),
                          onTap: () async {
                            if (!item.read) {
                              await onMarkRead(item);
                            }
                            if (item.articleId != null && onOpenArticle != null) {
                              onOpenArticle!(item);
                            }
                          },
                        ),
                      );
                    },
                  ),
          ),
        ),
      ],
    );
  }
}
