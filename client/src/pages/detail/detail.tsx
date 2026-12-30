import { useRef, useState } from 'react'
import { View, Image, Text, Button, ScrollView } from '@tarojs/components'
import Taro, { useRouter, useDidShow } from '@tarojs/taro'
import {
  clearToken,
  ensureLogin,
  fetchItemDetail,
  fetchQuota,
  fetchTask,
  resolveImg,
  submitTryOn,
} from '../../services/api'
import type { TryonTask } from '../../services/api'
import QuotaPoster from '../../components/QuotaPoster'
import { addToCart } from '../../services/store'
import type { ClothingItem, TryOnQuota } from '../../../types'

import './detail.scss'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export default function Detail() {
  const router = useRouter()
  const itemId = router.params.id

  const [item, setItem] = useState<ClothingItem | null>(null)
  const [quota, setQuota] = useState<TryOnQuota | null>(null)
  const [photo, setPhoto] = useState<string>('')
  const [resultImg, setResultImg] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)
  // Fullscreen preview of the result image
  const [previewVisible, setPreviewVisible] = useState(false)
  // Poster shown when the try-on quota is exhausted
  const [showQuotaPoster, setShowQuotaPoster] = useState(false)

  // The page itself does not scroll; content scrolls inside a ScrollView.
  // After a successful try-on, scroll the content to the bottom via scrollTop
  const [svScrollTop, setSvScrollTop] = useState(0)
  const svCounter = useRef(0)

  // Track the ScrollView's live scroll position and force-restore it after overlays close
  const svPosRef = useRef(0)
  const restoreSv = () => {
    const target = svPosRef.current
    const apply = () =>
      setSvScrollTop((prev) => (prev === target ? target + 0.01 : target))
    apply()
    setTimeout(apply, 150)
    setTimeout(apply, 400)
  }

  useDidShow(() => {
    console.log('======show')
    loadDetail()
    loadQuota()
  })

  const loadDetail = async () => {
    if (!itemId) return
    try {
      setItem(await fetchItemDetail(itemId))
    } catch (e) {
      Taro.showToast({ title: (e as Error).message || 'Failed to load', icon: 'none' })
    }
  }

  const loadQuota = async () => {
    try {
      setQuota(await fetchQuota())
    } catch {
      // Do not show quota when not logged in
      setQuota(null)
    }
  }

  // Pick a photo
  const choosePhoto = () => {
    Taro.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        setPhoto(res.tempFilePaths[0])
        setResultImg('')
      },
    })
  }

  // Try-on button: login first -> check quota -> check photo -> submit -> poll the task status
  const handleTryOn = async () => {
    if (submitting) return

    try {
      // 1. Login first: silent mini-program login when no token; re-login after clearing an expired token
      await Taro.showLoading({ title: 'Logging in...', mask: true })
      let q: TryOnQuota
      try {
        await ensureLogin()
        q = await fetchQuota()
      } catch {
        clearToken()
        await ensureLogin()
        q = await fetchQuota()
      }
      Taro.hideLoading()
      setQuota(q)

      // 2. Check remaining quota
      if (q.tryOnLeft <= 0) {
        Taro.hideLoading()
        setShowQuotaPoster(true)
        return
      }
    } catch (e) {
      Taro.hideLoading()
      Taro.showToast({ title: (e as Error).message || 'Login failed', icon: 'none' })
      return
    }

    // 3. Check the photo
    if (!photo) {
      Taro.showToast({ title: 'Please upload a photo of yourself first', icon: 'none' })
      return
    }

    // 4. Submit the photo; the server returns a taskId immediately (retry once after re-login if the session expired)
    setSubmitting(true)
    Taro.showLoading({ title: 'Uploading photo...', mask: true })
    let taskId: number
    try {
      let res
      try {
        res = await submitTryOn(itemId, photo)
      } catch (e) {
        const msg = ((e as Error).message || '').toLowerCase()
        if (msg.includes('log in')) {
          clearToken()
          await ensureLogin()
          res = await submitTryOn(itemId, photo)
        } else {
          throw e
        }
      }
      taskId = res.taskId
      setQuota({
        tryOnLimit: res.tryOnLimit,
        tryOnUsed: res.tryOnUsed,
        tryOnLeft: res.tryOnLeft,
      })
    } catch (e) {
      Taro.hideLoading()
      const msg = ((e as Error).message || '').toLowerCase()
      if (msg.includes('contact the administrator')) {
        setShowQuotaPoster(true)
      } else {
        Taro.showModal({ title: 'Try-on failed', content: (e as Error).message || 'Try-on failed', showCancel: false })
      }
      loadQuota()
      setSubmitting(false)
      return
    }

    // 5. Poll the task status until SUCCESS / FAILED (the server generates asynchronously in its task queue)
    const POLL_INTERVAL = 2500
    const MAX_WAIT_MS = 5 * 60 * 1000
    const startAt = Date.now()
    let consecutiveErrors = 0
    try {
      while (Date.now() - startAt < MAX_WAIT_MS) {
        await sleep(POLL_INTERVAL)
        let task: TryonTask
        try {
          task = await fetchTask(taskId)
          consecutiveErrors = 0
        } catch {
          // Tolerate transient network errors; abort only after several in a row
          consecutiveErrors += 1
          if (consecutiveErrors >= 5) {
            throw new Error('Network unstable, polling stopped. Check your history later')
          }
          continue
        }

        if (task.status === 'SUCCESS') {
          Taro.hideLoading()
          setResultImg(resolveImg(task.resultImg))
          Taro.showToast({ title: 'Try-on successful', icon: 'success' })
          // Auto-scroll to the bottom so the user sees the result immediately (incrementing value ensures the scroll triggers)
          svCounter.current += 1
          setSvScrollTop(1000000 + svCounter.current * 100)
          return
        }
        if (task.status === 'FAILED') {
          throw new Error(task.errorMsg || 'Try-on failed')
        }

        // Update the loading text by queue status: PENDING = waiting in queue, PROCESSING = generating
        Taro.showLoading({
          title: task.status === 'PENDING' ? 'Queued, please wait...' : 'Generating try-on, please wait...',
          mask: true,
        })
      }
      throw new Error('Try-on timed out, please check your history later')
    } catch (e) {
      Taro.hideLoading()
      Taro.showModal({ title: 'Try-on failed', content: (e as Error).message || 'Try-on failed', showCancel: false })
      loadQuota()
      return
    } finally {
      setSubmitting(false)
    }
  }

  const previewResult = () => {
    if (!resultImg) return
    // Taro.previewImage is restricted under a guest appid, so use an in-page fullscreen preview instead
    setPreviewVisible(true)
  }

  const handleAddToCart = async () => {
    if (!item) return
    try {
      await addToCart(item)
      Taro.showToast({ title: 'Added to cart', icon: 'success' })
    } catch (e) {
      Taro.showToast({ title: (e as Error).message || 'Failed to add to cart', icon: 'none' })
    }
  }

  // Navigate to try-on history: redirectTo replaces the current detail page, so "back" goes to the home page
  const goHistory = () => {
    Taro.redirectTo({ url: '/pages/history/history' })
  }

  return (
    <View className='page'>
      {/* Content area: independent scrolling; the page is fixed-height and does not scroll,
          so showing/hiding overlays never disturbs the scroll position */}
      <ScrollView
        className='page-scroll'
        scrollY
        enhanced
        showScrollbar={false}
        scrollTop={svScrollTop}
        scrollWithAnimation
        onScroll={(e) => {
          svPosRef.current = e.detail.scrollTop
        }}
      >
        {item && (
          <View className='header'>
            <Image className='item-img' src={resolveImg(item.image)} mode='widthFix' />
            <View className='item-title'>{item.title}</View>
            <View className='add-cart-btn' onClick={handleAddToCart}>
              <Text>Add to Cart</Text>
            </View>
          </View>
        )}

        <View className='section'>
          <View className='section-title'>1. Upload your photo</View>
          <View className='photo-area'>
            {photo ? (
              <Image className='photo' src={photo} mode='aspectFill' onClick={choosePhoto} />
            ) : (
              <View className='photo-placeholder' onClick={choosePhoto}>
                <Text className='plus'>+</Text>
                <Text className='tip'>Upload a photo of yourself</Text>
              </View>
            )}
          </View>
        </View>

        <View className='section'>
          <View className='section-title'>2. AI try-on</View>
          {quota && (
            <View className='quota'>
              Remaining try-on quota:&nbsp;
              <Text className='quota-num'>{quota.tryOnLeft}</Text>
              &nbsp;/ {quota.tryOnLimit}
            </View>
          )}
          <Button className='tryon-btn' disabled={submitting} onClick={handleTryOn}>
            Try On
          </Button>
        </View>

        {resultImg && (
          <View className='section'>
            <View className='result-header'>
              <View className='section-title'>Result</View>
              <View className='history-link' onClick={goHistory}>
                History ›
              </View>
            </View>
            <Image
              className='result'
              src={resultImg}
              mode='aspectFit'
              onClick={previewResult}
            />
            <View className='result-tip'>Tap the image to zoom in</View>
          </View>
        )}
      </ScrollView>

      {/* Fullscreen preview overlay for the result image: tap anywhere to close */}
      {previewVisible && (
        <View className='preview-mask' catchMove onClick={() => {
          setPreviewVisible(false)
          restoreSv()
        }}>
          <Image className='preview-img' src={resultImg} mode='aspectFit' />
          <View className='preview-tip'>Tap anywhere to close</View>
        </View>
      )}

      {/* Poster shown when the try-on quota is exhausted */}
      <QuotaPoster visible={showQuotaPoster} onClose={() => {
        setShowQuotaPoster(false)
        restoreSv()
      }} />
    </View>
  )
}
