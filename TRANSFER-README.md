### AI Author — Dokploy source transfer
This archive contains source files, not database contents or a built container. The source root is the archive root: keep components/, lib/, hooks/ and public/ beside Dockerfile; app/ contains only application routes. No repository or production changes were made while preparing it.

### Transfer and deploy
Extract into a clean staging folder first. In your repository-management workspace, review the source diff before copying these files into the repository. Do not blindly delete unrelated repository files. Remove an old next.config.js from the Docker build context before building: this archive uses next.config.mjs instead. The Docker build explicitly uses prisma/deploy.prisma; the original schema path is excluded. Keep existing production credentials in Dokploy, never in Git. Commit via your normal reviewed repository workflow.

Use Dokploy's Dockerfile build type, Dockerfile path Dockerfile, build context '.', and application/container port 3000. Preserve the existing database and storage configuration. Supply runtime variables from dokploy.env.example through Dokploy's environment settings. Do not pass real secrets as Docker build arguments. Build and deploy only after reviewing the changes and taking a database backup.

### Portable deployment files
The original next.config.js and prisma/schema.prisma are NOT included. Portable next.config.mjs and prisma/deploy.prisma replace them; all database models and datasource definitions are retained unchanged, with no local generated-client path. Dockerfile paths match the portable standalone output layout. Node 22 Alpine remains unchanged; this ZIP does not perform the separately discussed Node upgrade. The runtime includes dependency files needed by the database CLI. The larger runtime image is intentional.

The original entrypoint and seed/admin scripts are not shipped because they contain default credentials and account-changing behavior. The replacement entrypoint never creates, resets or re-approves users. Use your existing production database with an existing approved admin. A brand-new empty database requires a separately reviewed account-provisioning step. Database-backed keys, model selections, users and books are not exported; they remain in the existing database.

Startup schema synchronization remains enabled by default. It runs without destructive override flags and stops startup if synchronization fails, rather than continuing with a mismatched schema. Review logs if that happens; do not add destructive flags. Set RUN_SCHEMA_SYNC=false only when your separately managed schema is already current. Existing sessions may need a new sign-in following the authentication upgrade.

### Excluded material
No .env, credentials, database dumps, local databases, seed/admin/test scripts, repository history, platform metadata, local Yarn configuration, dependency folders, build outputs, logs, caches or machine-specific config originals. package.json is a regular file, not the workspace symlink. No workspace yarn.lock is included; dependency resolution occurs during the container build. Record and review a deployment-specific lockfile in the repository-management workspace if reproducible dependency resolution is required.

### Validation and limitations
Archive integrity, excluded paths, source-byte preservation, known-secret and credential-pattern scans, shell syntax, configuration syntax, database-model equivalence and the internal manifest were checked. A Docker container build and deployment were NOT run: the Docker engine is unavailable in this workspace. The health endpoint checks server responsiveness, not full database or AI-provider operation. After deployment, check an existing user's login, saved-book access, generation, uploads if used, and exports. Keep the previous working image available for rollback.

### Preserved behavior
Application code is copied without changes, including front-cover author and publisher prompt handling and optional story-idea input. Files intentionally regenerated for deployment are Dockerfile, docker-entrypoint.sh, next.config.mjs, prisma/deploy.prisma, package.json (schema path only), tsconfig.json (portable generated-type paths), next-env.d.ts, ignore files, this guide, environment reference and manifest.
