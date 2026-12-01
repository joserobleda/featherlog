# Deploying on AWS (one EC2 instance)

The [single-server deployment](deploy-digitalocean.md) on an EC2 instance: the app, Postgres and
Caddy (automatic HTTPS) with Docker Compose, backups in S3. Everything stays in one AWS account,
so AWS is the only infrastructure provider that holds your data.

| Need | Choice |
|---|---|
| Compute + database | 1 EC2 instance with the bundled Postgres |
| HTTPS | Bundled Caddy (Let's Encrypt) |
| Files (images) | Local Docker volume on the encrypted EBS disk (or S3 with `STORAGE_DRIVER=s3`) |
| Backups | Daily encrypted `pg_dump` to S3 + EBS snapshots (they cover the uploads volume) |
| Deploys | GitHub Actions over SSH (`deploy-production` in [`release.yml`](../.github/workflows/release.yml)) |

## 1. AWS resources

- **EC2**: Ubuntu 24.04 LTS, **arm64**, `t4g.small` (2 GB). The image is published for amd64 and
  arm64, so `t3.small` works too.
  - Root volume: 30 GB gp3, **encrypted**.
  - An **Elastic IP**, so the address survives a stop/start.
  - Security group: 80 and 443 (TCP) and 443 (UDP) from anywhere; 22 from wherever you deploy. The
    GitHub-hosted runners' IP ranges change, so either allow 22 from anywhere (key-only SSH, no
    passwords) or use a self-hosted runner inside the VPC.
- **S3 bucket** for backups (e.g. `featherlog-backups`), in the same region, with Block Public
  Access on, default encryption and a lifecycle rule that expires `postgres/` objects after, say,
  90 days.
- **IAM user** for the backup script, with only this policy (replace the bucket):

  ```json
  {
    "Version": "2012-10-17",
    "Statement": [
      { "Effect": "Allow", "Action": ["s3:PutObject"], "Resource": "arn:aws:s3:::featherlog-backups/postgres/*" },
      { "Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": "arn:aws:s3:::featherlog-backups" }
    ]
  }
  ```

  The weekly restore check ([`backup-check.yml`](../.github/workflows/backup-check.yml)) needs a
  second, read-only user (`s3:GetObject` on `postgres/*` and `s3:ListBucket`).
- **EBS snapshots**: a Data Lifecycle Manager policy that snapshots the instance's volume daily and
  keeps 7. This is what backs up uploaded images.

## 2. Bootstrap and configure

Point the DNS record (e.g. `changelog.example.com`) at the Elastic IP, then follow
[steps 2 to 4 of the single-server guide](deploy-digitalocean.md#2-bootstrap): run
[`deploy/bootstrap.sh`](../deploy/bootstrap.sh) as root, edit `/opt/featherlog/docker/.env`, start
it with `deploy.sh`. Ubuntu on EC2 signs in as `ubuntu`, so use `sudo bash` for the bootstrap.

Backups to S3 in `/opt/featherlog/docker/.env` (AWS S3 needs the region and no endpoint):

```sh
BACKUP_AGE_RECIPIENT=age1...          # public key; keep the private key off the server
BACKUP_S3_BUCKET=featherlog-backups
BACKUP_S3_REGION=eu-west-1
BACKUP_S3_ACCESS_KEY_ID=...
BACKUP_S3_SECRET_ACCESS_KEY=...
```

Run `/opt/featherlog/deploy/backup.sh` once by hand and check the object in the bucket.

## 3. Automatic deploys

In the repository settings (Settings → Secrets and variables → Actions):

| Kind | Name | Value |
|---|---|---|
| Secret | `DEPLOY_SSH_KEY` | Private key whose public half is in `/home/deploy/.ssh/authorized_keys` |
| Variable | `PRODUCTION_HOST` | The Elastic IP |
| Variable | `PRODUCTION_URL` | `https://changelog.example.com` (smoke test) |
| Variable | `PRODUCTION_IMAGE_TAG` | `edge` to deploy every push to `main`; unset to deploy only `v*` tags |

For the restore check: variables `BACKUP_BUCKET` and `BACKUP_REGION`, secrets
`BACKUP_ACCESS_KEY_ID`, `BACKUP_SECRET_ACCESS_KEY` (the read-only user) and `BACKUP_AGE_KEY`.

## 4. Moving an existing instance (e.g. from Coolify)

Plan a short maintenance window: nothing should be written to the old instance after the dump.
Keep the same domain, so links in sent emails, widget embeds and the Mailgun webhook keep working.

1. **Same secrets.** Copy the old instance's environment into the new `.env`, and above all keep
   **`AUTH_SECRET`**: it signs sessions, unsubscribe links and signed links already sent by email.
   On Coolify it is `SERVICE_PASSWORD_64_AUTH` (the service's **Environment Variables**, shown with
   the eye icon). Leave the new `POSTGRES_PASSWORD` as generated.
2. **Stop the old app**, not its database (Coolify: stop the `app` container only, or the whole
   service after the dump).
3. **Dump the database and the uploads** on the old server (Coolify names containers and volumes
   after the service UUID):

   ```sh
   UUID=<service uuid>
   docker exec "postgres-$UUID" sh -c 'pg_dump -U "$POSTGRES_USER" --no-owner --no-privileges featherlog' | gzip > featherlog.sql.gz
   docker run --rm -v "${UUID}_featherlog-uploads:/u:ro" -v "$PWD:/out" alpine tar czf /out/uploads.tgz -C /u .
   ```

4. **Copy both files** to the new server (`scp`), then restore into an empty database before the
   first start of the app:

   ```sh
   cd /opt/featherlog/docker
   docker compose up -d postgres
   gunzip -c ~/featherlog.sql.gz | docker compose exec -T postgres psql -U featherlog -d featherlog -v ON_ERROR_STOP=1
   docker run --rm -v featherlog_uploads:/u -v "$HOME:/in:ro" alpine sh -c 'tar xzf /in/uploads.tgz -C /u && chown -R 1000:1000 /u'
   sudo -u deploy /opt/featherlog/deploy.sh ghcr.io/joserobleda/featherlog:edge
   ```

   If the app already started once on the new server, its migrations created empty tables:
   `docker compose down -v` and start again from `up -d postgres`.
5. **Check before switching DNS** (Caddy only gets a certificate once DNS points here):
   `docker compose exec app wget -qO- http://127.0.0.1:3000/healthz`, and compare row counts
   (`select count(*) from posts`, `from subscribers`) with the old database.
6. **Switch DNS** to the Elastic IP and wait for Caddy's certificate (`docker compose logs caddy`).
   Sign in, open a post with images and the subscribers list, and send a test newsletter.
7. **Switch deploys**: set the `PRODUCTION_*` variables and remove `COOLIFY_SERVICE_UUID`, so pushes
   to `main` no longer restart the old service.
8. **Delete the old data** once the new instance has run for a few days: the Coolify service with
   its volumes, its scheduled backups and their destination, and the dump files on both servers.
