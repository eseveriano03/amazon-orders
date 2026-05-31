import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda"
import { badRequest, forbidden, internalError, notFound, ok } from '../lib/response';
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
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

        // Validar que solo se puedan confirmar ordenes en estado PENDING
        if (order.status !== "PENDING") {
            return badRequest(`Solo se puede confirmar una orden con el estatus PENDING (actual: ${order.status})`);
        }

        // --- LLAMADA AL MICROSERVICIO ---
        const res = await invokeLambda<any>(
            productFn("ListProductsBySeller"),
            { pathParameters: { sellerId: callerId } }
        );

        // --- INICIO DE LOGS DE DIAGNÓSTICO (Nuestras cámaras de seguridad) ---
        console.log("=== DIAGNÓSTICO DE CONFIRMACIÓN ===");
        console.log("1. ID del usuario (Token):", callerId);
        console.log("2. Status de la función ListProducts:", res.statusCode);
        console.log("3. Respuesta cruda de productos:", JSON.stringify(res.body));
        console.log("4. Items guardados en la orden:", JSON.stringify(order.items));
        // --- FIN DE LOGS DE DIAGNÓSTICO ---

        // Validamos si la respuesta trae 'productId' o solo 'id'
        const sellerProductIds = new Set(
            res.statusCode === 200 && res.body.products 
                ? res.body.products.map((p: any) => p.productId || p.id) // Cubrimos ambas posibilidades
                : []
        )

        const isSeller = order.items.some((i) => sellerProductIds.has(i.productId));

        if(!isSeller){
            return forbidden("Solo un vendedor con productos en esta orden puede confirmarla");
        }

        await dynamo.send(
            new UpdateCommand({
                TableName: ORDERS_TABLE,
                Key: { orderId },
                UpdateExpression: "SET #status = :status, updatedAt = :updatedAt",
                ExpressionAttributeNames: { "#status": "status" },
                ExpressionAttributeValues: {
                    ":status": "CONFIRMED",
                    ":updatedAt": new Date().toISOString(),
                }
            })
        )

        return ok({message: "Orden Confirmada exitosamente"})

    } catch (error) {
        console.error("Error en confirmOrder:", error);
        return internalError()
    }
}

export const confirmOrder = withCors(handler);