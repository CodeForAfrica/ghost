// Run inside a disposable Ghost restore with this file on stdin and the candidate
// handler path in CANDIDATE. Uses Ghost's actual theme helper, not a mock query.
const assert = require('node:assert/strict');
const fromGhost = require('node:module').createRequire(process.cwd() + '/index.js');

async function main() {
    const config = fromGhost('./core/shared/config');
    assert.equal(config.get('database:connection:host'), '127.0.0.1', 'Use the loopback database in the disposable local restore');
    await fromGhost('./core/boot')({server: false});
    config.set('optimization:getHelper:timeout:threshold', 0);
    const get = fromGhost('./core/frontend/helpers/get');
    const path = fromGhost.resolve(process.env.LIVE_HANDLER);
    fromGhost(path);
    const candidate = fromGhost(process.env.CANDIDATE);
    const tags = 'tags:[short-form,english,ethiopia,hash-import-2025-11-27-17-18]';

    async function render(filter, optimized) {
        let fast = false;
        require.cache[path].exports = (model, options, bookshelf) => {
            if (!optimized) return model.fetchPage(options);
            const observe = ({sql}) => { if (sql.includes('cfa_page_total')) fast = true; };
            bookshelf.knex.on('query', observe);
            return candidate(model, options, bookshelf).finally(() => bookshelf.knex.off('query', observe));
        };
        const start = performance.now();
        const body = await get('posts', {
            data: {member: null},
            hash: {limit: '3', filter, include: 'authors'},
            fn: result => JSON.stringify([result.posts, result.pagination]),
            inverse: (_, options) => { throw Error(options.data.error); }
        });
        return {body: String(body), fast, ms: Math.round(performance.now() - start)};
    }

    const first = JSON.parse((await render(tags, false)).body)[0][0].id;
    for (const [label, filter, expectFast] of [
        ['article from incident', tags + '+id:-692887e183270d000795da54', true],
        ['exclude newest match', tags + '+id:-' + first, true],
        ['empty tag', 'tags:[no-cfa-such-tag]+id:-' + first, true],
        ['additional filter', tags + '+featured:true+id:-' + first, false]
    ]) {
        const before = await render(filter, false);
        const after = await render(filter, true);
        assert.equal(after.body, before.body, label + ': full response mismatch');
        assert.equal(after.fast, expectFast, label + ': wrong query path');
        const [posts] = JSON.parse(after.body);
        if (label === 'exclude newest match') {
            assert.equal(posts.length, 3);
            assert.ok(posts.every(p => p.id !== first && p.authors.length > 0));
        }
        console.log(label, {stockMs: before.ms, candidateMs: after.ms, fast: after.fast, posts: posts.length});
    }
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
