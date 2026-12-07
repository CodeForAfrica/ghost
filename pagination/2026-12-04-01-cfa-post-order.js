// Let MySQL walk published posts newest first, with the post ID breaking timestamp ties.
const {createAddIndexMigration} = require('../../utils');

module.exports = createAddIndexMigration('posts', ['type', 'status', 'published_at', 'id']);
