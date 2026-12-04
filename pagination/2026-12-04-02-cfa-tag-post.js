const {createAddIndexMigration} = require('../../utils');

module.exports = createAddIndexMigration('posts_tags', ['tag_id', 'post_id']);
