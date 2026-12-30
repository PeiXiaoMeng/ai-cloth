import { ensureLogin, orderRequest } from './api'
import type { ClothingItem } from '../../types'

/** Cart & order store backed by the real .NET OrderService (port 5000). */

export interface CartLine {
  itemId: number
  title: string
  image: string
  category: string
  price: number
  quantity: number
}

export type MockOrderStatus = 'Created' | 'Paid' | 'Cancelled'

export interface MockOrder {
  id: number
  orderNo: string
  status: MockOrderStatus
  totalAmount: number
  createdAt: string
  paidAt: string | null
  items: CartLine[]
}

export interface PaymentConfig {
  realEnabled: boolean
  mode: 'mock' | 'real'
}

interface ServerCartDto {
  itemId: number
  title: string
  image: string
  unitPrice: number
  quantity: number
}
interface ServerCartView {
  userId: number
  items: ServerCartDto[]
  totalAmount: number
}
interface ServerOrderItemDto {
  itemId: number
  title: string
  image: string
  unitPrice: number
  quantity: number
}
interface ServerOrderDto {
  id: number
  orderNo: string
  userId: number
  status: MockOrderStatus
  totalAmount: number
  createdAt: string
  paidAt: string | null
  items: ServerOrderItemDto[]
}

function toCartLine(d: ServerCartDto): CartLine {
  return {
    itemId: d.itemId,
    title: d.title,
    image: d.image,
    category: '',
    price: d.unitPrice,
    quantity: d.quantity,
  }
}

function toOrder(d: ServerOrderDto): MockOrder {
  return {
    id: d.id,
    orderNo: d.orderNo,
    status: d.status,
    totalAmount: d.totalAmount,
    createdAt: d.createdAt,
    paidAt: d.paidAt,
    items: d.items.map((i) => ({
      itemId: i.itemId,
      title: i.title,
      image: i.image,
      category: '',
      price: i.unitPrice,
      quantity: i.quantity,
    })),
  }
}

/** Ensure a JWT is available before hitting the [Authorize] order endpoints. */
async function ready() {
  await ensureLogin()
}

export async function getPaymentConfig(): Promise<PaymentConfig> {
  return orderRequest<PaymentConfig>('/payments/config')
}

export async function getCart(): Promise<CartLine[]> {
  await ready()
  const res = await orderRequest<ServerCartView>('/cart')
  return (res.items || []).map(toCartLine)
}

export async function getCartCount(): Promise<number> {
  const lines = await getCart()
  return lines.reduce((sum, line) => sum + line.quantity, 0)
}

export async function addToCart(item: ClothingItem, quantity = 1): Promise<CartLine[]> {
  await ready()
  const res = await orderRequest<ServerCartView>('/cart/items', {
    method: 'POST',
    data: { itemId: item.id, quantity },
  })
  return (res.items || []).map(toCartLine)
}

export async function updateCartQuantity(itemId: number, quantity: number): Promise<CartLine[]> {
  await ready()
  const res = await orderRequest<ServerCartView>(`/cart/items/${itemId}`, {
    method: 'PATCH',
    data: { quantity },
  })
  return (res.items || []).map(toCartLine)
}

export async function removeFromCart(itemId: number): Promise<CartLine[]> {
  await ready()
  const res = await orderRequest<ServerCartView>(`/cart/items/${itemId}`, {
    method: 'DELETE',
  })
  return (res.items || []).map(toCartLine)
}

export async function getOrders(): Promise<MockOrder[]> {
  await ready()
  const res = await orderRequest<ServerOrderDto[]>('/orders')
  return (res || []).map(toOrder)
}

/** Checkout against the real order service; idempotency key prevents duplicate orders. */
export async function createOrder(): Promise<MockOrder> {
  await ready()
  const key = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const res = await orderRequest<ServerOrderDto>('/orders', {
    method: 'POST',
    header: { 'Idempotency-Key': key },
  })
  return toOrder(res)
}

export async function payOrder(id: number): Promise<MockOrder> {
  await ready()
  return toOrder(await orderRequest<ServerOrderDto>(`/orders/${id}/pay`, { method: 'POST' }))
}

export async function cancelOrder(id: number): Promise<MockOrder> {
  await ready()
  return toOrder(await orderRequest<ServerOrderDto>(`/orders/${id}/cancel`, { method: 'POST' }))
}
