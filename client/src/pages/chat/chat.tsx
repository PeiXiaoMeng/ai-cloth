import { useState } from 'react'
import { View, Text, Input, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { chatWithAgent, ensureLogin } from '../../services/api'

import './chat.scss'

interface Msg {
  id: number
  role: 'user' | 'assistant'
  text: string
}

const GREETING =
  'Hi, I am your AI try-on assistant~ Ask me to find clothes (e.g. "any jeans?"), check your remaining try-on count, or answer questions about virtual try-on.'

let nextId = 1

export default function Chat() {
  const [messages, setMessages] = useState<Msg[]>([{ id: 0, role: 'assistant', text: GREETING }])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [scrollInto, setScrollInto] = useState('msg-0')

  const pushMessage = (role: Msg['role'], text: string) => {
    const msg: Msg = { id: nextId++, role, text }
    setMessages((m) => [...m, msg])
    setScrollInto(`msg-${msg.id}`)
  }

  const send = async () => {
    const text = input.trim()
    if (!text || sending) return
    setInput('')
    pushMessage('user', text)
    setSending(true)
    try {
      await ensureLogin()
      const { reply } = await chatWithAgent(text)
      pushMessage('assistant', reply)
    } catch (e) {
      pushMessage('assistant', (e as Error).message || 'Sending failed, please try again later')
      Taro.vibrateShort({ type: 'light' }).catch(() => undefined)
    } finally {
      setSending(false)
    }
  }

  return (
    <View className='page'>
      <View className='messages-wrap'>
        <ScrollView className='messages' scrollY scrollIntoView={scrollInto} scrollWithAnimation enhanced showScrollbar={false}>
          {messages.map((m) => (
            <View key={m.id} id={`msg-${m.id}`} className={`row ${m.role}`}>
              <Text className={`bubble ${m.role}`}>{m.text}</Text>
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
        <Text className={`send ${input.trim() && !sending ? 'active' : ''}`} onClick={send}>
          Send
        </Text>
      </View>
    </View>
  )
}
