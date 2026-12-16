import 'package:flutter/material.dart';
import '../models/cms_models.dart';

enum ConflictResolutionChoice {
  keepLocalOverwrite,
  loadServer,
  cancel,
}

class ConflictResolutionDialog extends StatelessWidget {
  final CmsArticle localArticle;
  final CmsArticle? serverArticle;
  final String message;

  const ConflictResolutionDialog({
    super.key,
    required this.localArticle,
    this.serverArticle,
    required this.message,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return AlertDialog(
      icon: Icon(Icons.warning_amber_rounded, color: scheme.error, size: 32),
      title: const Text('Conflicting Edits Detected'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(message, style: const TextStyle(fontSize: 13)),
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: scheme.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Your Local Version', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
                  const SizedBox(height: 4),
                  Text('Title: ${localArticle.title.isEmpty ? "(Untitled)" : localArticle.title}',
                      style: const TextStyle(fontSize: 12)),
                  Text('${localArticle.wordCount} words · Revision v${localArticle.revision}',
                      style: TextStyle(fontSize: 11, color: scheme.onSurfaceVariant)),
                ],
              ),
            ),
            if (serverArticle != null) ...[
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: scheme.secondaryContainer,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Server Version',
                      style: TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 12,
                        color: scheme.onSecondaryContainer,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Title: ${serverArticle!.title.isEmpty ? "(Untitled)" : serverArticle!.title}',
                      style: TextStyle(fontSize: 12, color: scheme.onSecondaryContainer),
                    ),
                    Text(
                      '${serverArticle!.wordCount} words · Revision v${serverArticle!.revision} · ${serverArticle!.status.name.toUpperCase()}',
                      style: TextStyle(fontSize: 11, color: scheme.onSecondaryContainer),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(ConflictResolutionChoice.cancel),
          child: const Text('Cancel'),
        ),
        if (serverArticle != null)
          OutlinedButton(
            onPressed: () => Navigator.of(context).pop(ConflictResolutionChoice.loadServer),
            child: const Text('Load Server Version'),
          ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(ConflictResolutionChoice.keepLocalOverwrite),
          child: const Text('Keep Mine & Overwrite'),
        ),
      ],
    );
  }
}
