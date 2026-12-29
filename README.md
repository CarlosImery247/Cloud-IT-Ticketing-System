# Cloud IT Help Desk (Serverless Ticketing System on AWS)
 
A serverless IT help desk on AWS. Anyone can submit a ticket without an account and check its status with a ticket ID and private tracking code. Administrators sign in through Amazon Cognito to view, search and update tickets from an operations dashboard.
 
The project demonstrates AWS cloud foundations: serverless compute, least-privilege IAM, monitoring and alerting, and multi-region recovery.
 
**Regions:** `us-east-2` (Ohio, primary) and `us-west-2` (Oregon, backup)  
**Team:** [Carlos Imery](https://github.com/CarlosImery247) & [Jose Chaparro](https://github.com/JoseCNPY)  
**Live demo:** [Live Demo](https://d2v3qu2mwfvink.cloudfront.net/)
 
---
 
## Table of contents
 
1. [Architecture](#1-architecture)
2. [Prerequisites](#2-prerequisites)
3. [Deployment steps](#3-deployment-steps)
   - [Step 1: DynamoDB table](#step-1-dynamodb-table)
   - [Step 2: IAM role](#step-2-iam-role)
   - [Step 3: Lambda function](#step-3-lambda-function)
   - [Step 4: API Gateway (HTTP API)](#step-4-api-gateway-http-api)
   - [Step 5: Cognito user pool and Admin group](#step-5-cognito-user-pool-and-admin-group)
   - [Step 6: JWT authorizer](#step-6-jwt-authorizer)
   - [Step 7: S3 bucket and CloudFront](#step-7-s3-bucket-and-cloudfront)
   - [Step 8: Connect Cognito and CORS to CloudFront](#step-8-connect-cognito-and-cors-to-cloudfront)
   - [Step 9: CloudWatch monitoring](#step-9-cloudwatch-monitoring)
   - [Step 10: Multi-region backup and failover](#step-10-multi-region-backup-and-failover-us-west-2)
4. [Testing](#4-testing)
5. [Troubleshooting](#5-troubleshooting)
6. [Security notes](#6-security-notes)
7. [Cleanup](#7-cleanup)
8. [Repository structure](#8-repository-structure)
 
---
 
## 1. Architecture
 
![Cloud IT Help Desk AWS architecture diagram](docs/AWS_Architecture.png)
 
| Service | Role in the system |
|---|---|
| **S3 + CloudFront** | Hosts the static frontend over HTTPS. The bucket is private and only CloudFront can read it (Origin Access Control). |
| **Cognito** | Administrator sign-in and the `Admin` group. |
| **API Gateway (HTTP API)** | Public entry point. A JWT authorizer validates Cognito tokens on administrator routes. |
| **Lambda** | Business logic: create and look up tickets; list and update them (admins only). |
| **DynamoDB** | Stores tickets. |
| **CloudWatch + SNS** | Logs, error alarms and email alerts. |
 
### Access rules
 
| Action | Route | Who can do it |
|---|---|---|
| Create ticket | `POST /tickets` | Anyone |
| Look up a ticket | `POST /tickets/lookup` | Anyone with the ticket ID and tracking code |
| List tickets | `GET /tickets` | `Admin` group only |
| Update status | `PATCH /tickets/{ticket_id}` | `Admin` group only |
 
The two public routes need no sign-in. Administrator routes return `401` without a valid token and `403` if the user is not in the `Admin` group.
 
Each new ticket returns a random tracking code once. Only its SHA-256 hash is stored.
 
---
 
## 2. Prerequisites
 
- An AWS account with permissions to manage Lambda, DynamoDB, API Gateway, Cognito, S3, CloudFront, IAM, CloudWatch and SNS.
- All steps were done in the **AWS Management Console** (no CLI required).
- Make sure the console region is **US East (Ohio) `us-east-2`** for every regional service. (CloudFront is global.)
- A tool to send HTTP requests with headers, such as Postman or Insomnia.
 
---
 
## 3. Deployment steps
 
> Replace every `<PLACEHOLDER>` with your own value. Do **not** commit real account IDs, client IDs or tokens to a public repository.
 
### Step 1: DynamoDB table
 
1. Go to **DynamoDB → Tables → Create table**.
2. **Table name:** `Tickets`
3. **Partition key:** `ticket_id` (String). No sort key.
4. Leave the remaining settings as default (on-demand capacity is a good fit for this project).
5. Click **Create table**.
 
 
### Step 2: IAM role
 
1. Go to **IAM → Roles → Create role**.
2. **Trusted entity:** AWS service → **Lambda**.
3. Attach **AWSLambdaBasicExecutionRole** (allows writing logs to CloudWatch).
4. **Role name:** `CloudHelpDeskLambdaRole`.
5. After creating the role, open it and choose **Add permissions → Create inline policy → JSON**:
 
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "TicketsTableAccess",
      "Effect": "Allow",
      "Action": [
        "dynamodb:PutItem",
        "dynamodb:GetItem",
        "dynamodb:Scan",
        "dynamodb:UpdateItem"
      ],
      "Resource": "arn:aws:dynamodb:us-east-2:<ACCOUNT_ID>:table/Tickets"
    }
  ]
}
```
 
6. Name the policy `TicketsTableAccess` and create it.
 
### Step 3: Lambda function
 
1. Go to **Lambda → Create function → Author from scratch**.
2. **Function name:** `cloud-help-desk-api`
3. **Runtime:** Python 3.13
4. **Execution role:** use existing role → `CloudHelpDeskLambdaRole`
5. In the **Code** tab, paste the contents of [`lambda/lambda_function.py`](lambda/lambda_function.py) and click **Deploy**.
6. Confirm **Runtime settings → Handler** is `lambda_function.lambda_handler`.
7. *(Optional)* **Configuration → Environment variables:** `TABLE_NAME = Tickets`. If the variable is missing, the code defaults to `Tickets`.
 
**What the function does:**
 
- `POST /tickets` validates the title (max 150 characters) and description (max 2000), stores the ticket as `Open`, and returns the ticket ID and tracking code.
- `POST /tickets/lookup` returns a ticket's ID, title, status and creation time if the tracking code matches.
- `GET /tickets` returns all tickets to administrators (paginated scan), without tracking hashes.
- `PATCH /tickets/{ticket_id}` updates the status. Allowed values: `Open`, `In Progress`, `Resolved`. Returns `403` unless the caller belongs to the `Admin` group.
- Errors are logged with `logger.exception("ERROR ...")` so CloudWatch can alarm on them (see Step 9).
 
> **Admin check:** API Gateway passes the `cognito:groups` claim to Lambda as a string such as `"[Admin]"`, not a list. The `is_admin` function strips the brackets and splits the string before checking for `Admin`.
 
### Step 4: API Gateway (HTTP API)
 
1. Go to **API Gateway → Create API → HTTP API → Build**.
2. **Add integration → Lambda** → `cloud-help-desk-api`, payload format **2.0**.
3. **API name:** `cloud-help-desk-http-api`.
4. Create these routes, all pointing to the same Lambda integration:
 
   | Method | Route |
   |---|---|
   | POST | `/tickets` |
   | GET | `/tickets` |
   | PATCH | `/tickets/{ticket_id}` |
   | POST | `/tickets/lookup` |
 
5. Keep the `$default` stage with **auto-deploy** enabled.
6. Copy the **Invoke URL**: `https://<API_ID>.execute-api.us-east-2.amazonaws.com`
7. **CORS → Configure:**
   - **Allow origins:** `*` for now (tightened in Step 8)
   - **Allow methods:** `GET, POST, PATCH, OPTIONS`
   - **Allow headers:** `content-type, authorization`
 
> The console automatically grants API Gateway permission to invoke the Lambda. The Lambda role only controls what the Lambda can do (DynamoDB and logs), not who can call it.
 
### Step 5: Cognito user pool and Admin group
 
**Create the user pool**
 
1. Go to **Cognito → User pools → Create user pool**.
2. **Application type:** Single-page application (creates an app client without a secret).
3. **Sign-in identifier:** Email.
4. **App client name:** `cloud-help-desk-web`.
5. **Return URL:** `http://localhost:3000` as a placeholder (replaced in Step 8).
6. Note the **User pool ID** (`us-east-2_XXXXXXXXX`) and the **App client ID**.
7. In the app client, enable `ALLOW_USER_SRP_AUTH` and `ALLOW_REFRESH_TOKEN_AUTH`.
 
**Create the Admin group**
 
1. **Groups → Create group.**
2. **Group name:** `Admin` (exact spelling, case-sensitive). Leave IAM role and precedence empty.
 
**Create users**
 
1. **Users → Create user** for the administrator (e.g. `admin@example.com`). Mark the email as verified and set a permanent password.
2. Add this user to the `Admin` group (**Groups → Admin → Add user to group**).
3. *(For testing)* Create a second user (e.g. `user@example.com`) and do **not** add them to any group.
 
> Users must sign in again after being added to a group so their token includes the `cognito:groups` claim.
 
### Step 6: JWT authorizer
 
1. **API Gateway → `cloud-help-desk-http-api` → Authorization → Manage authorizers → Create.**
2. Configure:
 
   | Field | Value |
   |---|---|
   | Type | JWT |
   | Name | `cognito-jwt` |
   | Identity source | `$request.header.Authorization` |
   | Issuer URL | `https://cognito-idp.us-east-2.amazonaws.com/<USER_POOL_ID>` |
   | Audience | `<APP_CLIENT_ID>` |
 
3. Go to **Attach authorizers to routes** and attach `cognito-jwt` to `GET /tickets` and `PATCH /tickets/{ticket_id}` only.
4. Confirm that `POST /tickets` and `POST /tickets/lookup` show **Authorizer: None**, and the other two do not.
 
> The Issuer URL uses the **User pool ID** (`us-east-2_...`), and the Audience uses the **App client ID**. Mixing them up causes `401` on every request. The Issuer URL must have no trailing slash.
 
### Step 7: S3 bucket and CloudFront
 
**S3 bucket**
 
1. **S3 → Create bucket** in `us-east-2`.
2. **Name:** `<UNIQUE_BUCKET_NAME>`.
3. Keep **Block all public access** turned **on**.
4. Upload `index.html`, `style.css`, `app.js` and your `config.js` (see Step 8) to the bucket root.
 
**CloudFront distribution**
 
1. **CloudFront → Create distribution.**
2. **Origin domain:** the S3 bucket (the regular `s3.us-east-2.amazonaws.com` endpoint, not the website endpoint).
3. **Origin access:** Origin access control settings → create a new OAC with defaults.
4. **Viewer protocol policy:** Redirect HTTP to HTTPS.
5. **Allowed HTTP methods:** GET, HEAD.
6. **Default root object:** `index.html`.
7. Create the distribution and wait until it finishes deploying.
 
**Bucket policy**
 
Either use the **Copy policy** button (CloudFront → distribution → Origins → edit origin) or paste this into **S3 → bucket → Permissions → Bucket policy**:
 
```json
{
  "Version": "2008-10-17",
  "Id": "PolicyForCloudFrontPrivateContent",
  "Statement": [
    {
      "Sid": "AllowCloudFrontServicePrincipal",
      "Effect": "Allow",
      "Principal": { "Service": "cloudfront.amazonaws.com" },
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::<UNIQUE_BUCKET_NAME>/*",
      "Condition": {
        "StringEquals": {
          "AWS:SourceArn": "arn:aws:cloudfront::<ACCOUNT_ID>:distribution/<DISTRIBUTION_ID>"
        }
      }
    }
  ]
}
```
 
If the bucket already has other statements, add this one to the existing `Statement` array instead of replacing them.
 
> Note that CloudFront may automatically create this bucket policy, and as such there could be no need to change the S3 policy at all.
 
**Updating files later:** CloudFront caches files. After re-uploading, create an invalidation (**CloudFront → distribution → Invalidations → Create**, path `/*`).
 
### Step 8: Connect Cognito and CORS to CloudFront
 
1. **Cognito → User pools → App clients → `cloud-help-desk-web` → Login pages → Edit:**
   - **Allowed callback URLs:** `https://<DISTRIBUTION_DOMAIN>.cloudfront.net`
   - **Allowed sign-out URLs:** the same URL
   - Confirm **Authorization code grant** is selected with scopes `openid` and `email`. Turn off **Implicit grant** if it was enabled for testing.
2. **API Gateway → `cloud-help-desk-http-api` → CORS → Edit:** replace `*` in **Allow origins** with `https://<DISTRIBUTION_DOMAIN>.cloudfront.net` (no trailing slash).
3. Create `config.js` next to `index.html`. The page loads it before `app.js`:
 
   ```javascript
   window.APP_CONFIG = {
     API_URL: "https://<API_ID>.execute-api.us-east-2.amazonaws.com",
     COGNITO_DOMAIN: "https://<DOMAIN_PREFIX>.auth.us-east-2.amazoncognito.com",
     COGNITO_CLIENT_ID: "<APP_CLIENT_ID>",
     REDIRECT_URI: "https://<DISTRIBUTION_DOMAIN>.cloudfront.net"
   };
   ```
 
   Administrators sign in with the authorization code flow with PKCE. The frontend sends the token as `Authorization: Bearer <token>` on administrator requests.
 
> The callback URL in Cognito must match `REDIRECT_URI` exactly, including `https` and any trailing slash.
 
### Step 9: CloudWatch monitoring
 
**9.1 Log group**
 
Lambda writes logs to `/aws/lambda/cloud-help-desk-api` automatically. Find it under **CloudWatch → Logs → Log management**. Set retention with **Actions → Edit retention setting** (e.g. 1 month).
 
**9.2 SNS topic for alerts**
 
1. **SNS → Topics → Create topic** → Standard → `cloud-help-desk-alerts`.
2. **Create subscription:** protocol Email, endpoint `<TEAM_EMAIL>`.
3. Confirm the subscription from the email AWS sends.
 
**9.3 Alarm on Lambda errors (built-in metric)**
 
1. **CloudWatch → Alarms → Create alarm → Select metric → Lambda → By Function Name → `cloud-help-desk-api` → Errors.**
2. **Statistic:** Sum, **Period:** 5 minutes, **Threshold:** greater/equal 1.
3. **Missing data treatment:** treat as good (not breaching).
4. **Notification:** SNS topic `cloud-help-desk-alerts`.
5. **Name:** `cloud-help-desk-lambda-errors`.
 
**9.4 Metric filter and alarm for logged application errors**
 
The code catches errors and returns a `500`, so Lambda's built-in `Errors` metric does not count them. A metric filter on the logs covers this case.
 
1. **Log group → Metric filters → Create metric filter.**
   - **Filter pattern:** `ERROR`
   - **Filter name:** `AppErrors`
   - **Metric namespace:** `CloudHelpDesk`
   - **Metric name:** `AppErrors`
   - **Metric value:** `1`, **Default value:** `0`
2. Create an alarm from **CloudHelpDesk → AppErrors** (Sum, 5 minutes, ≥ 1, same SNS topic) named `cloud-help-desk-app-errors`.
 
> The alarm namespace must be `CloudHelpDesk` with no dimensions, **not** `AWS/Lambda`. The `CloudHelpDesk` namespace only appears after the filter has matched at least one log line.
 
**9.5 Test the alerts**
 
1. Set the Lambda environment variable `TABLE_NAME` to a table that does not exist (e.g. `Tickets-test`).
2. In the Lambda **Test** tab, run:
 
   ```json
   {
     "requestContext": { "http": { "method": "POST" } },
     "rawPath": "/tickets",
     "body": "{\"title\":\"Test\",\"description\":\"Testing alerts\"}"
   }
   ```
 
3. Expect a `500` response and an `[ERROR] Database operation failed` log line. The alarm should move to **In alarm** and send an email.
4. **Remove the `TABLE_NAME` variable afterwards** so the real API keeps using `Tickets`.
 
---
 
### Step 10: Multi-region backup and failover (us-west-2)
 
Ohio (`us-east-2`) is primary and Oregon (`us-west-2`) is the backup. Users keep the Ohio CloudFront address.
 
**10.1 Replicate the data**
 
Add a global table replica of `Tickets` in `us-west-2`, and enable point-in-time recovery in both regions.
 
**10.2 Deploy the backup stack**
 
In `us-west-2`, upload the zipped Lambda code to an S3 bucket in that region, then deploy the CloudFormation template with `TableMode=ExistingReplica`. It creates a separate Lambda, HTTP API, Cognito pool, private S3 bucket, CloudFront distribution and alarms. Then:
 
1. Create an administrator in the Oregon user pool and add them to `Admin` (or set the `AdminEmail` parameter).
2. Confirm the SNS email subscription.
3. Upload `index.html`, `style.css`, `app.js` and an Oregon `config.js` to the backup bucket, using the stack outputs:
 
```javascript
window.APP_CONFIG = {
  API_URL: "<ApiUrl output>",
  COGNITO_DOMAIN: "<CognitoDomain output>",
  COGNITO_CLIENT_ID: "<CognitoClientId output>",
  REDIRECT_URI: window.location.origin + "/"
};
```
 
`window.location.origin` returns sign-in to whichever site the visitor is on.
 
**10.3 Set up CloudFront failover (on the Ohio distribution)**
 
1. Add the Oregon bucket as a second origin with Origin Access Control.
2. Create an origin group: Ohio primary, Oregon secondary, failover on `403, 404, 500, 502, 503, 504`.
3. Set the default behavior's origin to the group.
4. Let both distributions read the Oregon bucket:
 
```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "AllowBothCloudFrontDistributions",
    "Effect": "Allow",
    "Principal": { "Service": "cloudfront.amazonaws.com" },
    "Action": "s3:GetObject",
    "Resource": "arn:aws:s3:::<OREGON_BUCKET>/*",
    "Condition": { "StringEquals": { "AWS:SourceArn": ["<OHIO_DISTRIBUTION_ARN>", "<OREGON_DISTRIBUTION_ARN>"] } }
  }]
}
```
 
**10.4 Allow the Ohio address in Oregon**
 
- **API Gateway CORS:** add `https://<OHIO_DISTRIBUTION_DOMAIN>` (no trailing slash), keeping the Oregon origin.
- **Cognito app client:** add `https://<OHIO_DISTRIBUTION_DOMAIN>/` (with trailing slash) to the callback and sign-out URLs.
 
These console changes, and the bucket policy, are not in the CloudFormation template. A stack update could undo them.
 
**10.5 Test the failover**
 
1. Save a copy of the Ohio bucket policy, then change the CloudFront statement's `Effect` to `Deny`.
2. Create a `/*` invalidation on the Ohio distribution.
3. Open the Ohio address. The page should load from Oregon.
4. Submit a ticket, sign in with the Oregon administrator, and confirm the ticket is on the dashboard.
5. Restore the policy and invalidate again.
 
**Result:** passed. The page loaded at the Ohio address, a ticket was created, and it appeared on the admin dashboard.
 
**Limits:** this simulates loss of the Ohio frontend bucket. Failover is triggered only by errors fetching website files, so an Ohio API outage with a healthy bucket would not switch regions. A full Ohio outage has not been tested.
 
### Problems we hit
 
| Problem | Cause | Fix |
|---|---|---|
| `AccessDenied` during failover | Oregon bucket policy did not allow the Ohio distribution | Added both distribution ARNs (10.3) |
| `Failed to fetch` when creating a ticket | Oregon settings did not allow the Ohio address | Updated CORS, Cognito URLs and `REDIRECT_URI` (10.2, 10.4) |
 
---
 
## 4. Testing
 
| # | Request | Token | Expected |
|---|---|---|---|
| 1 | `POST /tickets` with `{"title":"VPN down","description":"Cannot connect"}` | none | `201` with ticket ID and tracking code |
| 2 | `POST /tickets/lookup` with that ID and code | none | `200` |
| 3 | `POST /tickets/lookup` with a wrong code | none | `404` |
| 4 | `GET /tickets` | none | `401` |
| 5 | `GET /tickets` | non-admin user | `403` |
| 6 | `GET /tickets` | admin | `200` |
| 7 | `PATCH /tickets/<ticket_id>` with `{"status":"In Progress"}` | admin | `200` |
| 8 | `PATCH` with `{"status":"Invalid"}` | admin | `400` |
 
---
 
## 5. Troubleshooting
 
| Symptom | Likely cause |
|---|---|
| `401` with a token | Wrong Issuer URL or Audience, expired token (1 hour), or access token used instead of ID token |
| `403 Forbidden` from API Gateway | Route missing or mismatched |
| `403 Admin access required` for an admin | Token issued before the user was added to the group. Sign in again |
| `500 Database operation failed` | Missing `dynamodb:UpdateItem` / `PutItem` / `Scan` permission, or wrong table name |
| `400 Invalid status` | Status must be exactly `Open`, `In Progress` or `Resolved` |
| `redirect_mismatch` on login | Cognito callback URL differs from `REDIRECT_URI` |
| Browser CORS error | API allowed origin does not exactly match the CloudFront URL |
| CloudFront `AccessDenied` | Missing bucket policy or default root object not set to `index.html` |
| Old version of the site | Create a CloudFront invalidation for `/*` |
| Alarm stuck on *Insufficient data* | Alarm is using the wrong namespace, or the metric has no data yet |
 
---
 
## 6. Security notes
 
- The S3 bucket is private. Only the CloudFront distribution can read it (Origin Access Control).
- Administrator routes require a valid Cognito JWT and `Admin` group membership. Ticket creation and lookup are public.
- Tracking codes are stored only as SHA-256 hashes.
- Admin status is derived from the verified token claims, never from client input.
- The Lambda role is limited to the `Tickets` table and CloudWatch logs.
- Input is validated in Lambda (type, length, allowed status values).
- Do not commit real tokens, passwords, or account IDs.
 
### Possible improvements
 
- Add bot and abuse protection to the public routes.
- Replace `Scan` with a Global Secondary Index as the table grows.
- Add API throttling and access logging on the stage.
- End the Cognito session on logout (logout currently clears only the page's token).
- Define the infrastructure with AWS SAM or CloudFormation.
- Add a custom domain to CloudFront (and add it to the Cognito callback URLs and API CORS).
 
---
 
## 7. Cleanup
 
To avoid charges, delete resources in this order:
 
1. CloudFront distribution (disable first, then delete)
2. S3 bucket (empty it first)
3. API Gateway API
4. Lambda function
5. Cognito user pool
6. DynamoDB table
7. CloudWatch alarms, log group and SNS topic
8. IAM role `CloudHelpDeskLambdaRole`
 
---
 
## 8. Repository structure
 
```
.
├── README.md
├── REQUIREMENTS.md
├── CHANGELOG.md
├── VERSION
├── lambda/
│   └── lambda_function.py
├── frontend/
│   ├── index.html
│   ├── style.css
│   └── app.js        (config.js is created at deployment)
└── docs/
    └── architecture diagram and screenshots
```
 
