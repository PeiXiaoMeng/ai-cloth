import { useEffect, useState } from 'react'
import { View, Text, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { searchItems, resolveImg } from '../../services/api'
import type { SearchItem } from '../../services/api'

import './outfit.scss'

interface Look {
  id: string
  top: SearchItem
  bottom: SearchItem
}

const MAX_TOPS = 3
const MAX_BOTTOMS = 3
const DEFAULT_QUERY = 'blue t-shirt'

const BOTTOM_HINTS = [
  'jeans',
  'chinos',
  'pants',
  'shorts',
  'trousers',
  'skirt',
  'leggings',
  'legging',
  'tights',
  'joggers',
]
const DEFAULT_BOTTOMS = ['jeans', 'shorts']

function splitQuery(q: string): string[] {
  const lower = q.toLowerCase()
  const matched = BOTTOM_HINTS.filter((b) => lower.indexOf(b) >= 0)
  return matched.length > 0 ? matched : DEFAULT_BOTTOMS
}

async function safeSearch(q: string): Promise<SearchItem[]> {
  try {
    const res = await searchItems(q)
    return Array.isArray(res.items) ? res.items : []
  } catch {
    return []
  }
}

export default function Outfit() {
  const [keyword, setKeyword] = useState('')
  const [looks, setLooks] = useState<Look[]>([])
  const [loading, setLoading] = useState(true)
  const [usingFallback, setUsingFallback] = useState(false)
  const [error, setError] = useState('')

  const buildLooks = async (rawQ: string) => {
    const q = rawQ || DEFAULT_QUERY
    setLoading(true)
    setLooks([])
    setError('')
    setKeyword(q)
    setUsingFallback(false)

    try {
      const bottomQueries = splitQuery(q)
      const groups = await Promise.all([
        safeSearch(q),
        ...bottomQueries.map((b) => safeSearch(b)),
      ])

      const topItems = groups[0]
      const bottomGroups = groups.slice(1)

      // Hats and shoes are neither tops nor bottoms — keep them out of the pairing list.
      const isAccessory = (i: SearchItem) => i.category === 'Hats' || i.category === 'Shoes'
      const isBottom = (i: SearchItem) =>
        !isAccessory(i) &&
        (i.category === 'Bottoms' ||
          /jeans|pants|shorts|trouser|skirt|leggings|legging|tights|joggers/i.test(i.title))
      const isTop = (i: SearchItem) =>
        !isAccessory(i) && (i.category === 'Tops' || !isBottom(i))

      let tops = topItems.filter(isTop).slice(0, MAX_TOPS)
      if (tops.length === 0) {
        tops = (await safeSearch('shirt')).filter(isTop).slice(0, MAX_TOPS)
        setUsingFallback(true)
      }

      const seenIds: number[] = []
      const bottoms: SearchItem[] = []

      // The original query itself may describe a bottom, e.g. "gray high waist leggings".
      // Collect those matches too instead of discarding them as non-tops.
      for (const item of topItems) {
        if (isBottom(item) && seenIds.indexOf(item.id) < 0) {
          seenIds.push(item.id)
          bottoms.push(item)
        }
      }

      for (const group of bottomGroups) {
        for (const item of group) {
          if (isBottom(item) && seenIds.indexOf(item.id) < 0) {
            seenIds.push(item.id)
            bottoms.push(item)
          }
        }
      }

      let finalBottoms = bottoms.slice(0, MAX_BOTTOMS)
      if (finalBottoms.length === 0) {
        finalBottoms = (await safeSearch('jeans')).filter(isBottom).slice(0, MAX_BOTTOMS)
        setUsingFallback(true)
      }

      const combos: Look[] = []
      for (const top of tops) {
        for (const bottom of finalBottoms) {
          combos.push({ id: `${top.id}-${bottom.id}`, top, bottom })
        }
      }

      setLooks(combos)
      if (combos.length === 0) {
        setError('No matching clothes found. Try "blue t-shirt" or "jeans".')
      }
    } catch (e) {
      const msg = (e as Error).message || 'Failed to build outfits'
      setError(msg)
      Taro.showToast({ title: msg, icon: 'none' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let q = Taro.getCurrentInstance().router?.params?.q || DEFAULT_QUERY
    try {
      q = decodeURIComponent(q)
    } catch {
      // keep raw query
    }
    buildLooks(q)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const goDetail = (item: SearchItem) => {
    Taro.navigateTo({ url: `/pages/detail/detail?id=${item.id}` })
  }

  return (
    <View className='page'>
      <View className='header'>
        <Text className='title'>Outfit ideas</Text>
        <Text className='subtitle'>
          {looks.length > 0
            ? `${looks.length} looks for "${keyword}"`
            : loading ? 'Putting looks together...' : `No looks for "${keyword}"`}
        </Text>
        {usingFallback && (
          <Text className='hint'>Showing closest matches from the catalogue</Text>
        )}
      </View>

      <View className='looks'>
        {loading && <Text className='empty'>Building outfit ideas...</Text>}
        {!loading && error && <Text className='empty error'>{error}</Text>}
        {!loading && !error && looks.length === 0 && (
          <Text className='empty'>Try another keyword, e.g. "blue t-shirt" or "denim jacket"</Text>
        )}

        {looks.map((look) => (
          <View key={look.id} className='look-card'>
            <View className='outfit-row'>
              <View className='piece-card' onClick={() => goDetail(look.top)}>
                <Image className='piece-img' src={resolveImg(look.top.image)} mode='aspectFit' />
                <View className='piece-text'>
                  <Text className='piece-label'>TOP</Text>
                  <Text className='piece-title'>{look.top.title}</Text>
                </View>
              </View>

              <Text className='plus'>+</Text>

              <View className='piece-card' onClick={() => goDetail(look.bottom)}>
                <Image className='piece-img' src={resolveImg(look.bottom.image)} mode='aspectFit' />
                <View className='piece-text'>
                  <Text className='piece-label'>BOTTOM</Text>
                  <Text className='piece-title'>{look.bottom.title}</Text>
                </View>
              </View>
            </View>
          </View>
        ))}

        <View className='bottom-pad' />
      </View>
    </View>
  )
}
