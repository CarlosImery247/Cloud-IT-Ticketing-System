# Cloud IT Help Desk: Requirements

Serverless IT ticketing system on AWS. This document lists what the system must do (functional), how well it must do it (non-functional), the AWS resources required, and what is needed to rebuild the environment with **AWS CloudFormation** in a second location for backup and recovery.

| | |
|---|---|
| **Primary region** | `us-east-2` (Ohio) |
| **Backup region** | `us-west-2` (Oregon) |
| **Version** | v2.0.0 |
| **Owners** | Carlos Imery & Jose Chaparro |

---

## 1. Scope

**In scope**
- Web application where users create tickets and administrators manage them.
- Authentication, authorization, hosting, monitoring and alerting on AWS.
- Infrastructure defined as CloudFormation and deployable to more than one region.
- Backup and recovery of ticket data and infrastructure.
- Automatic multi-region failover

**Out of scope (current version)**
- Email or chat notifications to ticket creators.
- File attachments on tickets.
- Ticket assignment, comments and SLA tracking.


---

## 2. User roles

| Role | How identified | Capabilities |
|---|---|---|
| **User** | Signed-in Cognito user, no group | Create tickets, list tickets |
| **Admin** | Member of the Cognito group `Admin` (case-sensitive) | Everything a user can do, plus update ticket status |
| **Anonymous** | No valid token | No access to any API route |

---

## 3. Functional requirements

| ID | Requirement | Status |
|---|---|---|
| FR-1 | A signed-in user can create a ticket with a title and a description. | ✅ |
| FR-2 | The title is required, a non-empty string, max 150 characters. The description is required, a non-empty string, max 2000 characters. Invalid input returns `400`. | ✅ |
| FR-3 | New tickets get a unique `ticket_id` (UUID), status `Open` and a UTC `created_at` timestamp. | ✅ |
| FR-4 | A signed-in user can list tickets (`GET /tickets`). Regular users receive only the tickets they created. Admins receive all tickets. Results handle pagination. | ✅ |
| FR-5 | Only `Admin` users can change a ticket's status (`PATCH /tickets/{ticket_id}`). Others receive `403`. | ✅ |
| FR-6 | Allowed statuses are exactly `Open`, `In Progress` and `Resolved`. Anything else returns `400`. | ✅ |
| FR-7 | Updating a ticket that doesn't exist returns `404`. | ✅ |
| FR-8 | No API route is public. Requests without a valid token return `401`. | ✅ |
| FR-9 | Users sign in through the Cognito Hosted UI (Authorization Code flow with PKCE). | ✅ |
| FR-10 | The frontend is a static site (`index.html`, `style.css`, `app.js`) served over HTTPS. | ✅ Files Hosted on S3 only accessible by CloudFront |
| FR-11 | The frontend shows status-change controls only to Admin users. | ✅ |

### API contract

| Method | Route | Auth | Body | Success | Errors |
|---|---|---|---|---|---|
| POST | `/tickets` | Any valid token | `{"title","description"}` | `201` + ticket | `400`, `401` |
| GET | `/tickets` | Any valid token | none | `200` + array (own tickets; all tickets for Admin) | `401` |
| PATCH | `/tickets/{ticket_id}` | Valid token + `Admin` | `{"status"}` | `200` + updated ticket | `400`, `401`, `403`, `404` |

---

## 4. Non-functional requirements

### 4.1 Security

| ID | Requirement | Status |
|---|---|---|
| NFR-S1 | The S3 bucket blocks all public access. Only the CloudFront distribution can read it (Origin Access Control). | ✅ |
| NFR-S2 | A JWT authorizer validates the issuer and audience on every API route. | ✅ |
| NFR-S3 | Admin status comes from the verified `cognito:groups` claim, never from client input. | ✅ |
| NFR-S4 | The Lambda role grants only `PutItem`, `GetItem`, `Scan`, `UpdateItem` on the `Tickets` table, plus CloudWatch Logs write access. | ✅ |
| NFR-S5 | All traffic is HTTPS (CloudFront redirects HTTP to HTTPS). | ✅ |
| NFR-S6 | CORS allows only the CloudFront origin (not `*`) in production. | ✅ |
| NFR-S7 | Implicit grant is disabled on the Cognito app client. The app client has no secret. | ✅ |
| NFR-S8 | No secrets, tokens, passwords or account IDs are stored in the repository or templates. | ✅ |
| NFR-S9 | Logs do not contain tokens or full ticket content. | ✅ |

### 4.2 Availability and reliability

| ID | Requirement | Status |
|---|---|---|
| NFR-A1 | The system relies on regional managed services, which are multi-AZ by default. No single-AZ components. | ✅ |
| NFR-A2 | Target **RPO** for ticket data: seconds, using continuous replication to `us-west-2` (DynamoDB global table; replication lag is typically about a second but is not guaranteed). Cognito users are excluded (see 6.3). | 🔲 |
| NFR-A3 | Target **RTO** (maximum acceptable time to restore service): `4 hours`. | 🔲 |
| NFR-A4 | The complete environment can be recreated in another region from CloudFormation templates and repository contents alone, except for the manual items in section 6.3. | 🔲 |

### 4.3 Monitoring and operations

| ID | Requirement | Status |
|---|---|---|
| NFR-M1 | Lambda logs go to `/aws/lambda/cloud-help-desk-api` with a defined retention period (e.g. 1 month). | ✅ |
| NFR-M2 | Application errors are logged with the `ERROR` prefix. | ✅ |
| NFR-M3 | An alarm on Lambda `Errors` (Sum ≥ 1 in 5 min) notifies the SNS topic. | ✅ |
| NFR-M4 | A metric filter (`ERROR` → `CloudHelpDesk/AppErrors`) and an alarm on it (Sum ≥ 1 in 5 min) notify the SNS topic. The alarm uses the `CloudHelpDesk` namespace with no dimensions. | ✅ |
| NFR-M5 | An alarm on API Gateway `5xx`. | 🔲 |
| NFR-M6 | The SNS email subscription is confirmed by the recipient. | ✅ Manual |

### 4.4 Performance, cost and maintainability

| ID | Requirement |
|---|---|
| NFR-P1 | Typical API responses complete in under 1s. |
| NFR-C1 | DynamoDB uses on-demand capacity. Log retention is limited to control cost. Unused environments (e.g. test copies) are deleted. |
| NFR-C2 | Every resource is tagged with `Project=CloudHelpDesk` and `Environment=<name>`. |
| NFR-D1 | Infrastructure is defined in version-controlled CloudFormation templates. |
| NFR-D2 | Documentation (`README.md`, this file, architecture diagram) is kept in the GitHub repository. |

---

## 5. AWS resource requirements

### 5.1 Resource inventory

| Service | Resource | Key settings |
|---|---|---|
| **DynamoDB** | Global table `Tickets` (primary `us-east-2`, replica `us-west-2`) | Partition key `ticket_id` (String), no sort key, on-demand capacity, streams enabled (new and old images, required for replication), point-in-time recovery on each replica, GSI `created_by-index` (partition key `created_by`) |
| **IAM** | Role `CloudHelpDeskLambdaRole` | Trust: Lambda. `AWSLambdaBasicExecutionRole` + inline policy `TicketsTableAccess` (see 5.2) |
| **Lambda** | `cloud-help-desk-api` | Python 3.13, handler `lambda_function.lambda_handler`, optional env var `TABLE_NAME` (default `Tickets`) |
| **API Gateway** | HTTP API `cloud-help-desk-http-api` | Payload format 2.0, `$default` stage with auto-deploy, routes below, CORS configured |
| **Cognito** | User pool, app client `cloud-help-desk-web`, group `Admin`, domain prefix | Email sign-in, SPA client with no secret, auth code grant, scopes `openid` and `email`, callback and sign-out URLs = CloudFront URL |
| **API Gateway** | JWT authorizer `cognito-jwt` | Identity source `$request.header.Authorization`, issuer `https://cognito-idp.<REGION>.amazonaws.com/<USER_POOL_ID>`, audience = app client ID |
| **S3** | Frontend bucket | Globally unique name, Block Public Access on, versioning enabled (recommended) |
| **CloudFront** | Distribution | S3 origin via OAC, redirect HTTP to HTTPS, GET/HEAD, default root object `index.html` |
| **CloudWatch** | Log group, metric filter `AppErrors`, 2 alarms (+ optional API 5xx) | See NFR-M1 to M5 |
| **SNS** | Topic `cloud-help-desk-alerts` | Email subscription |

Routes (all attached to `cognito-jwt` and the Lambda integration): `POST /tickets`, `GET /tickets`, `PATCH /tickets/{ticket_id}`.

### 5.2 Lambda role permissions

```json
{
  "Effect": "Allow",
  "Action": ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:Scan", "dynamodb:Query", "dynamodb:UpdateItem"],
  "Resource": [
    "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/Tickets",
    "arn:aws:dynamodb:<REGION>:<ACCOUNT_ID>:table/Tickets/index/created_by-index"
  ]
}
```

---

## 6. CloudFormation requirements

### 6.1 Template layout

**Decision D-5: one template, deployed once per region.**

`cloud-help-desk.yaml` contains every resource (table, IAM role, Lambda, HTTP API, Cognito, S3, CloudFront, monitoring). It is deployed to `us-east-2` with `IsPrimary=true` and to `us-west-2` with `IsPrimary=false`.

| Condition | Primary stack (`us-east-2`) | Backup stack (`us-west-2`) |
|---|---|---|
| DynamoDB | Creates the **global table** `Tickets` with the replica in `us-west-2` | Creates nothing. Uses the replica that the primary stack created |
| IAM, Lambda, API, Cognito, S3, CloudFront, CloudWatch, SNS | Created | Created (own copy, own URLs) |

Deploy order: primary stack first (it creates the replica), then the backup stack.

Within the template, resource dependencies are handled by references (CloudFront domain → Cognito callback URL and API CORS), so no cross-stack imports are needed.

### 6.2 Parameters (make the template reusable across regions and environments)

| Parameter | Example | Notes |
|---|---|---|
| `Environment` | `prod`, `dr`, `staging` | Used in names and tags |
| `IsPrimary` | `true` / `false` | Only the primary stack creates the DynamoDB global table |
| `ReplicaRegion` | `us-west-2` | Used by the primary stack when creating the global table |
| `TableName` | `Tickets` | Same table name in every region keeps the Lambda code unchanged |
| `FrontendBucketName` | `cloud-help-desk-frontend-<suffix>-<region>` | **Must be globally unique.** Include region in the name |
| `CognitoDomainPrefix` | `cloud-help-desk-<suffix>` | Must be unique |
| `AlertEmail` | `team@example.com` | For the SNS subscription |
| `LogRetentionDays` | `30` | |
| `LambdaCodeBucket` / `LambdaCodeKey` | | Needed if the Lambda code is loaded from S3 (see below) |

### 6.3 Design rules and known limitations

| # | Rule or limitation | What to do |
|---|---|---|
| 1 | **IAM role names are global across regions.** A fixed `RoleName: CloudHelpDeskLambdaRole` in two regions in the same account causes a name collision. | Let CloudFormation generate the name, or add the region/environment to it (`CloudHelpDeskLambdaRole-${Environment}`). |
| 2 | **S3 bucket names are globally unique.** | Include region and a suffix in the name, via the parameter above. |
| 3 | **Cognito user pools are regional and are not replicated automatically.** Users and passwords do not copy to another region. | Recreate the pool and group from the template, then re-create or re-invite users. Passwords cannot be exported. Document this as a recovery step. |
| 4 | **Cognito callback URL depends on the CloudFront domain**, and **API CORS depends on it too.** | Create the frontend stack first. Pass `!GetAtt Distribution.DomainName` to the auth and backend stacks through stack outputs (`Fn::ImportValue`) or parameters. |
| 5 | **Frontend config (`app.js`) needs the API URL, Cognito domain, client ID and redirect URI.** These differ per region. | Output them from the stacks and keep them in a small `config.js` generated at deploy time, so `app.js` has no hard-coded values. |
| 6 | **The SNS email subscription must be confirmed by the recipient.** | Manual step after deployment. |
| 7 | **Cognito users, passwords and group membership of real users** are data, not infrastructure. | Create test users manually, or script them separately. |
| 8 | **Lambda code** must be supplied to CloudFormation. | Either inline (`ZipFile`, fine for a single small file) or upload a zip to an S3 bucket **in the target region** and reference it. |
| 9 | **Frontend files are not created by CloudFormation.** | Upload `index.html`, `style.css` and `app.js` to the bucket after the stack is created, then invalidate CloudFront. |
| 10 | **CloudFront is a global service.** A second region gets its own distribution and domain unless you add origin groups or a custom domain. | Decide in D-3. |
| 11 | Deleting a stack that owns a non-empty S3 bucket fails. | Empty the bucket first. |
| 12 | **Global tables copy every write, including bad ones.** An accidental delete or corrupt update also appears in the replica. | Keep point-in-time recovery and AWS Backup (BR-1 to BR-3). Replication is not a substitute for backups. |
| 13 | **The replica is owned by the primary stack.** The backup stack must not try to create a table named `Tickets`. | Use the `IsPrimary` condition. Deleting the primary stack affects the replica, so use `DeletionPolicy: Retain` on the table. |
| 14 | **Cognito tokens are region-specific.** A token issued by the `us-east-2` pool is not valid on the `us-west-2` API. | Users sign in again on the backup site, which uses its own pool and client ID. |

Templates should use `DeletionPolicy: Retain` (or `Snapshot` where supported) on the DynamoDB table in production so data survives an accidental stack deletion.

---

## 7. Backup and recovery requirements

| ID | Requirement | Mechanism |
|---|---|---|
| BR-1 | Ticket data can be restored to any point in the last `31` days. | DynamoDB **point-in-time recovery** |
| BR-2 | Scheduled backups with a defined retention. | **AWS Backup** plan (e.g. daily, `7` days retention) |
| BR-3 | Backups are copied to the backup region. | AWS Backup **cross-region copy** |
| BR-4 | Ticket data is continuously replicated to the backup region (low RPO). | DynamoDB **global table** with a replica in `us-west-2` |
| BR-5 | Frontend files can be redeployed from the repository. | Source of truth is Git. Enable S3 **versioning** on the bucket |
| BR-6 | Infrastructure can be recreated from templates. | CloudFormation templates in Git |
| BR-7 | Lambda code is versioned and available in the backup region. | Git + code zip in an S3 bucket in each region (or inline code) |
| BR-8 | A documented, tested recovery procedure exists. | Runbook (section 8) with at least one tested drill |

### Recovery strategy options

| Strategy | Description | Typical RPO / RTO | Cost |
|---|---|---|---|
| **Backup and restore** | Only backups exist in the second region. Stacks are deployed and data restored after an incident. | Hours / hours | Lowest |
| **Pilot light** | Stacks are deployed in the second region with an empty or replicated table, ready to be used. | Minutes / under an hour | Low |
| **Warm standby** | Full copy running in the second region with replicated data. | Seconds–minutes / minutes | Higher |

**Chosen strategy (D-2): pilot light.** The full stack is deployed in `us-west-2` and the table replicates continuously, but no users are sent there until recovery. Because Lambda, API Gateway and the other services cost almost nothing when idle, this is close to a warm standby for very little money. Recovery means giving users the backup CloudFront URL, re-creating their Cognito accounts, and running the acceptance tests.

---

## 8. Deployment and recovery runbook (outline)

**Deploy to a region (primary, backup, or staging)**

1. Choose the target region and set the parameters.
2. Deploy `04-frontend` → `01-data` → `02-backend` → `03-auth` → `05-monitoring` (or the single template).
3. Upload the frontend files, with `config.js` filled in from the stack outputs, and invalidate CloudFront.
4. Confirm the SNS email subscription.
5. Create the `Admin` group membership and test users.
6. Run the acceptance tests (section 10).

**Recover in the backup region**

1. Deploy the stacks to the backup region (skip if already deployed).
2. Confirm the `us-west-2` replica holds current data. If the data itself is damaged, restore from point-in-time recovery or the AWS Backup copy.
3. Re-create or re-invite Cognito users.
4. Point users to the new CloudFront URL (or switch the custom domain/DNS if one is used).
5. Run the acceptance tests and record the recovery time.

---

## 9. Decisions

| ID | Decision | Choice | Notes |
|---|---|---|---|
| D-1 | Location of the second copy | **`us-west-2` (Oregon)** |  |
| D-2 | Recovery strategy | **Pilot light** | See section 7 |
| D-3 | How users reach the backup site | **Separate CloudFront URL** | No custom domain or Route 53. Users are told the new URL during an incident |
| D-4 | Ticket replication | **Continuous, via DynamoDB global table** | Low RPO. Backups still required (6.3, item 12) |
| D-5 | Template structure | **Single template** | Uses the `IsPrimary` condition (6.1) |
| D-6 | Ticket visibility | **Users see only their own tickets; Admins see all** | Requires `created_by` (FR-12) |

---

## 10. Acceptance criteria

The environment, in every region where it is deployed, is accepted when all of these pass.

| # | Test | Expected |
|---|---|---|
| 1 | `GET /tickets` with no token | `401` |
| 2 | `GET /tickets` with a valid user token | `200` |
| 3 | `POST /tickets` with a valid title and description | `201`, status `Open` |
| 4 | `POST /tickets` with an empty title | `400` |
| 5 | `PATCH /tickets/{id}` as a regular user | `403` |
| 6 | `PATCH /tickets/{id}` as Admin with `{"status":"In Progress"}` | `200` |
| 7 | `PATCH` as Admin with an invalid status | `400` |
| 8 | `PATCH` on a nonexistent ticket as Admin | `404` |
| 9 | Open the CloudFront URL, sign in, and return to the site | No `redirect_mismatch`, token obtained |
| 10 | Request the S3 bucket URL directly | Access denied (bucket is private) |
| 11 | Trigger a logged error | `AppErrors` alarm goes to *In alarm* and an email arrives |
| 12 | Create a ticket in `us-east-2`, then read the table in `us-west-2` | The ticket appears in the replica within seconds |
| 13 | Restore the DynamoDB table from a backup | Data readable by the Lambda |
| 14 | List tickets as user A, then as user B | Each sees only their own tickets |
| 15 | List tickets as Admin | All tickets are returned |
| 16 | Sign in on the `us-west-2` site with a user created in that pool, and run tests 1 to 8 | All pass |

---

## 11. Assumptions and risks

- All steps so far were done in the console. CloudFormation templates will be written from the settings in this document, and each setting should be checked against the live environment.
- The Lambda code and the Admin check rely on the `cognito:groups` claim arriving as a bracketed string (e.g. `"[Admin]"`) in HTTP APIs.
- Cognito user data is not automatically recoverable across regions (see 6.3, item 3).
- Service features and limits change over time. Verify details such as global table configuration and Cognito limits in the current AWS documentation before implementing.
