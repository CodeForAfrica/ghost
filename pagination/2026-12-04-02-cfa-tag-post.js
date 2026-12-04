// Let the count read matching post IDs directly from the index for each requested tag.
const {createAddIndexMigration} = require('../../utils');

module.exports = createAddIndexMigration('posts_tags', ['tag_id', 'post_id']);
