import { useEffect, useRef, useState } from 'react'
import { View, Text, Input, ScrollView } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { chatWithAgent, ensureLogin, transcribeVoice } from '../../services/api'
import type { SuggestedAction } from '../../services/api'

import './chat.scss'

interface Msg {
  id: number
  role: 'user' | 'assistant'
  text: string
  /** What the bot did this turn; renders a jump chip under the bubble */
  suggestedAction?: SuggestedAction | null
}

// history is a normal page (navigateTo); mine/home are tabBar pages (switchTab)
const NAVIGATE_PATHS: Record<string, string> = {
  history: '/pages/history/history',
  mine: '/pages/mine/mine',
  home: '/pages/index/index',
}
const NAVIGATE_LABELS: Record<string, string> = {
  history: 'Go to Try-on History →',
  mine: 'Go to My Profile →',
  home: 'Back to Home →',
}

const GREETING =
  'Hi, I am your AI try-on assistant~ Ask me to find clothes (e.g. "any jeans?"), check your remaining try-on count, or answer questions about virtual try-on.'

// The LLM sometimes answers a shopping request without calling searchItems,
// which leaves suggestedAction empty. Fall back to a local search action so the
// mall / outfit jump buttons are always available for product-like inputs.
const CLOTHING_HINTS = [
  'shirt', 't-shirt', 'tshirt', 'jeans', 'pants', 'trousers', 'leggings', 'legging',
  'shorts', 'skirt', 'dress', 'jacket', 'coat', 'blouse', 'sweater', 'hoodie',
  'top', 'bottom', 'outfit', 'clothes', 'clothing', 'wear', 'denim', 'leather',
  'hat', 'cap', 'beanie', 'shoe', 'sneaker', 'boot', 'sandal', 'loafer',
  '帽子', '鞋', '裤子', '上衣', '衣服',
  'gray', 'grey', 'blue', 'white', 'black', 'brown', 'red', 'green', 'pink',
]
const QUESTION_HINTS = ['quota', 'try-on count', 'history', 'profile', 'how', 'why', 'what is', 'explain']

function inferSuggestedAction(text: string): SuggestedAction | null {
  const lower = text.toLowerCase().trim()
  if (!lower) return null
  if (QUESTION_HINTS.some((h) => lower.indexOf(h) >= 0)) return null
  if (CLOTHING_HINTS.some((h) => lower.indexOf(h) >= 0)) {
    return { type: 'search', query: text.trim() }
  }
  return null
}

let nextId = 1

export default function Chat() {
  const [messages, setMessages] = useState<Msg[]>([{ id: 0, role: 'assistant', text: GREETING }])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [scrollInto, setScrollInto] = useState('msg-0')
  const [recording, setRecording] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const recorder = useRef<ReturnType<typeof Taro.getRecorderManager> | null>(null)
  const recordingRef = useRef(false) // mirrors `recording` for the unmount cleanup closure
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // A chat request can hang (network hiccup) and leave `sending` stuck true,
  // which greys out the Send button forever. Recover on every page show and
  // via a hard watchdog below.
  useDidShow(() => {
    setSending(false)
  })

  // Wire the recorder once: stop -> upload to the server -> fill the input box
  useEffect(() => {
    const manager = Taro.getRecorderManager()
    manager.onStop(async (res) => {
      setRecording(false)
      recordingRef.current = false
      if (!res.tempFilePath) return
      setTranscribing(true)
      try {
        await ensureLogin()
        const { text } = await transcribeVoice(res.tempFilePath)
        setInput(text)
      } catch (e) {
        Taro.showToast({ title: (e as Error).message || 'Recognition failed', icon: 'none' })
      } finally {
        setTranscribing(false)
      }
    })
    manager.onError((res) => {
      setRecording(false)
      recordingRef.current = false
      Taro.showToast({ title: res.errMsg || 'Recording failed', icon: 'none' })
    })
    recorder.current = manager
    return () => {
      if (sendTimerRef.current) clearTimeout(sendTimerRef.current)
      if (!recordingRef.current) return
      try {
        manager.stop()
      } catch {
        // already stopped
      }
    }
  }, [])

  const toggleRecord = async () => {
    if (transcribing) return
    if (recording) {
      recorder.current?.stop()
      return
    }
    try {
      const setting = await Taro.getSetting()
      if (!setting.authSetting['scope.record']) {
        await Taro.authorize({ scope: 'scope.record' })
      }
      recorder.current?.start({
        duration: 60000,
        format: 'mp3',
        sampleRate: 16000,
        numberOfChannels: 1,
        encodeBitRate: 48000,
      })
      recordingRef.current = true
      setRecording(true)
    } catch {
      Taro.showToast({ title: 'Microphone permission is required', icon: 'none' })
    }
  }

  const pushMessage = (role: Msg['role'], text: string, suggestedAction?: SuggestedAction | null) => {
    const msg: Msg = { id: nextId++, role, text, suggestedAction }
    setMessages((m) => [...m, msg])
    setScrollInto(`msg-${msg.id}`)
  }

  const openSuggestion = (a: SuggestedAction) => {
    if (a.type === 'search' && a.query) {
      Taro.navigateTo({ url: `/pages/search/search?q=${encodeURIComponent(a.query)}` })
    } else if (a.type === 'navigate' && a.page) {
      const url = NAVIGATE_PATHS[a.page]
      if (!url) return
      if (a.page === 'history') Taro.navigateTo({ url })
      else Taro.switchTab({ url })
    }
  }

  const openOutfit = (q: string) => {
    Taro.navigateTo({ url: `/pages/outfit/outfit?q=${encodeURIComponent(q)}` })
  }

  const chipLabel = (a: SuggestedAction) =>
    a.type === 'search' ? `View "${a.query}" in mall →` : NAVIGATE_LABELS[a.page ?? ''] ?? 'Open page →'

  const send = async () => {
    const text = input.trim()
    if (!text || sending) return
    setInput('')
    pushMessage('user', text)
    setSending(true)
    // Hard watchdog: never let a hung request keep the composer greyed out.
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current)
    sendTimerRef.current = setTimeout(() => setSending(false), 65000)
    try {
      await ensureLogin()
      const { reply, suggestedAction } = await chatWithAgent(text)
      pushMessage('assistant', reply, suggestedAction ?? inferSuggestedAction(text))
    } catch (e) {
      pushMessage('assistant', (e as Error).message || 'Sending failed, please try again later')
      Taro.vibrateShort({ type: 'light' }).catch(() => undefined)
    } finally {
      if (sendTimerRef.current) clearTimeout(sendTimerRef.current)
      sendTimerRef.current = null
      setSending(false)
    }
  }

  return (
    <View className='page'>
      <View className='messages-wrap'>
        <ScrollView className='messages' scrollY scrollIntoView={scrollInto} scrollWithAnimation enhanced showScrollbar={false}>
          {messages.map((m) => (
            <View key={m.id} id={`msg-${m.id}`} className={`row ${m.role}`}>
              <View className='col'>
                <Text className={`bubble ${m.role}`}>{m.text}</Text>
                {m.role === 'assistant' && m.suggestedAction && (
                  <View className='chips'>
                    <Text className='search-chip' onClick={() => openSuggestion(m.suggestedAction!)}>
                      {chipLabel(m.suggestedAction)}
                    </Text>
                    {m.suggestedAction.type === 'search' && m.suggestedAction.query && (
                      <Text className='search-chip alt' onClick={() => openOutfit(m.suggestedAction!.query!)}>
                        See outfit ideas →
                      </Text>
                    )}
                  </View>
                )}
              </View>
            </View>
          ))}
          {sending && (
            <View className='row assistant'>
              <Text className='bubble assistant typing'>Typing…</Text>
            </View>
          )}
          <View className='bottom-pad' />
        </ScrollView>
      </View>

      <View className='input-bar'>
        <Input
          className='input'
          value={input}
          placeholder='What would you like to try on? Ask me'
          confirmType='send'
          disabled={sending}
          onInput={(e) => setInput(e.detail.value)}
          onConfirm={send}
        />
        <Text
          className={`mic ${recording ? 'recording' : ''} ${transcribing ? 'busy' : ''}`}
          onClick={toggleRecord}
        >
          {recording ? 'Stop' : transcribing ? '...' : 'Mic'}
        </Text>
        <Text className={`send ${input.trim() && !sending ? 'active' : ''}`} onClick={send}>
          Send
        </Text>
      </View>
    </View>
  )
}
