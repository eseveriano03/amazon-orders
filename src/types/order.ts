export interface OrderItem{
    productId: string;
    quantity: number;
    price: number;
}

export interface Order {
    orderId: string;
    userId: string;
    items: OrderItem[];
    total: number;
    status: 'PENDING' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
    createdAt: string;
    updatedAt: string;
}