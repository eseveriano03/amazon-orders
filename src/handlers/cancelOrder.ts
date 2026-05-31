import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda"
import { badRequest, forbidden, internalError, notFound, ok } from '../lib/response';
import { GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { dynamo } from "../lib/dynamodb";
import { Order } from "../types/order";
import { invokeLambda, productFn } from "../lib/lambdaInvoke";
import{withCors } from  "../common/cors";



const ORDERS_TABLE = process.env.ORDERS_TABLE!;

async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
    try {

        const orderId = event.pathParameters?.id;

        if (!orderId) {
            return notFound("La orden no se pudo completar.")
        }

        const callerId = event.requestContext.authorizer?.userId as string;

        const existing = await dynamo.send(
            new GetCommand({ TableName: ORDERS_TABLE, Key: { orderId } })
        )

        if (!existing.Item) {
            return notFound("La orden no se pudo encontrar.")
        }

        const order = existing.Item as Order;

        //Validar que solo se puedan confirmar ordenes en estado PENDING

        if (order.status !== "PENDING") {
            return badRequest(`No se puede cancelar una orden con el estatus ${order.status}`);
        }

        const isBuyer = order.userId === callerId;

        if (!isBuyer) {

            //Solo un vendedor con productos en la orden puede cancelarla
            const res = await invokeLambda<{ products: Array<{ productId: string }> }>(
                productFn("ListProductsBySeller"),
                { pathParameters: { sellerId: callerId } }
            );

            const sellerProductIds = new Set(
                res.statusCode === 200 ? res.body.products.map((p) => p.productId) : []
            )

            const isSeller = order.items.some((i) => sellerProductIds.has(i.productId));

            if (!isSeller) {
                return forbidden("Solo puedes cancelar ordenes que tú hiciste u ordenes que contengan productos que tú vendes");
            }

        }

        await dynamo.send(
            new UpdateCommand({
                TableName: ORDERS_TABLE,
                Key: { orderId },
                UpdateExpression: "SET #status = :status, updatedAt = :updatedAt",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                    ":status": "CANCELLED",
                    ":updatedAt": new Date().toISOString(),
                }
            })
        )




        return ok({ message: "Orden cancelada" })

    } catch (error) {
        console.error("Error en cancelOrder:", error);
        return internalError()
    }

}

export const cancelOrder = withCors(handler);