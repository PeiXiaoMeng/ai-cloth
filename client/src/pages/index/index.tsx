import { useEffect, useRef, useState } from 'react'
import { View, Image, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { fetchItems, resolveImg } from '../../services/api'
import type { ClothingItem } from '../../../types'

import './index.scss'

// Item with a known width/height ratio
type ItemWithRatio = ClothingItem & { ratio: number }

// Top tabs
const TABS = [
  { key: 'all', label: 'All' },
  { key: 'new', label: 'New' },
  { key: 'clothes', label: 'Tops' },
  { key: 'pants', label: 'Bottoms' },
  { key: 'hats', label: 'Hats' },
  { key: 'shoes', label: 'Shoes' },
] as const

type TabKey = (typeof TABS)[number]['key']

export default function Index() {
  const [items, setItems] = useState<ItemWithRatio[]>([])
  const [tab, setTab] = useState<TabKey>('all')
  // Horizontal scroll offset of the tab bar; kept centered on the active tab
  const [tabsScrollLeft, setTabsScrollLeft] = useState(0)
  // Independent two-column waterfall data per tab
  const [columnsByTab, setColumnsByTab] = useState<Record<TabKey, ItemWithRatio[][]>>({
    all: [[], []],
    new: [[], []],
    clothes: [[], []],
    pants: [[], []],
    hats: [[], []],
    shoes: [[], []],
  })
  const [loading, setLoading] = useState(true)

  // Cache each image's aspect ratio so switching tabs needs no re-fetch
  const ratioCache = useRef<Map<number, number>>(new Map())

  // Custom navigation: offset content below the status bar and align with the WeChat capsule
  const sysInfo = Taro.getSystemInfoSync()
  const statusBarHeight = sysInfo.statusBarHeight || 0
  // Fallbacks match the SCSS defaults (72rpx height = 36 logical px)
  let capsuleSafeRight = 0 // logical px reserved on the right edge for the capsule
  let capsuleTop = 10 // gap between the status bar and the search bar
  let capsuleHeight = 36
  try {
    const menu = Taro.getMenuButtonBoundingClientRect()
    if (menu && menu.left > 0) {
      capsuleSafeRight = sysInfo.windowWidth - menu.left + 8
      capsuleTop = Math.max(menu.top - statusBarHeight, 0)
      capsuleHeight = menu.height
    }
  } catch {
    // Non-WeChat platforms have no capsule, keep the defaults
  }

  // Load only on first mount; returning to the home page does not re-fetch, avoiding flicker entirely
  useEffect(() => {
    loadItems()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const loadItems = async () => {
    try {
      // Silent refresh when data already exists, to avoid list flicker when returning home
      if (items.length === 0) {
        setLoading(true)
      }
      const list = (await fetchItems()) || []

      // Read each image's aspect ratio (with caching)
      const withRatio: ItemWithRatio[] = []
      for (const item of list) {
        let ratio = ratioCache.current.get(item.id) ?? 1
        if (!ratioCache.current.has(item.id)) {
          try {
            const info = await Taro.getImageInfo({ src: resolveImg(item.image) })
            ratio = info.height / info.width
          } catch {
            // Fall back to 1:1 when the size is unavailable
          }
          ratioCache.current.set(item.id, ratio)
        }
        withRatio.push({ ...item, ratio })
      }
      setItems(withRatio)
    } catch (e) {
      Taro.showToast({ title: (e as Error).message || 'Failed to load', icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  // When the data changes, filter and distribute items into two waterfall columns per tab
  useEffect(() => {
    const build = (key: TabKey): ItemWithRatio[][] => {
      const filtered = items.filter((item) => {
        if (key === 'new') return item.isNew
        if (key === 'clothes') return item.category === '上衣'
        if (key === 'pants') return item.category === '裤子'
        if (key === 'hats') return item.category === '帽子'
        if (key === 'shoes') return item.category === '鞋子'
        return true
      })
      // Assign to the shorter column first to build the waterfall layout
      const cols: ItemWithRatio[][] = [[], []]
      const colHeights = [0, 0]
      for (const item of filtered) {
        const idx = colHeights[0] <= colHeights[1] ? 0 : 1
        cols[idx].push(item)
        colHeights[idx] += item.ratio
      }
      return cols
    }
    setColumnsByTab({
      all: build('all'),
      new: build('new'),
      clothes: build('clothes'),
      pants: build('pants'),
      hats: build('hats'),
      shoes: build('shoes'),
    })
  }, [items])

  const goDetail = (item: ItemWithRatio) => {
    Taro.navigateTo({ url: `/pages/detail/detail?id=${item.id}` })
  }

  const centerTab = (key: TabKey) => {
    const query = Taro.createSelectorQuery()
    query.select('#tabs-scroll').boundingClientRect()
    query.select(`#tab-${key}`).boundingClientRect()
    query.select('#tabs-scroll').scrollOffset()
    query.exec((res) => {
      const container = res[0] as { left: number; width: number } | null
      const target = res[1] as { left: number; width: number } | null
      const offset = res[2] as { scrollLeft: number } | null
      if (!container || !target) return

      // Position of the tab relative to the scroll content (viewport-relative rect + current scroll)
      const tabContentLeft = target.left - container.left + (offset?.scrollLeft ?? 0)
      // Offset that puts the tab's center at the center of the visible tab bar
      const next = Math.max(0, tabContentLeft + target.width / 2 - container.width / 2)

      const current = offset?.scrollLeft ?? 0
      if (Math.abs(next - current) < 1) return // already centered
      // Re-tapping the active tab after a manual swipe: state already holds `next`,
      // so nudge by 1px to force the native scroll-view to receive a changed value.
      if (Math.abs(next - tabsScrollLeft) < 0.5) {
        setTabsScrollLeft(next + 1)
        Taro.nextTick(() => setTabsScrollLeft(next))
      } else {
        setTabsScrollLeft(next)
      }
    })
  }

  const selectTab = (key: TabKey) => {
    setTab(key)
    centerTab(key)
  }

  const columns = columnsByTab[tab]
  const visibleCount = columns[0].length + columns[1].length

  return (
    <View className='page'>
      {/* Custom header: fake search bar (tap to enter search page) + tabs */}
      <View className='header' style={{ paddingTop: `${statusBarHeight}px` }}>
        <View
          className='search-bar'
          style={{
            marginRight: `${capsuleSafeRight}px`,
            marginTop: `${capsuleTop}px`,
            height: `${capsuleHeight}px`,
          }}
          onClick={() => Taro.navigateTo({ url: '/pages/search/search' })}
        >
          <Text className='search-placeholder'>Search items</Text>
        </View>
        <ScrollView
          id='tabs-scroll'
          className='tabs'
          scrollX
          enhanced
          showScrollbar={false}
          scrollLeft={tabsScrollLeft}
          scrollWithAnimation
        >
          {TABS.map((t) => (
            <View
              key={t.key}
              id={`tab-${t.key}`}
              className={`tab ${tab === t.key ? 'tab-active' : ''}`}
              onClick={() => selectTab(t.key)}
            >
              {t.label}
            </View>
          ))}
        </ScrollView>
      </View>

      {/* Item area: one stacked ScrollView per tab, toggled via visibility to keep each scroll position */}
      <View className='content-wrap'>
        {TABS.map((t) => {
          const cols = columnsByTab[t.key]
          const count = cols[0].length + cols[1].length
          return (
          <ScrollView
            key={t.key}
            className='content'
            style={{ visibility: tab === t.key ? 'visible' : 'hidden' }}
            scrollY
            enhanced
            showScrollbar={false}
          >
            <View className='grid'>
              {cols.map((col, colIdx) => (
                <View className='column' key={colIdx}>
                  {col.map((item) => (
                    <View key={item.id} className='card' onClick={() => goDetail(item)}>
                      <View className='img-wrap'>
                        <Image className='img' src={resolveImg(item.image)} mode='widthFix' />
                        {item.badge && <Text className='badge'>{item.badge}</Text>}
                      </View>
                      <View className='title'>{item.title}</View>
                    </View>
                  ))}
                </View>
              ))}
            </View>
            {!loading && count === 0 && <View className='empty'>No items in this category</View>}
          </ScrollView>
          )
        })}
      </View>
    </View>
  )
}
