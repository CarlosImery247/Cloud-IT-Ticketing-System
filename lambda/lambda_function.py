
import json
import os
import uuid
import secrets
import hashlib
import logging

from datetime import datetime, timezone

import boto3
from botocore.exceptions import ClientError

logger = logging.getLogger()
logger.setLevel(logging.INFO)

TABLE_NAME = os.environ.get("TABLE_NAME", "Tickets")

dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(TABLE_NAME)

VALID_STATUSES = {"Open", "In Progress", "Resolved"}


def response(status_code, data):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json"
        },
        "body": json.dumps(data)
    }


def hash_tracking_code(code):
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def public_ticket(ticket):
    return {
        "ticket_id": ticket["ticket_id"],
        "title": ticket["title"],
        "status": ticket["status"],
        "created_at": ticket.get("created_at")
    }


# Create a ticket without registration
def create_ticket(body):
    title = body.get("title")
    description = body.get("description")

    if not isinstance(title, str) or not title.strip():
        return response(400, {"error": "Invalid title"})

    if not isinstance(description, str) or not description.strip():
        return response(400, {"error": "Invalid description"})

    title = title.strip()
    description = description.strip()

    if len(title) > 150 or len(description) > 2000:
        return response(400, {"error": "Input too long"})

    tracking_code = secrets.token_urlsafe(32)

    ticket = {
        "ticket_id": str(uuid.uuid4()),
        "title": title,
        "description": description,
        "status": "Open",
        "tracking_hash": hash_tracking_code(tracking_code),
        "created_at": datetime.now(timezone.utc).isoformat()
    }

    table.put_item(
        Item=ticket,
        ConditionExpression="attribute_not_exists(ticket_id)"
    )

    return response(201, {
        "message": "Ticket created successfully",
        "ticket_id": ticket["ticket_id"],
        "tracking_code": tracking_code,
        "status": "Open"
    })


# Look up a ticket using its private tracking code
def lookup_ticket(body):
    ticket_id = body.get("ticket_id")
    tracking_code = body.get("tracking_code")

    if not isinstance(ticket_id, str):
        return response(400, {"error": "Invalid ticket ID"})

    if not isinstance(tracking_code, str):
        return response(400, {"error": "Invalid tracking code"})

    if len(tracking_code) > 256:
        return response(400, {"error": "Invalid tracking code"})

    result = table.get_item(
        Key={"ticket_id": ticket_id}
    )

    ticket = result.get("Item")

    if not ticket:
        return response(404, {"error": "Ticket not found"})

    expected = ticket.get("tracking_hash", "")
    provided = hash_tracking_code(tracking_code)

    if not secrets.compare_digest(expected, provided):
        return response(404, {"error": "Ticket not found"})

    return response(200, public_ticket(ticket))


# Administrators can view all tickets
def get_tickets():
    tickets = []
    result = table.scan()

    tickets.extend(result.get("Items", []))

    while "LastEvaluatedKey" in result:
        result = table.scan(
            ExclusiveStartKey=result["LastEvaluatedKey"]
        )
        tickets.extend(result.get("Items", []))

    # Never expose tracking hashes
    for ticket in tickets:
        ticket.pop("tracking_hash", None)

    return response(200, tickets)


# Administrators can update ticket status
def update_ticket(ticket_id, body):
    new_status = body.get("status")

    if new_status not in VALID_STATUSES:
        return response(400, {"error": "Invalid status"})

    try:
        result = table.update_item(
            Key={"ticket_id": ticket_id},
            UpdateExpression="SET #s = :status",
            ConditionExpression="attribute_exists(ticket_id)",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":status": new_status},
            ReturnValues="ALL_NEW"
        )

        ticket = result["Attributes"]
        ticket.pop("tracking_hash", None)

        return response(200, ticket)

    except ClientError as error:
        if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return response(404, {"error": "Ticket not found"})
        raise


# Verify administrator permissions from Cognito JWT claims
def is_admin(event):
    claims = (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("jwt", {})
        .get("claims", {})
    )

    groups = claims.get("cognito:groups", [])

    if isinstance(groups, str):
        groups = groups.strip("[]").replace('"', "").replace("'", "")
        groups = [g.strip() for g in groups.split(",")]

    return isinstance(groups, list) and "Admin" in groups


# AWS Lambda entry point
def lambda_handler(event, context):
    http = event.get("requestContext", {}).get("http", {})

    method = http.get("method", "")
    path = event.get("rawPath", "")

    try:
        body = json.loads(event.get("body") or "{}")

        if not isinstance(body, dict):
            return response(400, {"error": "Invalid JSON body"})

        if method == "POST" and path == "/tickets":
            return create_ticket(body)

        if method == "POST" and path == "/tickets/lookup":
            return lookup_ticket(body)

        if method == "GET" and path == "/tickets":
            if not is_admin(event):
                return response(403, {"error": "Admin required"})

            return get_tickets()

        if method == "PATCH" and path.startswith("/tickets/"):
            if not is_admin(event):
                return response(403, {"error": "Admin required"})

            ticket_id = path.removeprefix("/tickets/")
            return update_ticket(ticket_id, body)

        return response(404, {"error": "Route not found"})

    except (ValueError, TypeError):
        return response(400, {"error": "Invalid request"})

    except ClientError:
        logger.exception("Database operation failed")
        return response(500, {"error": "Database error"})

    except Exception:
        logger.exception("Unhandled error")
        return response(500, {"error": "Internal error"})
