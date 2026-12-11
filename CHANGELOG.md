# Changelog

All notable changes are documented here. Versions follow [Semantic Versioning](https://semver.org/).

## [2.5.0] — 2026-12-11

### Added
- Multi-region recovery documentation for the Ohio (`us-east-2`) primary and Oregon (`us-west-2`) backup.
- DynamoDB global table replication and point-in-time recovery guidance for ticket data.
- Private S3 backup origin and CloudFront origin failover guidance for the static frontend.

### Known limitations / planned hardening
- CloudFront origin failover covers the static site. Regional API and sign-in recovery require a backup deployment and frontend configuration changes.
- Cognito administrator accounts must be provisioned separately in the backup region.

### Files
- `README.md`
- `VERSION`

## [2.0.0] — 2026-11-29 (proposed)

### Added
- Operations Overview admin dashboard with live ticket counts for Open, In Progress and Resolved.
- Ticket distribution donut chart, resolution percentage and ticket intake graph for the previous seven calendar days.
- Search, status filters and sorting in the administrator ticket queue.
- Public ticket lookup using ticket ID and a private tracking code (POST `/tickets/lookup`).
- AWS Cognito OAuth 2.0 authorization-code flow with PKCE for administrator sign-in.
- Updated dark blue/violet interface and responsive presentation.

### Changed
- Ticket creation (POST `/tickets`) supports users without registration.
- Administrators can list tickets and update their status; both actions require AWS API authorization and Lambda's `Admin` group check.
- Tracking codes are generated with `secrets.token_urlsafe(32)` and stored as SHA-256 hashes in DynamoDB.
- Admin APIs omit private tracking hashes from their response.

### API in v2.0.0
| Method | Route | Access |
| --- | --- | --- |
| POST | `/tickets` | Public |
| POST | `/tickets/lookup` | Public; ticket ID + private tracking code required |
| GET | `/tickets` | Cognito-authenticated `Admin` |
| PATCH | `/tickets/{id}` | Cognito-authenticated `Admin` |

### Known limitations / planned hardening
- API Gateway rate limits, bot-abuse controls, cost alarms and automated tests should be configured before production use.
- `GET /tickets` uses a DynamoDB Scan, which is adequate only for a small demo dataset; consider pagination/indexes when scaling.
- The frontend's Logout clears its local access token but does not necessarily terminate Cognito's managed login session.
- Ticket status changes have no audit trail. The seven-day graph uses the ticket `created_at` value only.
- `app.js` includes public API and Cognito client identifiers. Never commit AWS credentials, tokens or ticket tracking codes.

### Files
- `frontend/index.html`
- `frontend/app.js`
- `frontend/style.css`
- `lambda/lambda_function.py`

### Collaboration
This version is proposed as a pull request to preserve the original code on `main` until both maintainers review it.

## Earlier version — original implementation
See the original `main` Git history and README prior to the v2.0.0 pull request.
