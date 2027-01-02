# Docker Deployment Guide

This guide covers deploying LinkForty using Docker and Docker Compose.

## Quick Start

### Using Docker Compose (Recommended)

1. **Download the docker-compose.yml file:**
   ```bash
   curl -O https://raw.githubusercontent.com/linkforty/core/main/docker-compose.yml
   ```

2. **Create a `.env` file:**
   ```bash
   # Download the example
   curl -O https://raw.githubusercontent.com/linkforty/core/main/.env.example
   mv .env.example .env

   # Edit with your settings
   nano .env
   ```

3. **Start LinkForty:**
   ```bash
   docker-compose up -d
   ```

4. **Access your instance:**
   - API: http://localhost:3000
   - Health check: http://localhost:3000/health

### Using Docker CLI

```bash
# Pull the latest image
docker pull linkforty/core:latest

# Run with required services
docker run -d \
  --name linkforty \
  -p 3000:3000 \
  -e DATABASE_URL=postgresql://user:pass@host:5432/db \
  -e REDIS_URL=redis://host:6379 \
  linkforty/core:latest
```

## Configuration

### Environment Variables

| Variable       | Required | Default      | Description                           |
|----------------|----------|--------------|---------------------------------------|
| `DATABASE_URL` | Yes      | -            | PostgreSQL connection string          |
| `REDIS_URL`    | No       | -            | Redis connection string (recommended) |
| `PORT`         | No       | `3000`       | Server port                           |
| `NODE_ENV`     | No       | `production` | Environment mode                      |
| `ASN_DB_PATH`  | No       | -            | ASN database (`.mmdb`) path, such as DB-IP's IP to ASN Lite; turns on experimental email scanner detection (mount the file into the container) |

See [.env.example](.env.example) for complete configuration options.

### Configuration file

Settings that aren't infrastructure, such as the not-found page, go in `linkforty.config.json`, not in environment variables. Copy [linkforty.config.example.json](linkforty.config.example.json), edit it, and mount it at `/app/linkforty.config.json`:

```bash
docker run -d \
  -e DATABASE_URL=postgresql://user:pass@host:5432/db \
  -v ./linkforty.config.json:/app/linkforty.config.json:ro \
  linkforty/core:latest
```

With Docker Compose, uncomment the `volumes:` lines under the `linkforty` service. To keep the file elsewhere, set `LINKFORTY_CONFIG` to its path.

The file is optional. Without it, every built-in default applies. If it has an invalid value or an unknown setting, the container stops at startup and the log names the setting, for example `notFound.accentColor: must be a hex color such as #0f766e`. Restart the container after editing it.

#### Not-found page

When a link doesn't exist, has expired, or a visitor doesn't match its targeting rules, a browser gets a small "Link not found" page (status 404). API clients and scripts get a JSON 404 instead. Every one of these cases shows the same page, so an expired link can't be told apart from a code that never existed. The `notFound` section changes it:

| Setting           | Description                                                                |
|-------------------|----------------------------------------------------------------------------|
| `redirectUrl`     | Send browsers here (302) instead of showing the page. The others are ignored |
| `title`           | Heading (default: "Link not found"), up to 120 characters                  |
| `message`         | Text under the heading, up to 500 characters                               |
| `logoUrl`         | Logo above the heading (http or https)                                     |
| `accentColor`     | Button color, hex (`#0f766e`)                                              |
| `backgroundColor` | Page background in light mode, hex                                         |
| `buttonLabel`     | Button text, up to 60 characters. Set together with `buttonUrl`            |
| `buttonUrl`       | Where the button goes (http or https)                                      |

To send every broken link to your site:

```json
{ "notFound": { "redirectUrl": "https://example.com/" } }
```

An organization's own `settings.notFound` (same fields) takes precedence on hosts that belong to it. See [Redirects](docs/redirects.md).

#### Launchpad page

The page a visitor gets when a link has no web destination for their device: the link's title and image, your app's name and icon, store buttons and a QR code. The `launchpad` section sets it for the whole instance:

| Setting           | Description                                                                                              |
|-------------------|----------------------------------------------------------------------------------------------------------|
| `desktop`         | When desktop visitors get the page: `no-destination` (default, only when there's nowhere else to go), `always`, or `off` |
| `mobile`          | Phones without a Universal Link / App Link: `store` (default, the store redirect) or `page`             |
| `appName`         | Shown in the page header, up to 60 characters                                                           |
| `appIconUrl`      | App icon (http or https)                                                                                 |
| `appWebsiteUrl`   | Your website; the header links to it when set                                                            |
| `accentColor`     | Buttons and links, six-digit hex (`#0f766e`)                                                             |
| `backgroundColor` | Fixes the page background, six-digit hex. Unset, the page follows the visitor's light/dark setting      |

A single link can opt out or in with its `launchpadMode` (`off` / `on`). An organization's own `settings.launchpad` overrides these settings one field at a time, so it can change just the color and keep your app name. That differs from `notFound`, where an organization's settings replace the instance's as a whole.

### Docker Compose Configuration

The `docker-compose.yml` file includes:
- **LinkForty API** - Main application server
- **PostgreSQL** - Database for persistent storage
- **Redis** - Caching layer for performance

#### Customizing Ports

Edit your `.env` file:
```env
LINKFORTY_PORT=8080  # Change API port
POSTGRES_PORT=5433   # Change Postgres port
REDIS_PORT=6380      # Change Redis port
```

#### Using Your Own Database

If you have an existing PostgreSQL or Redis instance:

```yaml
# docker-compose.yml
services:
  linkforty:
    image: linkforty/core:latest
    environment:
      DATABASE_URL: postgresql://user:pass@your-db-host:5432/linkforty
      REDIS_URL: redis://your-redis-host:6379
    # Remove the postgres and redis services
```

## Production Deployment

### Security Best Practices

1. **Change default passwords:**
   ```bash
   # Generate secure random password
   openssl rand -base64 32
   ```

2. **Use secrets for sensitive data:**
   ```bash
   # Create a secrets file
   echo "postgresql://user:$(openssl rand -base64 32)@postgres:5432/linkforty" > db_url.secret
   ```

   ```yaml
   # docker-compose.yml
   services:
     linkforty:
       secrets:
         - db_url
   secrets:
     db_url:
       file: ./db_url.secret
   ```

3. **Use a reverse proxy (Nginx/Traefik):**
   ```yaml
   # Add Nginx service
   services:
     nginx:
       image: nginx:alpine
       ports:
         - "80:80"
         - "443:443"
       volumes:
         - ./nginx.conf:/etc/nginx/nginx.conf:ro
         - ./ssl:/etc/nginx/ssl:ro
   ```

### Persistent Data

Volumes are automatically created for:
- `postgres_data` - Database files
- `redis_data` - Redis persistence

**Backup your data:**
```bash
# Backup PostgreSQL
docker-compose exec postgres pg_dump -U linkforty linkforty > backup.sql

# Backup volumes
docker run --rm -v linkforty_postgres_data:/data -v $(pwd):/backup alpine \
  tar czf /backup/postgres-backup.tar.gz /data
```

### Health Checks

The server exposes two endpoints:

| Endpoint        | Checks                              | Use for                                    |
|-----------------|-------------------------------------|--------------------------------------------|
| `/health`       | Process is up. Never touches the DB | Liveness probes — a DB blip won't restart you |
| `/health/ready` | Database reachable (+ Redis status) | Readiness probes, load balancer draining   |

`/health/ready` returns `503` when the database is unreachable:

```bash
curl -s localhost:3000/health/ready
# {"status":"ok","checks":{"database":"ok","redis":"ok"}}
```

Redis is an optional cache with database fallback, so a Redis failure is reported
in `checks` but does not make the instance unready.

The container's built-in `HEALTHCHECK` targets `/health/ready`:

```bash
# Check container health
docker ps

# View health check logs
docker inspect --format='{{json .State.Health}}' linkforty | jq
```

## Versioning

### Available Tags

- `latest` - Latest stable release
- `1.6.0` - Specific version
- `1.6` - Latest patch of minor version
- `1` - Latest minor of major version
- `sha-abc123` - Specific commit build

### Pinning Versions

**Recommended for production:**
```yaml
services:
  linkforty:
    image: linkforty/core:1.6.0  # Pin to specific version
```

### Updating

```bash
# Pull latest version
docker-compose pull

# Restart with new version
docker-compose up -d

# View logs
docker-compose logs -f linkforty
```

## Troubleshooting

### Container won't start

1. **Check logs:**
   ```bash
   docker-compose logs linkforty
   ```

2. **Verify database connection:**
   ```bash
   docker-compose exec linkforty sh -c 'echo "SELECT 1" | psql $DATABASE_URL'
   ```

3. **Check health status:**
   ```bash
   docker-compose ps
   ```

### Database migration issues

Run migrations manually:
```bash
docker-compose exec linkforty tsx dist/scripts/migrate.js
```

### Port already in use

Change the port mapping in `.env`:
```env
LINKFORTY_PORT=8080
```

Or use different ports in docker-compose:
```yaml
services:
  linkforty:
    ports:
      - "8080:3000"  # External:Internal
```

## Advanced Configuration

### ARM64 Machines

The published images are `linux/amd64` only. On an ARM64 machine, such as an Apple silicon Mac, there are two ways to run LinkForty:

- **Build from source (recommended).** The image is built for your machine and runs natively. Follow [Development Mode](#development-mode).
- **Run the published image under emulation.** This is slower, and Docker needs AMD64 emulation, which Docker Desktop includes. Add `--platform linux/amd64`:

  ```bash
  docker run -d \
    --platform linux/amd64 \
    --name linkforty \
    -p 3000:3000 \
    -e DATABASE_URL=postgresql://user:pass@host:5432/db \
    -e REDIS_URL=redis://host:6379 \
    linkforty/core:latest
  ```

  With Docker Compose, set the platform on the `linkforty` service in `docker-compose.yml`:

  ```yaml
  services:
    linkforty:
      image: linkforty/core:latest
      platform: linux/amd64
  ```

### Custom Dockerfile

If you need to customize the image:

```dockerfile
FROM linkforty/core:latest

# Add custom scripts
COPY ./custom-scripts /app/scripts

# Install additional tools
RUN apk add --no-cache curl

# Custom entrypoint
COPY ./entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]
```

### Development Mode

Build the image from source and run it with PostgreSQL and Redis:

1. **Clone the repository:**
   ```bash
   git clone https://github.com/linkforty/core.git
   cd core
   ```

2. **Switch the `linkforty` service to the local build.** In `docker-compose.yml`, comment out `image:` and uncomment `build:`:
   ```yaml
   linkforty:
     # image: linkforty/core:latest
     build:
       context: .
       dockerfile: Dockerfile
   ```

3. **Build and start:**
   ```bash
   docker compose up -d --build
   ```

## GitHub Actions Auto-Publishing

Images are automatically published when:
- **A GitHub release is published** (e.g., `v1.6.0`) → Pushes the version tags (`1.6.0`, `1.6`, `1`) and updates `latest`
- **Main branch updated** → Updates `latest` tag
- **Pull requests** → Test build only (not published)

### Setting Up Auto-Publishing (For Maintainers)

1. Create Docker Hub access token at https://hub.docker.com/settings/security

2. Add GitHub secrets:
   - Go to repository Settings → Secrets and variables → Actions
   - Add `DOCKERHUB_USERNAME` (your Docker Hub username)
   - Add `DOCKERHUB_TOKEN` (your access token)

3. Merge a releasable commit to `main` (for example `feat:` or `fix:`; `.releaserc.json` lists which commit types release). Don't create the version tag by hand: pushing a tag doesn't start an image build.

4. GitHub Actions will automatically:
   - Run semantic-release, which creates the version tag and the GitHub release with its notes
   - Build the Docker image from that release and push it to Docker Hub
   - Test the published image with Docker Compose

## Support

- **Issues:** https://github.com/linkforty/core/issues
- **Discussions:** https://github.com/linkforty/core/discussions
- **Documentation:** https://docs.linkforty.com

## License

MIT License - see [LICENSE](LICENSE) for details
