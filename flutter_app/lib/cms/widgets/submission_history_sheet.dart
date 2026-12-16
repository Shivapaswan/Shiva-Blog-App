import 'package:flutter/material.dart';
import '../models/cms_models.dart';

class SubmissionHistorySheet extends StatefulWidget {
  final CmsArticle article;
  final Future<({List<EditorialComment> comments, List<SubmissionHistoryEvent> history})> Function(
    String message,
  )? onSubmitComment;

  const SubmissionHistorySheet({
    super.key,
    required this.article,
    this.onSubmitComment,
  });

  @override
  State<SubmissionHistorySheet> createState() => _SubmissionHistorySheetState();
}

class _SubmissionHistorySheetState extends State<SubmissionHistorySheet> {
  final TextEditingController _commentCtrl = TextEditingController();
  late List<SubmissionHistoryEvent> _history;
  late List<EditorialComment> _comments;
  bool _sending = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _history = widget.article.deriveSubmissionHistory();
    _comments = List<EditorialComment>.from(widget.article.editorialComments);
  }

  @override
  void dispose() {
    _commentCtrl.dispose();
    super.dispose();
  }

  IconData _iconForEvent(String type) {
    switch (type) {
      case 'submitted':
        return Icons.send_outlined;
      case 'approved':
        return Icons.verified_outlined;
      case 'published':
        return Icons.public;
      case 'rejected':
        return Icons.cancel_outlined;
      case 'needs_revision':
        return Icons.rate_review_outlined;
      case 'editorial_comment':
        return Icons.chat_bubble_outline;
      default:
        return Icons.history;
    }
  }

  Future<void> _sendComment() async {
    final msg = _commentCtrl.text.trim();
    if (msg.isEmpty || widget.onSubmitComment == null) return;
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      final result = await widget.onSubmitComment!(msg);
      if (!mounted) return;
      _commentCtrl.clear();
      setState(() {
        _comments = result.comments;
        if (result.history.isNotEmpty) {
          _history = result.history;
        } else {
          _history = [
            ..._history,
            SubmissionHistoryEvent(
              id: 'cmt_${DateTime.now().millisecondsSinceEpoch}',
              type: 'editorial_comment',
              actorName: result.comments.isNotEmpty ? result.comments.last.authorName : 'Writer',
              actorRole: result.comments.isNotEmpty ? result.comments.last.authorRole : 'writer',
              note: msg,
              statusAfter: statusToWire(widget.article.status),
              createdAt: DateTime.now().toIso8601String(),
            ),
          ];
        }
      });
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return DraggableScrollableSheet(
      initialChildSize: 0.8,
      minChildSize: 0.5,
      maxChildSize: 0.95,
      expand: false,
      builder: (ctx, scrollCtrl) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 10, 8),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Submission History & Editorial Notes',
                        style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                      ),
                      Text(
                        widget.article.title.isEmpty ? '(Untitled Draft)' : widget.article.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.close),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: ListView(
              controller: scrollCtrl,
              padding: const EdgeInsets.all(16),
              children: [
                if (_history.isEmpty)
                  Text(
                    'No submission events recorded yet.',
                    style: TextStyle(color: scheme.onSurfaceVariant),
                  )
                else
                  ..._history.map(
                    (evt) => Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor: scheme.primaryContainer,
                          foregroundColor: scheme.onPrimaryContainer,
                          child: Icon(_iconForEvent(evt.type), size: 18),
                        ),
                        title: Text(
                          '${evt.type.replaceAll('_', ' ').toUpperCase()} · ${evt.statusAfter.toUpperCase()}',
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                        ),
                        subtitle: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (evt.note.isNotEmpty) ...[
                              const SizedBox(height: 4),
                              Text(evt.note),
                            ],
                            const SizedBox(height: 4),
                            Text(
                              '${evt.actorName} (${evt.actorRole}) · ${evt.createdAt.split('.').first}',
                              style: TextStyle(fontSize: 11, color: scheme.onSurfaceVariant),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                if (_comments.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(
                    'Editorial Comments (${_comments.length})',
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 8),
                  ..._comments.map(
                    (c) => Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: scheme.surfaceContainerHighest,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${c.authorName} (${c.authorRole})',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: scheme.primary,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(c.message),
                          const SizedBox(height: 4),
                          Text(
                            c.createdAt.split('.').first,
                            style: TextStyle(fontSize: 11, color: scheme.onSurfaceVariant),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (widget.article.wpPostId != null && widget.onSubmitComment != null)
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (_error != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Text(
                          _error!,
                          style: TextStyle(color: scheme.error, fontSize: 12),
                        ),
                      ),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _commentCtrl,
                            enabled: !_sending,
                            decoration: const InputDecoration(
                              hintText: 'Add editorial comment or revision note...',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        FilledButton(
                          onPressed: _sending ? null : _sendComment,
                          child: Text(_sending ? '...' : 'Send'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
