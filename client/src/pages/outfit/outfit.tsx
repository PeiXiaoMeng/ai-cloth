import { useEffect, useState } from 'react'
import { View, Text, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { searchItems, resolveImg } from '../../services/api'
import type { SearchItem } from '../../services/api'

import './outfit.scss'

const CATEGORIES = ['Tops', 'Bottoms', 'Hats', 'Shoes'] as const
type Category = (typeof CATEGORIES)[number]

/** Category-driven 2-piece pairing: main item + companion item */
const COMPANION: Record<Category, Category> = {
  Tops: 'Bottoms',
  Bottoms: 'Tops',
  Hats: 'Tops',
  Shoes: 'Bottoms',
}

const LABEL: Record<Category, string> = {
  Tops: 'TOP',
  Bottoms: 'BOTTOM',
  Hats: 'HAT',
  Shoes: 'SHOES',
}

const TAG: Record<Category, string> = {
  Tops: 'tag-top',
  Bottoms: 'tag-bottom',
  Hats: 'tag-hat',
  Shoes: 'tag-shoes',
}

interface Look {
  id: string
  main: SearchItem
  companion: SearchItem
}

const MAX_MAIN = 3
const MAX_COMPANION = 3
const MAX_LOOKS = 9
const DEFAULT_QUERY = 'blue t-shirt'

async function safeSearch(q: string, category?: string): Promise<SearchItem[]> {
  try {
    const res = await searchItems(q, category)
    return Array.isArray(res.items) ? res.items : []
  } catch {
    return []
  }
}

/** Detect the leading category from the keyword, e.g. "hat" -> Hats */
function detectCategory(q: string): Category | null {
  const s = q.toLowerCase()
  if (/(帽子|hat|cap|beanie)/.test(s)) return 'Hats'
  if (/(鞋|shoe|sneaker|boot)/.test(s)) return 'Shoes'
  if (/(裤|pants|jeans|shorts|trouser)/.test(s)) return 'Bottoms'
  if (/(上衣|t-shirt|tshirt|shirt|tee|jacket|hoodie|sweater|blouse|top|coat)/.test(s)) return 'Tops'
  return null
}

/** Rank items so titles matching the user's keyword come first */
function rankByKeyword(items: SearchItem[], q: string): SearchItem[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return items
  const score = (i: SearchItem) => {
    const t = i.title.toLowerCase()
    return words.reduce((n, w) => n + (t.indexOf(w) >= 0 ? 1 : 0), 0)
  }
  return items
    .map((item, idx) => ({ item, idx, s: score(item) }))
    .sort((a, b) => b.s - a.s || a.idx - b.idx)
    .map((x) => x.item)
}

export default function Outfit() {
  const [keyword, setKeyword] = useState('')
  const [pair, setPair] = useState<{ main: Category; companion: Category } | null>(null)
  const [looks, setLooks] = useState<Look[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const buildLooks = async (rawQ: string) => {
    const q = rawQ || DEFAULT_QUERY
    setLoading(true)
    setLooks([])
    setError('')
    setKeyword(q)

    try {
      // First see what category the keyword itself refers to.
      const qHits = await safeSearch(q)
      let mainCat = detectCategory(q)
      if (!mainCat) {
        const hit = qHits.find((i) => (CATEGORIES as readonly string[]).includes(i.category))
        mainCat = (hit?.category as Category) || 'Tops'
      }
      const companionCat = COMPANION[mainCat]
      setPair({ main: mainCat, companion: companionCat })

      // Main pool: when the keyword matched items in the detected category, use ONLY
      // those matches so unrelated items (e.g. a t-shirt for "jacket") never sneak in.
      // Fall back to the full category only when the keyword has no hits (e.g. "帽子").
      const [mainFull, companionFull] = await Promise.all([
        safeSearch('', mainCat),
        safeSearch('', companionCat),
      ])
      const mainMatched = rankByKeyword(qHits.filter((i) => i.category === mainCat), q)
      const mainPool = (mainMatched.length > 0 ? mainMatched : mainFull).slice(0, MAX_MAIN)
      const companionPool = rankByKeyword(companionFull, q).slice(0, MAX_COMPANION)

      const combos: Look[] = []
      for (const main of mainPool) {
        for (const companion of companionPool) {
          if (combos.length >= MAX_LOOKS) break
          combos.push({ id: `${main.id}-${companion.id}`, main, companion })
        }
      }

      setLooks(combos)
      if (combos.length === 0) {
        setError('No outfit available yet. Try adding items in the admin.')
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

  const renderPiece = (piece: SearchItem, category: Category) => (
    <View className='piece-card' onClick={() => goDetail(piece)}>
      <View className='piece-img-wrap'>
        <Image className='piece-img' src={resolveImg(piece.image)} mode='aspectFill' />
        <Text className={`piece-label ${TAG[category]}`}>{LABEL[category]}</Text>
      </View>
      <View className='piece-text'>
        <Text className='piece-title'>{piece.title}</Text>
      </View>
    </View>
  )

  return (
    <View className='page'>
      <View className='header'>
        <View className='header-top'>
          <Text className='title'>Outfit ideas</Text>
          {looks.length > 0 && <Text className='count-badge'>{looks.length} looks</Text>}
        </View>
        <Text className='subtitle'>
          {loading ? 'Putting looks together...' : `Curated for "${keyword}"`}
        </Text>
        {pair && (
          <View className='legend'>
            <Text className={`legend-tag ${TAG[pair.main]}`}>{LABEL[pair.main]}</Text>
            <Text className='legend-plus'>+</Text>
            <Text className={`legend-tag ${TAG[pair.companion]}`}>{LABEL[pair.companion]}</Text>
          </View>
        )}
      </View>

      <View className='looks'>
        {loading && <Text className='empty'>Building outfit ideas...</Text>}
        {!loading && error && <Text className='empty error'>{error}</Text>}
        {!loading && !error && looks.length === 0 && (
          <Text className='empty'>Try another keyword, e.g. "blue t-shirt" or "denim jacket"</Text>
        )}

        {looks.map((look, idx) => (
          <View key={look.id} className='look-card'>
            <View className='look-head'>
              <Text className='look-index'>LOOK {String(idx + 1).padStart(2, '0')}</Text>
              <Text className='look-tip'>Tap a piece to view</Text>
            </View>
            <View className='pair'>
              <View className='pair-slot'>
                {renderPiece(look.main, pair?.main || 'Tops')}
              </View>
              <Text className='pair-plus'>+</Text>
              <View className='pair-slot'>
                {renderPiece(look.companion, pair?.companion || 'Bottoms')}
              </View>
            </View>
          </View>
        ))}

        <View className='bottom-pad' />
      </View>
    </View>
  )
}
