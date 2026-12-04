const {createAddIndexMigration} = require('../../utils');

module.exports = createAddIndexMigration('posts', ['type', 'status', 'published_at', 'id']);
