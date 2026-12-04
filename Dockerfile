# Package CfA's pagination changes into Ghost; Ghost applies pending migrations at startup.
ARG GHOST_VERSION=6.44.1
FROM ghost:${GHOST_VERSION}-alpine AS pagination

COPY pagination/ /tmp/cfa-pagination/
RUN node /tmp/cfa-pagination/patch-ghost-image.js && rm -r /tmp/cfa-pagination

FROM pagination

# Add the Object Store storage adapter.
ADD --chown=node:node https://github.com/CodeForAfrica/ghost-object-store-storage-adapter.git#3d8cee57597e2712adbfc5e8c5d93322561b4999 content/adapters/storage/object-store

# Add custom nginx configuration file to Ghost WORKDIR.
# See https://dokku.com/docs/networking/proxies/nginx/#customizing-the-nginx-configuration for details.
ADD nginx.conf.sigil /var/lib/ghost

# Install dependencies for the storage adapter.
WORKDIR /var/lib/ghost/content/adapters/storage/object-store
RUN npm install --omit=dev

# Return to the original working directory.
WORKDIR /var/lib/ghost
