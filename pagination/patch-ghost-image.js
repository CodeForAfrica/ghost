// Docker build step: wire the tag pagination handler, schema and migrations into
// the pinned Ghost image. This script never connects to the database.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = '/var/lib/ghost/current/core/server';

// Apply each replacement exactly once, and only to the upstream source we tested.
function patch(file, digest, replacements) {
    const target = path.join(root, file);
    let source = fs.readFileSync(target, 'utf8');
    if (crypto.createHash('sha256').update(source).digest('hex') !== digest) {
        throw new Error('Review the CfA pagination integration for ' + file);
    }
    for (const [before, after] of replacements) {
        if (source.split(before).length !== 2) {
            throw new Error('Expected one integration point in ' + file);
        }
        source = source.replace(before, after);
    }
    fs.writeFileSync(target, source);
}

patch('data/schema/schema.js', '296980562d0f34555c91e813cd305f4c91ba5be6a5b32fa7ad8e5eb110d48c60', [
    ["['type','status','updated_at']", "['type','status','updated_at'],\n            ['type','status','published_at','id']"],
    ["['post_id','tag_id']", "['post_id','tag_id'],\n            ['tag_id','post_id']"]
]);

const migrations = path.join(root, 'data/migrations/versions/6.44');
fs.mkdirSync(migrations, {recursive: true});
for (const file of ['2026-12-04-01-cfa-post-order.js', '2026-12-04-02-cfa-tag-post.js']) {
    fs.copyFileSync(path.join(__dirname, file), path.join(migrations, file));
}

const plugins = path.join(root, 'models/base/plugins');
fs.copyFileSync(path.join(__dirname, 'paginate-posts-by-tag.js'), path.join(plugins, 'paginate-posts-by-tag.js'));
patch('models/base/plugins/crud.js', '7080ba771ab6b4e4510d34a6c2cb4a64bac382ea050cf84eb0da8116bc11b755', [
    ['const response = await itemCollection.fetchPage(options);',
        "const response = await require('./paginate-posts-by-tag')(itemCollection, options, Bookshelf);"]
]);
