/**
 * Content Diff Engine
 *
 * Compares two Shopify content snapshots and produces a structured change report.
 * Detects: word count changes (>10% or >50 words), title changes, image changes,
 * new/deleted items, and content hash changes.
 *
 * Ignores: whitespace-only and punctuation-only differences (via content hashing
 * normalization in shopify-snapshots.mjs).
 *
 * Usage:
 *   const changes = diffSnapshots(previousSnapshot, currentSnapshot);
 *   // → { changes: [...], summary: { totalChanges, byType, byEntity } }
 */

// ─── Main Diff Function ─────────────────────────────────────────────────────

/**
 * Diff two snapshots and return structured change list.
 *
 * @param {Object} previous - Previous snapshot ({ date, items[], stats })
 * @param {Object} current  - Current snapshot
 * @returns {Object} { changes[], summary }
 */
export function diffSnapshots(previous, current) {
  if (!previous || !current) {
    return {
      changes: [],
      summary: {
        totalChanges: 0,
        isFirstSnapshot: !previous,
        byType: {},
        byEntity: {},
      },
    };
  }

  const prevItems = indexById(previous.items || []);
  const currItems = indexById(current.items || []);

  const changes = [];

  // 1. Detect new items (in current but not in previous)
  for (const [key, item] of currItems.entries()) {
    if (!prevItems.has(key)) {
      changes.push({
        changeType: 'added',
        entityType: item.type,
        id: item.id,
        handle: item.handle,
        url: item.url,
        title: item.title,
        details: {
          wordCount: item.wordCount,
          titleLength: item.titleLength,
        },
      });
    }
  }

  // 2. Detect deleted items (in previous but not in current)
  for (const [key, item] of prevItems.entries()) {
    if (!currItems.has(key)) {
      changes.push({
        changeType: 'deleted',
        entityType: item.type,
        id: item.id,
        handle: item.handle,
        url: item.url,
        title: item.title,
        details: {
          wordCount: item.wordCount,
        },
      });
    }
  }

  // 3. Detect modifications in items that exist in both snapshots
  for (const [key, curr] of currItems.entries()) {
    const prev = prevItems.get(key);
    if (!prev) {continue;} // New item, already handled

    const itemChanges = diffItem(prev, curr);
    if (itemChanges.length > 0) {
      changes.push({
        changeType: 'modified',
        entityType: curr.type,
        id: curr.id,
        handle: curr.handle,
        url: curr.url,
        title: curr.title,
        modifications: itemChanges,
      });
    }
  }

  // 4. Build summary
  const summary = buildDiffSummary(changes, previous, current);

  return { changes, summary };
}


// ─── Item-Level Diffing ──────────────────────────────────────────────────────

/**
 * Compare two snapshot items and return a list of field-level changes.
 */
function diffItem(prev, curr) {
  const modifications = [];

  // Title change
  if (prev.title !== curr.title) {
    modifications.push({
      field: 'title',
      from: prev.title,
      to: curr.title,
      severity: 'high', // Title changes affect SEO directly
    });
  }

  // Content change (detected via hash)
  if (prev.contentHash !== curr.contentHash) {
    const wordDiff = (curr.wordCount || 0) - (prev.wordCount || 0);
    const wordDiffPercent = prev.wordCount > 0
      ? Math.round((wordDiff / prev.wordCount) * 100)
      : (curr.wordCount > 0 ? 100 : 0);

    // Only report if change is significant (>10% or >50 words)
    if (Math.abs(wordDiffPercent) > 10 || Math.abs(wordDiff) > 50) {
      modifications.push({
        field: 'content',
        wordCountFrom: prev.wordCount,
        wordCountTo: curr.wordCount,
        wordDiff,
        wordDiffPercent,
        severity: Math.abs(wordDiffPercent) > 30 ? 'high' : 'medium',
      });
    } else {
      // Minor content change (reformatting, small edits)
      modifications.push({
        field: 'content',
        wordCountFrom: prev.wordCount,
        wordCountTo: curr.wordCount,
        wordDiff,
        wordDiffPercent,
        severity: 'low',
      });
    }
  }

  // Image count change (products)
  if (prev.imageCount !== undefined && curr.imageCount !== undefined) {
    if (prev.imageCount !== curr.imageCount) {
      modifications.push({
        field: 'imageCount',
        from: prev.imageCount,
        to: curr.imageCount,
        severity: 'medium',
      });
    }
  }

  // Image alt text coverage change (products)
  if (prev.imagesWithoutAlt !== undefined && curr.imagesWithoutAlt !== undefined) {
    if (prev.imagesWithoutAlt !== curr.imagesWithoutAlt) {
      modifications.push({
        field: 'imagesWithoutAlt',
        from: prev.imagesWithoutAlt,
        to: curr.imagesWithoutAlt,
        severity: curr.imagesWithoutAlt > prev.imagesWithoutAlt ? 'medium' : 'low', // Getting worse = medium
      });
    }
  }

  // Tags change (products and articles)
  if (prev.tags && curr.tags) {
    const prevTags = new Set(prev.tags);
    const currTags = new Set(curr.tags);
    const added = [...currTags].filter(t => !prevTags.has(t));
    const removed = [...prevTags].filter(t => !currTags.has(t));

    if (added.length > 0 || removed.length > 0) {
      modifications.push({
        field: 'tags',
        added,
        removed,
        severity: 'low',
      });
    }
  }

  // Status change (products)
  if (prev.status && curr.status && prev.status !== curr.status) {
    modifications.push({
      field: 'status',
      from: prev.status,
      to: curr.status,
      severity: 'high', // Publishing/unpublishing affects indexing
    });
  }

  // Products count change (collections)
  if (prev.productsCount !== undefined && curr.productsCount !== undefined) {
    if (prev.productsCount !== curr.productsCount) {
      modifications.push({
        field: 'productsCount',
        from: prev.productsCount,
        to: curr.productsCount,
        severity: 'low',
      });
    }
  }

  return modifications;
}


// ─── Summary Builder ─────────────────────────────────────────────────────────

/**
 * Build a summary of all changes for quick overview.
 */
function buildDiffSummary(changes, previous, current) {
  const byType = {};  // 'added' | 'deleted' | 'modified'
  const byEntity = {}; // 'product' | 'collection' | 'page' | 'article'

  for (const change of changes) {
    // By change type
    byType[change.changeType] = (byType[change.changeType] || 0) + 1;

    // By entity type
    byEntity[change.entityType] = (byEntity[change.entityType] || 0) + 1;
  }

  // Compute high-severity count
  const highSeverityCount = changes.filter(c => {
    if (c.changeType === 'added' || c.changeType === 'deleted') {return true;}
    return c.modifications?.some(m => m.severity === 'high');
  }).length;

  // Compute aggregate content stat changes
  const prevStats = previous.stats || {};
  const currStats = current.stats || {};

  const statChanges = {};
  const statKeys = ['totalProducts', 'totalCollections', 'totalPages', 'totalBlogPosts',
    'totalWordCount', 'avgWordCount', 'productsWithoutDescription',
    'imagesWithoutAlt', 'imageAltCoverage', 'productDescriptionCoverage'];

  for (const key of statKeys) {
    if (prevStats[key] !== undefined && currStats[key] !== undefined && prevStats[key] !== currStats[key]) {
      statChanges[key] = {
        from: prevStats[key],
        to: currStats[key],
        diff: currStats[key] - prevStats[key],
      };
    }
  }

  return {
    totalChanges: changes.length,
    highSeverityCount,
    byType,
    byEntity,
    statChanges,
    previousDate: previous.date,
    currentDate: current.date,
  };
}


// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Index snapshot items by a composite key (type:id) for O(1) lookup.
 */
function indexById(items) {
  const map = new Map();
  for (const item of items) {
    const key = `${item.type}:${item.id}`;
    map.set(key, item);
  }
  return map;
}
