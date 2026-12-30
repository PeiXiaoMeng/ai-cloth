import { useState } from 'react'
import { View, Text, Image, ScrollView } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { resolveImg } from '../../services/api'
import {
  createOrder,
  getCart,
  getPaymentConfig,
  removeFromCart,
  updateCartQuantity,
} from '../../services/store'
import type { CartLine, PaymentConfig } from '../../services/store'

import './cart.scss'

const STATUS_LABEL: Record<string, string> = {
  Created: 'Pending payment',
  Paid: 'Paid',
  Cancelled: 'Cancelled',
}

export default function Cart() {
  const [lines, setLines] = useState<CartLine[]>([])
  const [payment, setPayment] = useState<PaymentConfig>({ realEnabled: false, mode: 'mock' })
  const [submitting, setSubmitting] = useState(false)

  const loadCart = async () => {
    try {
      const [cartLines, config] = await Promise.all([getCart(), getPaymentConfig()])
      setLines(cartLines)
      setPayment(config)
    } catch (e) {
      Taro.showToast({ title: (e as Error).message || 'Failed to load cart', icon: 'none' })
    }
  }

  useDidShow(() => {
    loadCart()
  })

  const totalCount = lines.reduce((sum, l) => sum + l.quantity, 0)
  const totalAmount = lines.reduce((sum, l) => sum + l.price * l.quantity, 0)

  const changeQty = async (line: CartLine, delta: number) => {
    try {
      setLines(await updateCartQuantity(line.itemId, line.quantity + delta))
    } catch (e) {
      Taro.showToast({ title: (e as Error).message || 'Update failed', icon: 'none' })
    }
  }

  const remove = (line: CartLine) => {
    Taro.showModal({
      title: 'Remove item',
      content: `Remove "${line.title}" from cart?`,
      success: async (res) => {
        if (res.confirm) {
          try {
            setLines(await removeFromCart(line.itemId))
          } catch (e) {
            Taro.showToast({ title: (e as Error).message || 'Remove failed', icon: 'none' })
          }
        }
      },
    })
  }

  const goDetail = (itemId: number) => {
    Taro.navigateTo({ url: `/pages/detail/detail?id=${itemId}` })
  }

  const goOrders = () => {
    Taro.navigateTo({ url: '/pages/orders/orders' })
  }

  const checkout = async () => {
    if (submitting || lines.length === 0) return
    setSubmitting(true)
    try {
      const order = await createOrder()
      setLines([])
      Taro.showModal({
        title: 'Order placed',
        content: `Order ${order.orderNo}\nTotal: ¥${order.totalAmount}\nStatus: ${STATUS_LABEL[order.status]}`,
        showCancel: false,
        confirmText: 'View orders',
        success: () => goOrders(),
      })
    } catch (e) {
      Taro.showToast({ title: (e as Error).message || 'Checkout failed', icon: 'none' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <View className='page'>
      <View className='header'>
        <Text className='title'>Shopping Cart</Text>
        <Text className='count'>{totalCount} items</Text>
      </View>

      {lines.length === 0 ? (
        <View className='empty'>
          <Text className='empty-icon'>🛍️</Text>
          <Text className='empty-text'>Your cart is empty</Text>
          <Text className='empty-sub'>Browse items and tap "Add to Cart"</Text>
          <View className='go-home' onClick={() => Taro.switchTab({ url: '/pages/index/index' })}>
            <Text>Go shopping</Text>
          </View>
        </View>
      ) : (
        <>
          <ScrollView className='list' scrollY showScrollbar={false}>
            {lines.map((line) => (
              <View className='line' key={line.itemId}>
                <View className='line-main' onClick={() => goDetail(line.itemId)}>
                  <Image className='line-img' src={resolveImg(line.image)} mode='aspectFill' />
                  <View className='line-info'>
                    <Text className='line-title'>{line.title}</Text>
                    <Text className='line-cat'>{line.category}</Text>
                    <Text className='line-price'>¥{line.price}</Text>
                  </View>
                </View>
                <View className='line-actions'>
                  <View className='stepper'>
                    <Text className='step' onClick={() => changeQty(line, -1)}>−</Text>
                    <Text className='qty'>{line.quantity}</Text>
                    <Text className='step' onClick={() => changeQty(line, 1)}>+</Text>
                  </View>
                  <Text className='remove' onClick={() => remove(line)}>Remove</Text>
                </View>
              </View>
            ))}
            <View className='list-pad' />
          </ScrollView>

          <View className='checkout-bar'>
            <View className='total'>
              <Text className='total-label'>Total</Text>
              <Text className='total-num'>¥{totalAmount}</Text>
            </View>
            <View className={`checkout-btn ${submitting ? 'disabled' : ''}`} onClick={checkout}>
              <Text>{payment.realEnabled ? 'Checkout' : 'Checkout (Mock)'}</Text>
            </View>
          </View>

          <View className='orders-link' onClick={goOrders}>
            <Text>View my orders ›</Text>
          </View>
        </>
      )}
    </View>
  )
}
