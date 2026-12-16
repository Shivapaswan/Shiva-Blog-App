import 'package:flutter/material.dart';
import 'package:flutter_html/flutter_html.dart';
import '../models/cms_models.dart';

class ArticlePreviewDialog extends StatelessWidget {
  final CmsArticle article;
  final List<WpCategoryItem> categories;
  final VoidCallback? onEdit;

  const ArticlePreviewDialog({
    super.key,
    required this.article,
    this.categories = const [],
    this.onEdit,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final categoryLabels = article.categoryIds
        .map((id) => categories.where((c) => c.id == id).firstOrNull?.name ?? 'Category #$id')
        .toList();
    final safeHtml = sanitizeClientHtml(article.contentHtml);

    return Dialog.fullscreen(
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Article Preview'),
          leading: IconButton(
            icon: const Icon(Icons.close),
            onPressed: () => Navigator.of(context).pop(),
          ),
          actions: [
            if (onEdit != null)
              TextButton.icon(
                onPressed: () {
                  Navigator.of(context).pop();
                  onEdit!();
                },
                icon: const Icon(Icons.edit_outlined, size: 18),
                label: const Text('Edit'),
              ),
          ],
        ),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if ((article.featuredImageUrl ?? '').isNotEmpty) ...[
              ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: AspectRatio(
                  aspectRatio: 16 / 9,
                  child: Image.network(
                    article.featuredImageUrl!,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => Container(
                      color: scheme.surfaceContainerHighest,
                      child: const Center(child: Icon(Icons.broken_image, size: 40)),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 14),
            ],
            Text(
              article.title.isEmpty ? '(Untitled Draft)' : article.title,
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            Text(
              'Status: ${article.status.name.toUpperCase()} · ${article.wordCount} words · Revision v${article.revision}',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: scheme.onSurfaceVariant),
            ),
            if ((article.authorName ?? '').isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                'By ${article.authorName}',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: scheme.primary),
              ),
            ],
            if (categoryLabels.isNotEmpty || article.tagNames.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                [
                  if (categoryLabels.isNotEmpty) 'Categories: ${categoryLabels.join(', ')}',
                  if (article.tagNames.isNotEmpty) 'Tags: ${article.tagNames.map((t) => '#$t').join(' ')}',
                ].join('  ·  '),
                style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
              ),
            ],
            if (article.excerpt.trim().isNotEmpty) ...[
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: scheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  article.excerpt.trim(),
                  style: TextStyle(fontStyle: FontStyle.italic, color: scheme.onSurface),
                ),
              ),
            ],
            const Divider(height: 24),
            if (safeHtml.trim().isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 24),
                child: Text(
                  'No article body written yet.',
                  style: TextStyle(color: scheme.onSurfaceVariant),
                ),
              )
            else
              Html(data: safeHtml),
            if (article.seoTitle.isNotEmpty ||
                article.seoDescription.isNotEmpty ||
                article.focusKeyword.isNotEmpty) ...[
              const SizedBox(height: 20),
              Card(
                color: scheme.surfaceContainerHighest,
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'SEO & Search Preview',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w800,
                          color: scheme.onSurface,
                        ),
                      ),
                      const SizedBox(height: 6),
                      if (article.seoTitle.isNotEmpty)
                        Text(
                          article.seoTitle,
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                            color: scheme.primary,
                          ),
                        ),
                      if (article.seoDescription.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(article.seoDescription, style: const TextStyle(fontSize: 12)),
                      ],
                      if (article.focusKeyword.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Text(
                          'Focus Keyword: ${article.focusKeyword}',
                          style: TextStyle(fontSize: 11, color: scheme.onSurfaceVariant),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
