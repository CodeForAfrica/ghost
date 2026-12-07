// Runtime handler for public posts filtered by tag and ordered newest first.
// Requests outside that query shape keep Ghost's stock pagination.
'use strict';

const PUBLIC_POSTS = ' from `posts` where (`posts`.`status` = ? and (';
const TAG_LOOKUP = '`posts`.`id` in (select `posts_tags`.`post_id` from `posts_tags` inner join `tags` ' +
    'on `tags`.`id` = `posts_tags`.`tag_id` where `tags`.`slug` in (';
const NEWEST_FIRST = JSON.stringify({'posts.published_at': 'DESC', 'posts.id': 'DESC'});
const TOTAL = 'cfa_page_total';

// Return bound tags and page limits only when the replacement preserves Ghost's filters.
function eligiblePage(model, options, knex) {
    if (model.tableName !== 'posts' || !options.context?.public || knex.client.config.client !== 'mysql2' ||
        options.orderRaw || JSON.stringify(options.order) !== NEWEST_FIRST || options.groups?.length ||
        options.columns || options.eagerLoad?.length || options.transacting) {
        return null;
    }
    const limit = Number(options.limit);
    const page = Number(options.page ?? 1);
    const offset = (page - 1) * limit;
    if (![limit, page, offset].every(Number.isSafeInteger) || limit < 1 || page < 1) {
        return null;
    }

    // Check what Ghost actually compiled, not just the caller's filter string.
    // Any extra access predicate, computed field, join or different ordering falls back.
    const {sql, bindings} = model.query().toSQL();
    const projection = /^select ([a-z_]+(?:,[a-z_]+)*) from /.exec(sql)?.[1];
    if (!projection?.split(',').includes('id') || bindings[0] !== 'published' || bindings.length < 3) {
        return null;
    }
    const placeholders = bindings.slice(2).map(() => '?').join(', ');
    const prefix = 'select ' + projection + PUBLIC_POSTS;
    let tags;
    switch (sql) {
    case prefix + '`posts`.`type` = ? and ' + TAG_LOOKUP + placeholders + '))))':
        if (bindings[1] !== 'post') return null;
        tags = bindings.slice(2);
        break;
    // The theme helper fetches one extra candidate, then excludes the current ID in memory.
    // IS NOT NULL is redundant on the primary key. A real ID exclusion must not match.
    case prefix + '(`posts`.`id` is not null and ' + TAG_LOOKUP + placeholders + '))) and `posts`.`type` = ?))':
        if (bindings.at(-1) !== 'post') return null;
        tags = bindings.slice(1, -1);
        break;
    default:
        return null;
    }
    if (!tags.every(tag => typeof tag === 'string')) return null;
    return {limit, page, offset, tags, placeholders};
}

// Build the SQL source for one page, retaining the exact total even when the page is empty.
function pageSource(knex, {limit, offset, tags, placeholders}) {
    // Count distinct matching IDs via covering indexes. Independently scan newest
    // posts until the page is full, fetching bodies only for the selected IDs.
    return knex.raw(`(
        WITH totals AS (
            SELECT COUNT(*) AS n FROM posts p FORCE INDEX (posts_type_status_published_at_id_index)
            STRAIGHT_JOIN (
                SELECT DISTINCT pt.post_id FROM tags t
                JOIN posts_tags pt FORCE INDEX (posts_tags_tag_id_post_id_index) ON pt.tag_id = t.id
                WHERE t.slug IN (${placeholders})
            ) matches ON matches.post_id = p.id
            WHERE p.type = 'post' AND p.status = 'published'
        ), picks AS (
            SELECT p.id FROM totals gate
            STRAIGHT_JOIN posts p FORCE INDEX (posts_type_status_published_at_id_index) ON gate.n > ?
            WHERE p.type = 'post' AND p.status = 'published' AND (
                SELECT 1 FROM posts_tags pt WHERE pt.post_id = p.id AND pt.tag_id IN (
                    SELECT id FROM tags WHERE slug IN (${placeholders})
                ) LIMIT 1
            ) = 1
            ORDER BY p.published_at DESC, p.id DESC LIMIT ? OFFSET ?
        )
        SELECT totals.n AS cfa_page_total, body.* FROM totals
        LEFT JOIN picks ON TRUE LEFT JOIN posts body ON body.id = picks.id
    ) AS posts`, [...tags, offset, ...tags, limit, offset]);
}

// Choose the query path and return Ghost's usual collection and pagination metadata.
module.exports = async function paginatePostsByTag(model, options, bookshelf) {
    const spec = eligiblePage(model, options, bookshelf.knex);
    if (!spec) {
        return model.fetchPage(options);
    }

    // Retain Ghost's projection, ordering, model parsing and eager-loaded relations.
    model.query().clear('where').from(pageSource(bookshelf.knex, spec)).select(TOTAL);
    const response = await model.fetchPage({...options, limit: 'all'});
    const collection = response.collection;
    const first = collection.at(0);
    const total = Number(first.get(TOTAL));
    if (first.id == null) {
        collection.remove(first);
    }
    for (const item of collection.models) {
        delete item.attributes[TOTAL];
        delete item._previousAttributes[TOTAL];
    }
    const {page, limit} = spec;
    const pages = Math.max(1, Math.ceil(total / limit));
    return {collection, pagination: {
        page,
        limit,
        pages,
        total,
        next: pages > 1 && page !== pages ? page + 1 : null,
        prev: pages > 1 && page !== 1 ? page - 1 : null
    }};
};
