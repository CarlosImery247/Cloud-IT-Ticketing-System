import boto3
import os

# DynamoDB table config
TABLE_NAME = os.environ.get("TABLE_NAME", "Tickets")

dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(TABLE_NAME)

def save_ticket(ticket):
    """Here we save a new ticket xdnt"""
    table.put_item(
        Item=ticket,
        ConditionExpression="attribute_not_exists(ticket_id)"
    )
    return ticket

def get_all_tickets():
    """Retrive the tickets from DynamoDB , pls dont destroy Carlosxd"""
    ticket = []
    response = []
    tickets.extend(response.get("Items",[]))

    while "LastEvaluatedKey" in response:
        response = table.scan(
            ExclusiveStartKey=response["LastEvaluatedKey"]
        )
        tickets.extend(response.get("Items", []))

    return tickets

def change_ticket_status(ticket_id, new_status):
    """Update teh status of a ticket"""
    valid_statuses = {"Open", "In Progress", "Resolved"}

    if new_status not in valid_statuses:
        raise ValueError("Invalid status")

    response = table.update_item(
        Key={"ticket_id": ticket_id},
        UpdateExpression="SET #status = :status",
        ConditionExpression="attribute_exist(ticket_id)",
        ExpressionAttributeNames={
            "#status": "status"
        },
        ExpressionAttributeValues={
            ":status": new_status
        },
        ReturnValues="ALL_NEW"
    )

    return response["Attributes"]

