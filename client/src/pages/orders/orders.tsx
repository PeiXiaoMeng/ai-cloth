import { useState } from 'react'
import { View, Text, Image, ScrollView } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { resolveImg } from '../../services/api'
import {
  cancelOrder,
  getOrders,
  getPaymentConfig,
  payOrder,
} from '../../services/store'
import type { MockOrder, MockOrderStatus, PaymentConfig } from '../../services/store'

import './orders.scss'

const STATUS_LABEL: Record<MockOrderStatus, string> = {
  Created: 'Pending payment',
  Paid: 'Paid',
  Cancelled: 'Cancelled',
}

export default function Orders() {
  const [orders, setOrders] = useState<MockOrder[]>([])
  const [payment, setPayment] = useState<PaymentConfig>({ realEnabled: false, mode: 'mock' })
  const [busy, setBusy] = useState(false)

  const loadOrders = async () => {
    try {
      const [list, config] = await Promise.all([getOrders(), getPaymentConfig()])
      setOrders(list)
      setPayment(config)
    } catch (e) {
      Taro.showToast({ title: (e as Error).message || 'Failed to load orders', icon: 'none' })
    }
  }

  useDidShow(() => {
    loadOrders()
  })

  const setStatus = (order: MockOrder, action: 'pay' | 'cancel', title: string) => {
    if (busy) return
    Taro.showModal({
      title,
      content: `Confirm ${title.toLowerCase()} for order ${order.orderNo}?${
        payment.mode === 'mock' ? ' (Mock payment, no real charge)' : ''
      }`,
      success: async (res) => {
        if (!res.confirm) return
        setBusy(true)
        try {
          const updated = action === 'pay' ? await payOrder(order.id) : await cancelOrder(order.id)
          setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))
          Taro.showToast({ title: 'Updated', icon: 'success' })
        } catch (e) {
          Taro.showModal({
            title: `${title} failed`,
            content: (e as Error).message || 'Request failed',
            showCancel: false,
          })
        } finally {
          setBusy(false)
        }
      },
    })
  }

  return (
    <View className='page'>
      <View className='header'>
        <Text className='title'>My Orders</Text>
        <Text className='count'>{orders.length} orders</Text>
      </View>

      {orders.length === 0 ? (
        <View className='empty'>
          <Text className='empty-icon'>📦</Text>
          <Text className='empty-text'>No orders yet</Text>
          <Text className='empty-sub'>Place an order from your cart to see it here</Text>
        </View>
      ) : (
        <ScrollView className='list' scrollY showScrollbar={false}>
          {orders.map((order) => (
            <View className='order-card' key={order.id}>
              <View className='order-head'>
                <Text className='order-no'>{order.orderNo}</Text>
                <Text className={`status status-${order.status.toLowerCase()}`}>
                  {STATUS_LABEL[order.status]}
                </Text>
              </View>

              <View className='order-items'>
                {order.items.map((line) => (
                  <View className='order-line' key={line.itemId}>
                    <Image className='order-img' src={resolveImg(line.image)} mode='aspectFill' />
                    <View className='order-info'>
                      <Text className='order-title'>{line.title}</Text>
                      <Text className='order-meta'>¥{line.price} × {line.quantity}</Text>
                    </View>
                  </View>
                ))}
              </View>

              <View className='order-foot'>
                <Text className='order-total'>Total: ¥{order.totalAmount}</Text>
                <View className='order-actions'>
                  {order.status === 'Created' && (
                    <>
                      <Text
                        className='action-btn'
                        onClick={() => setStatus(order, 'cancel', 'Cancel order')}
                      >
                        Cancel
                      </Text>
                      <Text
                        className='action-btn primary'
                        onClick={() => setStatus(order, 'pay', 'Mark as paid')}
                      >
                        {payment.realEnabled ? 'Pay' : 'Pay (Mock)'}
                      </Text>
                    </>
                  )}
                  {order.status === 'Paid' && (
                    <Text className='paid-tip'>
                      ✓ {payment.realEnabled ? 'Payment complete' : 'Mock payment complete'}
                    </Text>
                  )}
                </View>
              </View>
            </View>
          ))}
          <View className='list-pad' />
        </ScrollView>
      )}
    </View>
  )
}
