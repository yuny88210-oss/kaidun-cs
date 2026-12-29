// Host half of the "Kaidun Customer Care" bundle.
// Provides:
//  - a local JSON store (conversations, orders, templates, knowledge, settings)
//  - HTTP JSON API for the Web panel (registered on the host webServer as /plugins/kaidun-cs)
//  - agent tools (kaidun_*) so the conversation can work with the same store
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createTeamBridge } from './team.js'

export const name = 'kaidun-cs'
export const inject = ['tools']

const API_PREFIX = '/plugins/kaidun-cs'
const STATE_VERSION = 1
const MAX_BODY = 24 * 1024 * 1024

const MAX_IMAGE_COUNT = 4
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const MAX_HISTORY_MESSAGES = 40
const MAX_IMAGE_HISTORY = 8
const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const OCR_SYSTEM_PROMPT = [
  'You transcribe buyer messages from Amazon US customer-service screenshots.',
  'Output only the message text in its original language.',
  'Preserve order IDs, tracking numbers, names, dates and amounts exactly.',
  'Omit surrounding store chrome, timestamps, buttons and navigation.',
  'If there are multiple separate messages, separate them with a blank line.',
  'Do not add commentary.',
].join(' ')
const OCR_USER_PROMPT = 'Transcribe the buyer message text in the attached screenshot(s).'

const CASE_STATUSES = ['open', 'pending', 'replied', 'closed']
const PRIORITIES = ['high', 'medium', 'low']
const CASE_TYPES = ['late_shipment', 'tracking', 'damaged', 'return', 'cancel', 'feedback', 'other']
const CHANNELS = ['email', 'amazon', 'phone']
const ORDER_STATUSES = ['pending', 'shipped', 'delivered', 'returned']

const TEMPLATE_BY_TYPE = {
  late_shipment: 'late-shipment-apology',
  tracking: 'tracking-update',
  damaged: 'damaged-replacement',
  return: 'return-instructions',
  cancel: 'cancel-request',
  feedback: 'negative-review-followup',
}

const TYPE_PATTERNS = [
  ['cancel', /cancel|取消|do not ship|don't ship|don’t ship|before it ships/i],
  ['damaged', /damag|broken|torn|defect|wrong item|missing part|破损|损坏|错发|漏发|缺件|补发/i],
  ['return', /return|send it back|退货|退回/i],
  ['tracking', /tracking|track no|label created|carrier|物流单号|跟踪|查件/i],
  ['late_shipment', /late|delay|never arrived|not arrived|hasn't arrived|has not arrived|still waiting|延迟|迟到|未收到|没收到|还没到/i],
  ['feedback', /review|feedback|star|rating|评价|差评/i],
]

const PRIORITY_BY_TYPE = {
  late_shipment: 'high',
  cancel: 'high',
  damaged: 'high',
  tracking: 'medium',
  return: 'medium',
  feedback: 'low',
  other: 'medium',
}

const PRIORITY_WEIGHT = { high: 0, medium: 1, low: 2 }
const DAY_MS = 24 * 60 * 60 * 1000

function resolveDataDir(ctx) {
  if (process.env.KAIDUN_CS_DATA_DIR) return process.env.KAIDUN_CS_DATA_DIR
  try {
    const profileContext = typeof ctx.get === 'function' ? ctx.get('profileContext') : undefined
    if (profileContext && typeof profileContext.dir === 'string' && profileContext.dir) {
      return path.join(profileContext.dir, 'data', 'kaidun-cs')
    }
  } catch {
    // profileContext is optional
  }
  if (process.env.DSH_PROFILE_DIR) {
    return path.join(process.env.DSH_PROFILE_DIR, 'data', 'kaidun-cs')
  }
  return path.join(os.homedir(), '.dsh', 'kaidun-cs')
}

function nowIso() {
  return new Date().toISOString()
}

function trimText(value, field, { max = 4000, required = true } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${field} is required.`)
    return ''
  }
  if (typeof value !== 'string') throw new Error(`${field} must be a string.`)
  const text = value.trim()
  if (required && !text) throw new Error(`${field} is required.`)
  if (text.length > max) throw new Error(`${field} is too long (max ${max} characters).`)
  return text
}

function nextId(prefix, items) {
  let max = 1000
  for (const item of items) {
    const match = new RegExp(`^${prefix}-(\\d+)$`).exec(item.id)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return `${prefix}-${max + 1}`
}

function nextMessageId(conversation) {
  const messages = Array.isArray(conversation && conversation.messages) ? conversation.messages : []
  let max = 0
  for (const message of messages) {
    const match = /^M-(\d+)$/.exec(String(message && message.id || ''))
    if (match) max = Math.max(max, Number(match[1]))
  }
  return `M-${max + 1}`
}

function normalizeConversation(raw) {
  const conv = raw && typeof raw === 'object' ? raw : {}
  const next = { ...conv }
  const messages = Array.isArray(conv.messages) ? conv.messages : []
  const usedIds = new Set()
  let seq = 0
  next.messages = messages
    .filter(message => message && typeof message === 'object')
    .map(message => {
      const msg = { ...message }
      if (!msg.id || usedIds.has(msg.id)) {
        do {
          seq += 1
          msg.id = `M-${seq}`
        } while (usedIds.has(msg.id))
      }
      usedIds.add(msg.id)
      msg.text = typeof msg.text === 'string' ? msg.text : ''
      if (msg.sellerNote && typeof msg.sellerNote === 'object') {
        const note = msg.sellerNote
        msg.sellerNote = {
          text: typeof note.text === 'string' ? note.text : '',
          ...(Array.isArray(note.images) && note.images.length > 0 ? { images: note.images } : {}),
        }
      }
      return msg
    })
  if (next.sellerNote && typeof next.sellerNote === 'object') {
    const legacy = next.sellerNote
    const text = typeof legacy.text === 'string' ? legacy.text : ''
    const images = Array.isArray(legacy.images) ? legacy.images : []
    const lastBuyer = [...next.messages].reverse().find(message => message.role === 'buyer')
    if (lastBuyer && !lastBuyer.sellerNote && (text || images.length > 0)) {
      lastBuyer.sellerNote = { text, ...(images.length > 0 ? { images } : {}) }
    }
    delete next.sellerNote
  }
  return next
}

function classifyType(text) {
  for (const [type, pattern] of TYPE_PATTERNS) {
    if (pattern.test(text)) return type
  }
  return 'other'
}

function fallbackSubject(message) {
  const text = String(message || '').replace(/\s+/gu, ' ').trim()
  if (!text) return 'New chat'
  return text.length > 60 ? `${text.slice(0, 57)}...` : text
}

function statusWeight(status) {
  return status === 'open' ? 0 : status === 'pending' ? 1 : 2
}

function detectTypeForConversation(caseItem) {
  if (caseItem.type && caseItem.type !== 'other') return caseItem.type
  const text = [caseItem.subject, ...(caseItem.messages || []).filter(m => m.role === 'buyer').map(m => {
    const note = m && m.sellerNote && typeof m.sellerNote === 'object' ? m.sellerNote.text : ''
    return [m && m.text, note].filter(Boolean).join('\n')
  })].join('\n')
  return classifyType(text || '')
}

function buildReplyDraft(state, caseItem, order) {
  const settings = state.settings || {}
  const type = detectTypeForConversation(caseItem)
  const templateKey = TEMPLATE_BY_TYPE[type] || null
  const followUp = order && order.shipByDate
    ? new Date(new Date(order.shipByDate + 'T00:00:00').getTime() + 5 * DAY_MS)
    : new Date(Date.now() + 3 * DAY_MS)
  const followUpDate = followUp.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const digits = String(order ? order.id : caseItem.orderId || '').replace(/\D/g, '').slice(-6).padStart(6, '0')
  const vars = {
    buyerName: caseItem.buyerName || (order && order.buyerName) || 'Customer',
    orderId: (order && order.id) || caseItem.orderId || 'your order',
    productTitle: (order && order.title) || 'your item',
    carrier: (order && order.carrier) || 'the carrier',
    trackingNumber: (order && order.trackingNumber) || '(pending)',
    sellerName: settings.sellerName || 'Kaidun Support',
    storeName: settings.storeName || 'Kaidun',
    orderTotal: order ? `$${Number(order.price).toFixed(2)}` : 'your order total',
    followUpDate,
    handlingDays: String(settings.handlingDays ?? 2),
    returnDays: String(settings.returnDays ?? 30),
    rmaNumber: `RMA-${digits}`,
  }
  const fill = (text) => String(text || '').replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (all, key) => {
    return Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : all
  })

  let template = templateKey ? state.templates.find(tpl => tpl.key === templateKey) : null
  if (!template) {
    const haystackLower = [
      caseItem.subject,
      ...(caseItem.messages || []).map(m => {
        const note = m && m.sellerNote && typeof m.sellerNote === 'object' ? m.sellerNote.text : ''
        return [m && m.text, note].filter(Boolean).join('\n')
      }),
      templateKey || '',
    ].join('\n').toLowerCase()
    const candidates = state.templates
      .map(tpl => {
        const nameText = `${tpl.name || ''} ${tpl.category || ''}`.toLowerCase()
        let score = 0
        for (const token of ['退货', '退款', '取消', '物流', '破损', '延迟', '差评', '评价', '补发', '订单']) {
          if (nameText.includes(token) && haystackLower.includes(token)) score += 2
        }
        for (const token of ['return', 'refund', 'cancel', 'tracking', 'delivery', 'damaged', 'replacement', 'review', 'late']) {
          if ((String(tpl.key || '') + nameText).toLowerCase().includes(token) && haystackLower.includes(token)) score += 2
        }
        return { tpl, score }
      })
      .filter(entry => entry.score > 0)
      .sort((a, b) => b.score - a.score)
    template = candidates.length > 0 ? candidates[0].tpl : null
  }
  let draft
  if (template) {
    draft = fill(template.body)
  } else {
    draft = [
      `Dear ${vars.buyerName},`,
      '',
      `Thank you for your message about order ${vars.orderId}. I am looking into this for you and will follow up shortly.`,
      '',
      'Warm regards,',
      vars.sellerName,
      `${vars.storeName} Customer Care`,
    ].join('\n')
  }
  const usedTemplate = template ? { id: template.id, key: template.key, name: template.name } : null

  const haystack = [
    caseItem.subject,
    ...(caseItem.messages || []).map(m => {
      const note = m && m.sellerNote && typeof m.sellerNote === 'object' ? m.sellerNote.text : ''
      return [m && m.text, note].filter(Boolean).join('\n')
    }),
  ].join('\n').toLowerCase()
  const matchedKnowledge = state.knowledge
    .map(item => {
      const keywords = (item.keywords || []).filter(k => k && haystack.includes(String(k).toLowerCase()))
      const titleHit = item.title && haystack.includes(item.title.toLowerCase())
      const score = keywords.length * 2 + (titleHit ? 1 : 0)
      return { item, score }
    })
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(entry => ({ id: entry.item.id, title: entry.item.title, category: entry.item.category }))

  return { draft, template: usedTemplate, caseType: type, matchedKnowledge }
}

function createSeedState() {
  return {
    settings: {
      storeName: 'Kaidun Direct (US)',
      sellerName: 'Alex · Kaidun Support',
      supportEmail: 'support@kaidun.example',
      signature: 'Kaidun Customer Care',
      handlingDays: 2,
      returnDays: 30,
      defaultLanguage: 'en',
    },
    orders: [
      {
        id: '112-7845120-3365210',
        asin: 'B0CQ7Z4T5K',
        sku: 'KD-PB-24K-BLK',
        title: 'Anker 737 Power Bank (PowerCore 24K), 24,000mAh 3-Port Portable Charger',
        buyerName: 'Emily Carter',
        buyerEmail: 'emily.carter@example.com',
        quantity: 1,
        price: 99.99,
        currency: 'USD',
        purchaseDate: '2026-12-16',
        shipByDate: '2026-12-18',
        carrier: 'USPS',
        trackingNumber: '9400111899223344556677',
        status: 'shipped',
        note: '已按时发货，买家称物流无更新，需跟进承运商。',
      },
      {
        id: '114-2278632-5581049',
        asin: 'B0D3L8F2YW',
        sku: 'KD-AF-GLS-WHT',
        title: 'Ninja Crispi 4-in-1 Portable Glass Air Fryer, 6QT',
        buyerName: 'Michael Johnson',
        buyerEmail: 'michael.johnson@example.com',
        quantity: 1,
        price: 149.99,
        currency: 'USD',
        purchaseDate: '2026-12-21',
        shipByDate: '2026-12-24',
        carrier: '',
        trackingNumber: '',
        status: 'pending',
        note: '需在 12/24 前上传有效跟踪号。',
      },
      {
        id: '111-6039584-9921370',
        asin: 'B08J4K5N6P',
        sku: 'KD-AF-300-2P',
        title: 'Levoit Core 300 Air Purifier Replacement Filter 2-Pack',
        buyerName: 'Sophia Martinez',
        buyerEmail: 'sophia.martinez@example.com',
        quantity: 2,
        price: 31.98,
        currency: 'USD',
        purchaseDate: '2026-12-05',
        shipByDate: '2026-12-07',
        carrier: 'UPS',
        trackingNumber: '1Z999AA10123456784',
        status: 'delivered',
        note: '买家反馈其中一件滤芯外包装破损。',
      },
      {
        id: '113-5567218-4409026',
        asin: 'B07Q8Z9X1C',
        sku: 'KD-SH-4T-BLK',
        title: 'CO-Z 4-Tier Metal Storage Shelving Unit, 72" H, Black',
        buyerName: 'Daniel Brown',
        buyerEmail: 'daniel.brown@example.com',
        quantity: 1,
        price: 79.99,
        currency: 'USD',
        purchaseDate: '2026-12-12',
        shipByDate: '2026-12-14',
        carrier: 'FedEx',
        trackingNumber: '781234567890',
        status: 'shipped',
        note: '大件超尺寸，派送前请预约。',
      },
      {
        id: '115-8890124-7716305',
        asin: 'B0F1S2W3E4',
        sku: 'KD-SW-SPL-BLK',
        title: 'HORI Split Pad Pro Controller for Nintendo Switch 2, Black',
        buyerName: 'Olivia Wilson',
        buyerEmail: 'olivia.wilson@example.com',
        quantity: 1,
        price: 49.99,
        currency: 'USD',
        purchaseDate: '2026-12-02',
        shipByDate: '2026-12-04',
        carrier: 'USPS',
        trackingNumber: '9400111899223344551122',
        status: 'delivered',
        note: '物流延迟 4 天，已致歉并给予善意补偿。',
      },
    ],
    conversations: [
      {
        id: 'CS-1001',
        orderId: '112-7845120-3365210',
        buyerName: 'Emily Carter',
        buyerEmail: 'emily.carter@example.com',
        subject: 'Tracking has not updated for 5 days',
        channel: 'amazon',
        type: 'tracking',
        priority: 'high',
        status: 'open',
        tags: ['物流查询', '圣诞前送达'],
        createdAt: '2026-12-23T09:12:00.000Z',
        updatedAt: '2026-12-23T09:12:00.000Z',
        messages: [
          {
            role: 'buyer',
            at: '2026-12-23T09:12:00.000Z',
            text: 'Hi, I ordered the Anker power bank on Dec 16 and the tracking number still says "label created." Where is my package? It was supposed to arrive before Christmas.',
          },
        ],
      },
      {
        id: 'CS-1002',
        orderId: '114-2278632-5581049',
        buyerName: 'Michael Johnson',
        buyerEmail: 'michael.johnson@example.com',
        subject: 'Request to cancel before shipment',
        channel: 'amazon',
        type: 'cancel',
        priority: 'high',
        status: 'open',
        tags: ['取消订单'],
        createdAt: '2026-12-23T14:40:00.000Z',
        updatedAt: '2026-12-23T14:40:00.000Z',
        messages: [
          {
            role: 'buyer',
            at: '2026-12-23T14:40:00.000Z',
            text: 'Please cancel order 114-2278632-5581049. I found another seller with faster delivery. Thank you.',
          },
        ],
      },
      {
        id: 'CS-1003',
        orderId: '111-6039584-9921370',
        buyerName: 'Sophia Martinez',
        buyerEmail: 'sophia.martinez@example.com',
        subject: 'One filter arrived with a torn seal',
        channel: 'email',
        type: 'damaged',
        priority: 'medium',
        status: 'pending',
        tags: ['破损', '补发'],
        createdAt: '2026-12-22T18:05:00.000Z',
        updatedAt: '2026-12-22T20:10:00.000Z',
        messages: [
          {
            role: 'buyer',
            at: '2026-12-22T18:05:00.000Z',
            text: 'The outer box was fine but one of the two filters has a torn plastic seal. Can you send a replacement?',
          },
          {
            role: 'seller',
            at: '2026-12-22T20:10:00.000Z',
            text: 'Dear Sophia,\n\nThank you for the photos, and I am sorry about the torn seal. I have forwarded this to our warehouse team and will confirm the replacement shipment by tomorrow.\n\nWarm regards,\nAlex\nKaidun Customer Care',
          },
        ],
      },
      {
        id: 'CS-1004',
        orderId: '113-5567218-4409026',
        buyerName: 'Daniel Brown',
        buyerEmail: 'daniel.brown@example.com',
        subject: 'Return request: shelf is taller than expected',
        channel: 'amazon',
        type: 'return',
        priority: 'medium',
        status: 'replied',
        tags: ['退货'],
        createdAt: '2026-12-21T16:30:00.000Z',
        updatedAt: '2026-12-21T18:05:00.000Z',
        messages: [
          {
            role: 'buyer',
            at: '2026-12-21T16:30:00.000Z',
            text: 'I need to return the shelving unit. It is 72 inches tall and does not fit my room. How do I return it?',
          },
          {
            role: 'seller',
            at: '2026-12-21T18:05:00.000Z',
            text: 'Dear Daniel,\n\nThank you for reaching out. You may return the unit within 30 days of delivery in its original packaging. Please reply with your preferred pickup window and I will send a prepaid return label and your RMA number.\n\nWarm regards,\nAlex\nKaidun Customer Care',
          },
        ],
      },
      {
        id: 'CS-1005',
        orderId: '115-8890124-7716305',
        buyerName: 'Olivia Wilson',
        buyerEmail: 'olivia.wilson@example.com',
        subject: 'Package arrived late — disappointed',
        channel: 'amazon',
        type: 'late_shipment',
        priority: 'low',
        status: 'closed',
        tags: ['已解决', '物流延迟'],
        createdAt: '2026-12-19T11:00:00.000Z',
        updatedAt: '2026-12-19T12:20:00.000Z',
        messages: [
          {
            role: 'buyer',
            at: '2026-12-19T11:00:00.000Z',
            text: 'It finally arrived, four days late. Not happy about the wait.',
          },
          {
            role: 'seller',
            at: '2026-12-19T12:20:00.000Z',
            text: 'Dear Olivia,\n\nI am truly sorry for the delay and the frustration it caused. I have issued a 10% goodwill refund of $5.00 to your original payment method, which should appear within 3–5 business days. Thank you for your patience, and we hope to serve you better next time.\n\nWarm regards,\nAlex\nKaidun Customer Care',
          },
        ],
      },
    ],
    templates: [
      {
        id: 'TPL-1001',
        key: 'late-shipment-apology',
        name: '物流延迟致歉',
        category: '物流',
        subject: 'Update on your order {{orderId}}',
        body: 'Dear {{buyerName}},\n\nThank you for contacting us about order {{orderId}}. I am sorry that your package is taking longer than expected.\n\nYour order was shipped with {{carrier}} (tracking number: {{trackingNumber}}) within our promised handling time. During busy periods, carrier scans can take 48–72 hours to appear, so the tracking page may not show movement right away.\n\nI will personally monitor this shipment. If there is still no update by {{followUpDate}}, please reply to this message and I will open a trace with the carrier and make sure you receive a resolution.\n\nThank you for your patience.\n\nWarm regards,\n{{sellerName}}\n{{storeName}} Customer Care',
      },
      {
        id: 'TPL-1002',
        key: 'tracking-update',
        name: '物流查询与跟踪号',
        category: '物流',
        subject: 'Your order {{orderId}} has shipped — tracking details',
        body: 'Dear {{buyerName}},\n\nGood news — your order {{orderId}} has been handed to {{carrier}}.\n\nTracking number: {{trackingNumber}}\n\nYou can follow the delivery status on the carrier\'s website using the tracking number above. Most shipments are delivered within 3–5 business days after the first scan. Please allow up to 48 hours for the first tracking update to appear.\n\nIf you have any questions, just reply to this message and I will be happy to help.\n\nWarm regards,\n{{sellerName}}\n{{storeName}} Customer Care',
      },
      {
        id: 'TPL-1003',
        key: 'damaged-replacement',
        name: '破损/错发补发',
        category: '售后',
        subject: 'Re: Damaged item in order {{orderId}}',
        body: 'Dear {{buyerName}},\n\nI am very sorry that your order arrived in less than perfect condition. Your satisfaction matters to us, and I apologize for the inconvenience.\n\nI have arranged a free replacement for {{productTitle}}. There is no need to return the damaged item — you may keep it or dispose of it responsibly.\n\nThe replacement will be shipped within {{handlingDays}} business days, and I will send you the new tracking number as soon as it leaves our warehouse. If you would prefer a refund instead of a replacement, just let me know and I will take care of it right away.\n\nThank you for giving us the chance to make this right.\n\nWarm regards,\n{{sellerName}}\n{{storeName}} Customer Care',
      },
      {
        id: 'TPL-1004',
        key: 'return-instructions',
        name: '退货指引',
        category: '售后',
        subject: 'Return instructions for order {{orderId}}',
        body: 'Dear {{buyerName}},\n\nThank you for your message about returning your order {{orderId}}. I am sorry the item did not meet your expectations, and I am happy to help.\n\nWe accept returns within {{returnDays}} days of delivery for items in original condition and packaging. Here is how to proceed:\n\n1. Pack the item securely in its original box.\n2. Write your return authorization number {{rmaNumber}} on the outside of the package.\n3. Ship the package to our returns center and reply to this message with the return tracking number.\n\nOnce the return is received and inspected, your refund of {{orderTotal}} will be issued to the original payment method within 2–3 business days.\n\nIf you have any questions, please reply to this message.\n\nWarm regards,\n{{sellerName}}\n{{storeName}} Customer Care',
      },
      {
        id: 'TPL-1005',
        key: 'cancel-request',
        name: '取消订单确认',
        category: '订单',
        subject: 'Cancellation confirmation for order {{orderId}}',
        body: 'Dear {{buyerName}},\n\nThank you for contacting us about order {{orderId}}. As your order has not yet been handed to the carrier, I have cancelled it and requested a full refund of {{orderTotal}} to your original payment method.\n\nRefunds are typically processed within 3–5 business days, depending on your bank. You will receive a confirmation email once the refund is issued.\n\nIf your order has already shipped, please let me know and I will send you a prepaid return label instead.\n\nWarm regards,\n{{sellerName}}\n{{storeName}} Customer Care',
      },
      {
        id: 'TPL-1006',
        key: 'negative-review-followup',
        name: '差评跟进安抚',
        category: '评价',
        subject: 'We want to make things right — order {{orderId}}',
        body: 'Dear {{buyerName}},\n\nI am sorry that your experience with order {{orderId}} did not meet your expectations. We take every piece of feedback seriously and would like the opportunity to make it right.\n\nIf there is anything we can do — a replacement, a return, or a partial refund — please reply to this message and tell me what would work best for you. I will personally resolve it within 24 hours.\n\nThank you for your feedback and for giving us the chance to do better.\n\nWarm regards,\n{{sellerName}}\n{{storeName}} Customer Care',
      },
    ],
    knowledge: [
      {
        id: 'KB-1001',
        title: 'A-to-z 索赔应对要点',
        category: '平台规则',
        keywords: ['a-to-z', 'claim', 'guarantee', '索赔', 'delivery', '3 days'],
        content: '1. 买家发起 A-to-z 索赔前，通常在付款后或预计送达日后的第 3 天起可提交。\n2. 优先在 24 小时内回复买家并给出明确解决方案（补发、退款或承运商查件）。\n3. 若已发货，上传承运商查件记录、跟踪号与发货凭证；若未发货，尽快取消并全额退款。\n4. 索赔关闭后可在卖家后台查看结果；避免在消息中承诺无法兑现的时效。',
      },
      {
        id: 'KB-1002',
        title: 'FBM 发货与处理时效规范',
        category: '物流',
        keywords: ['fbm', 'handling', 'ship', 'ship by', 'tracking', '发货', '时效', '48小时'],
        content: '1. FBM 订单必须在承诺的 ship-by date（Handling Time）前完成发货并上传有效跟踪号。\n2. 跟踪号上传后 48 小时内需有承运商首次扫描，否则会影响迟发率与有效跟踪率。\n3. 承运商延误时，及时联系承运商开查件，并主动通知买家新的预计送达日。\n4. 大件或超尺寸商品需注意承运商预约派送要求。',
      },
      {
        id: 'KB-1003',
        title: '退货政策与退货地址说明',
        category: '售后',
        keywords: ['return', 'refund', '退货', '退款', '30 days', 'label'],
        content: '1. 默认 30 天退货窗口，商品需保持原始状态与包装。\n2. 退货需提供 RMA 号与退货地址，建议提供预付退货标签。\n3. 收到退货并质检后 2–3 个工作日内退款至原支付方式。\n4. 超过 30 天或商品明显使用过的情况，先与买家协商部分退款或拒绝并说明理由。',
      },
      {
        id: 'KB-1004',
        title: '破损/错发/漏发处理 SOP',
        category: '售后',
        keywords: ['damaged', 'broken', 'defect', 'wrong', 'missing', '破损', '错发', '漏发', 'replacement'],
        content: '1. 先致歉并请买家提供外箱与商品照片（如尚未提供）。\n2. 破损或错发：优先免费补发，通常无需退回破损商品；同时可提供退款选项。\n3. 漏发：核对出库记录后立即补发或按缺失数量退款。\n4. 记录补发跟踪号并主动同步买家；48 小时内完成回复。',
      },
      {
        id: 'KB-1005',
        title: '差评与反馈沟通原则',
        category: '评价',
        keywords: ['review', 'feedback', 'negative', '差评', '评价', 'rating'],
        content: '1. 先承认问题并表达歉意，不争辩、不推责。\n2. 给出可执行的补救方案（补发、退货、部分退款），并承诺处理时限（如 24 小时）。\n3. 沟通中不要以补偿交换删评/改评（可能违反平台政策）。\n4. 闭环后记录原因与改进措施到知识库。',
      },
      {
        id: 'KB-1006',
        title: '买家消息响应与语气规范',
        category: '沟通',
        keywords: ['reply', 'response', '24小时', '语气', 'english', 'apology'],
  content: '1. 目标 24 小时内回复所有买家消息，高优先级（取消、破损、延迟）尽量 2–4 小时内。\n2. 英文回复结构：称呼 → 感谢/致歉 → 事实说明 → 解决方案 → 时限承诺 → 署名。\n3. 使用清晰简短的句子，避免内部术语，不承诺平台规则以外的结果。\n4. 每次回复记录到对应聊天，保持前后一致。',
      },
    ],
    meta: {
      version: STATE_VERSION,
      demo: true,
      dataDir: '',
      updatedAt: nowIso(),
    },
  }
}

function normalizeState(raw) {
  const base = createSeedState()
  const rawConversations = Array.isArray(raw.conversations) ? raw.conversations : Array.isArray(raw.cases) ? raw.cases : base.conversations
  const state = {
    settings: { ...base.settings, ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}) },
    orders: Array.isArray(raw.orders) ? raw.orders : base.orders,
    conversations: rawConversations.map(normalizeConversation),
    templates: Array.isArray(raw.templates) ? raw.templates : base.templates,
    knowledge: Array.isArray(raw.knowledge) ? raw.knowledge : base.knowledge,
    meta: {
      version: STATE_VERSION,
      demo: raw.meta && raw.meta.demo !== undefined ? Boolean(raw.meta.demo) : true,
      dataDir: raw.meta && typeof raw.meta.dataDir === 'string' ? raw.meta.dataDir : '',
      updatedAt: raw.meta && typeof raw.meta.updatedAt === 'string' ? raw.meta.updatedAt : nowIso(),
    },
  }
  return state
}

function buildService(getState, mutateState, { generateSubject, saveImages, generateReply } = {}) {
  const state = getState

  function findConversation(conversationId) {
    const caseItem = state().conversations.find(item => item.id === conversationId)
    if (!caseItem) throw new Error(`Conversation ${conversationId} was not found.`)
    return caseItem
  }

  function findOrder(orderId) {
    const order = state().orders.find(item => item.id === orderId)
    if (!order) throw new Error(`Order ${orderId} was not found.`)
    return order
  }

  function sumConversation(caseItem) {
    const current = state()
    const order = caseItem.orderId ? current.orders.find(item => item.id === caseItem.orderId) : undefined
    const messages = Array.isArray(caseItem.messages) ? caseItem.messages : []
    const last = messages[messages.length - 1]
    return {
      id: caseItem.id,
      orderId: caseItem.orderId || '',
      buyerName: caseItem.buyerName || '',
      buyerEmail: caseItem.buyerEmail || '',
      subject: caseItem.subject || '',
      channel: caseItem.channel || 'email',
      type: caseItem.type || 'other',
      priority: caseItem.priority || 'medium',
      status: caseItem.status || 'open',
      tags: Array.isArray(caseItem.tags) ? caseItem.tags : [],
      createdAt: caseItem.createdAt || '',
      updatedAt: caseItem.updatedAt || '',
      lastMessage: last ? { role: last.role, text: String(last.text || '').slice(0, 140), at: last.at || '' } : null,
      productTitle: order ? order.title : '',
    }
  }

  function listConversations({ status, priority, type, query, limit } = {}) {
    let items = [...state().conversations]
    if (status) items = items.filter(c => c.status === status)
    if (priority) items = items.filter(c => c.priority === priority)
    if (type) items = items.filter(c => c.type === type)
    if (query) {
      const q = String(query).trim().toLowerCase()
      if (q) {
        items = items.filter(c => {
          const text = [
            c.id, c.subject, c.buyerName, c.buyerEmail, c.orderId,
            ...(c.messages || []).map(m => `${m.text || ''}\n${(m.sellerNote && m.sellerNote.text) || ''}`),
          ].join('\n').toLowerCase()
          return text.includes(q)
        })
      }
    }
    items.sort((a, b) => {
      const wa = PRIORITY_WEIGHT[a.priority] ?? 1
      const wb = PRIORITY_WEIGHT[b.priority] ?? 1
      if (wa !== wb) return wa - wb
      return String(b.updatedAt).localeCompare(String(a.updatedAt))
    })
    const max = Math.min(Math.max(Number(limit) || 20, 1), 50)
    return { total: items.length, conversations: items.slice(0, max).map(sumConversation) }
  }

  function getConversation({ conversationId } = {}) {
    const id = trimText(conversationId, 'conversationId', { max: 64 })
    const caseItem = findConversation(id)
    const order = caseItem.orderId ? state().orders.find(item => item.id === caseItem.orderId) : null
    return { conversation: caseItem, order: order || null }
  }

  async function createConversation(input = {}) {
    const rawSubject = trimText(input.subject, 'subject', { max: 300, required: false })
    const message = trimText(input.message, 'message', { max: 8000, required: false })
    const images = typeof saveImages === 'function' ? await saveImages(input.images) : []
    const sellerNoteText = trimText(input.sellerNote, 'sellerNote', { max: 8000, required: false })
    const sellerNoteImages = typeof saveImages === 'function' ? await saveImages(input.sellerNoteImages) : []
    const orderId = trimText(input.orderId, 'orderId', { max: 64, required: false })
    const order = orderId ? state().orders.find(item => item.id === orderId) : null
    if (orderId && !order) throw new Error(`Order ${orderId} was not found.`)
    let subject = rawSubject
    if (!subject) {
      let generated = ''
      if (message) {
        try {
          generated = typeof generateSubject === 'function' ? await generateSubject(message, order) : ''
        } catch { /* fall back to a subject derived from the message */ }
      }
      subject = String(generated || '').trim().slice(0, 300) || fallbackSubject(message)
    }
    const buyerName = trimText(input.buyerName, 'buyerName', { max: 160, required: false }) || (order ? order.buyerName : '') || 'Customer'
    const buyerEmail = trimText(input.buyerEmail, 'buyerEmail', { max: 200, required: false }) || (order ? order.buyerEmail : '') || ''
    const channel = CHANNELS.includes(input.channel) ? input.channel : 'email'
    const type = CASE_TYPES.includes(input.type)
      ? input.type
      : classifyType(`${subject}\n${message}`)
    let priority = PRIORITIES.includes(input.priority) ? input.priority : PRIORITY_BY_TYPE[type] || 'medium'
    if (order && order.status === 'pending') {
      const daysLeft = Math.ceil((new Date(`${order.shipByDate}T00:00:00`).getTime() - Date.now()) / DAY_MS)
      if (daysLeft <= 1) priority = 'high'
    }
    const stamp = nowIso()
    const hasMessageContent = Boolean(message) || images.length > 0 || Boolean(sellerNoteText) || sellerNoteImages.length > 0
    let created = null
    await mutateState(current => {
      const next = structuredClone(current)
      created = {
        id: nextId('CS', next.conversations),
        orderId: orderId || '',
        buyerName,
        buyerEmail,
        subject,
        channel,
        type,
        priority,
        status: 'open',
        tags: [],
        createdAt: stamp,
        updatedAt: stamp,
        messages: hasMessageContent
          ? [{
            id: 'M-1',
            role: 'buyer',
            at: stamp,
            text: message,
            ...(images.length > 0 ? { images } : {}),
            ...(sellerNoteText || sellerNoteImages.length > 0
              ? {
                sellerNote: {
                  text: sellerNoteText,
                  ...(sellerNoteImages.length > 0 ? { images: sellerNoteImages } : {}),
                },
              }
              : {}),
          }]
          : [],
      }
      next.conversations.push(created)
      return next
    })
    return { conversation: created }
  }

  async function updateConversation(input = {}) {
    const conversationId = trimText(input.conversationId, 'conversationId', { max: 64 })
    const patch = {}
    if (input.status !== undefined) {
      if (!CASE_STATUSES.includes(input.status)) throw new Error(`status must be one of: ${CASE_STATUSES.join(', ')}.`)
      patch.status = input.status
    }
    if (input.priority !== undefined) {
      if (!PRIORITIES.includes(input.priority)) throw new Error(`priority must be one of: ${PRIORITIES.join(', ')}.`)
      patch.priority = input.priority
    }
    if (input.type !== undefined) {
      if (!CASE_TYPES.includes(input.type)) throw new Error(`type must be one of: ${CASE_TYPES.join(', ')}.`)
      patch.type = input.type
    }
    if (input.subject !== undefined) patch.subject = trimText(input.subject, 'subject', { max: 300 })
    if (input.channel !== undefined) {
      if (!CHANNELS.includes(input.channel)) throw new Error(`channel must be one of: ${CHANNELS.join(', ')}.`)
      patch.channel = input.channel
    }
    if (input.orderId !== undefined) {
      const nextOrderId = trimText(input.orderId, 'orderId', { max: 64, required: false })
      if (nextOrderId) {
        const order = state().orders.find(item => item.id === nextOrderId)
        if (!order) throw new Error(`Order ${nextOrderId} was not found.`)
        patch.orderId = nextOrderId
        if (input.buyerName === undefined && order.buyerName) patch.buyerName = order.buyerName
        if (input.buyerEmail === undefined && order.buyerEmail) patch.buyerEmail = order.buyerEmail
      } else {
        patch.orderId = ''
      }
    }
    if (input.buyerName !== undefined) patch.buyerName = trimText(input.buyerName, 'buyerName', { max: 160, required: false }) || 'Customer'
    if (input.buyerEmail !== undefined) patch.buyerEmail = trimText(input.buyerEmail, 'buyerEmail', { max: 200, required: false })
    if (input.tags !== undefined) {
      if (!Array.isArray(input.tags)) throw new Error('tags must be an array of strings.')
      patch.tags = input.tags.map(tag => String(tag).trim()).filter(Boolean).slice(0, 12)
    }
    if (Object.keys(patch).length === 0) throw new Error('No updatable fields were provided.')
    let updated = null
    await mutateState(current => {
      const next = structuredClone(current)
      const target = next.conversations.find(item => item.id === conversationId)
      if (!target) throw new Error(`Conversation ${conversationId} was not found.`)
      Object.assign(target, patch, { updatedAt: nowIso() })
      updated = target
      return next
    })
    return { conversation: updated }
  }

  async function setConversationsStatus(input = {}) {
    if (!Array.isArray(input.ids) || input.ids.length === 0) throw new Error('ids must be a non-empty array of conversation ids.')
    if (!CASE_STATUSES.includes(input.status)) throw new Error(`status must be one of: ${CASE_STATUSES.join(', ')}.`)
    const ids = [...new Set(input.ids.map(id => trimText(id, 'conversationId', { max: 64 })))]
    let updated = []
    await mutateState(current => {
      const next = structuredClone(current)
      const stamp = nowIso()
      const targets = []
      for (const id of ids) {
        const target = next.conversations.find(item => item.id === id)
        if (!target) throw new Error(`Conversation ${id} was not found.`)
        targets.push(target)
      }
      for (const target of targets) {
        target.status = input.status
        target.updatedAt = stamp
      }
      updated = targets
      return next
    })
    return { updated: updated.length, status: input.status, conversations: updated }
  }

  async function sendReply(input = {}) {
    const conversationId = trimText(input.conversationId, 'conversationId', { max: 64 })
    const text = trimText(input.text, 'text', { max: 12000 })
    const messageId = trimText(input.messageId, 'messageId', { max: 80, required: false })
    const close = input.close === true
    let updated = null
    let sent = null
    await mutateState(current => {
      const next = structuredClone(current)
      const target = next.conversations.find(item => item.id === conversationId)
      if (!target) throw new Error(`Conversation ${conversationId} was not found.`)
      if (!Array.isArray(target.messages)) target.messages = []
      const stamp = nowIso()
      const existing = messageId
        ? target.messages.find(message => message && message.id === messageId && message.role === 'seller')
        : null
      if (existing) {
        existing.text = text
        existing.at = stamp
        existing.meta = { ...(existing.meta || {}), draft: false, edited: true }
        sent = existing
      } else {
        sent = { id: nextMessageId(target), role: 'seller', at: stamp, text }
        target.messages.push(sent)
      }
      if (close) target.status = 'closed'
      target.updatedAt = stamp
      updated = target
      return next
    })
    return { conversation: updated, message: sent }
  }

  async function replyConversation(input = {}) {
    return sendReply(input)
  }

  async function addBuyerMessage(input = {}) {
    const conversationId = trimText(input.conversationId, 'conversationId', { max: 64 })
    const before = findConversation(conversationId)
    const rawText = input.message !== undefined ? input.message : input.text
    const text = trimText(rawText, 'message', { max: 8000, required: false })
    const images = typeof saveImages === 'function' ? await saveImages(input.images) : []
    if (!text && images.length === 0) throw new Error('message is required.')
    const sellerNoteText = trimText(input.sellerNote, 'sellerNote', { max: 8000, required: false })
    const sellerNoteImages = typeof saveImages === 'function' ? await saveImages(input.sellerNoteImages) : []
    let updated = null
    let added = null
    await mutateState(current => {
      const next = structuredClone(current)
      const target = next.conversations.find(item => item.id === conversationId)
      if (!target) throw new Error(`Conversation ${conversationId} was not found.`)
      if (!Array.isArray(target.messages)) target.messages = []
      while (target.messages.length > 0) {
        const tailMessage = target.messages[target.messages.length - 1]
        if (tailMessage && tailMessage.role === 'seller' && tailMessage.meta && tailMessage.meta.draft === true) target.messages.pop()
        else break
      }
      const stamp = nowIso()
      added = {
        id: nextMessageId(target),
        role: 'buyer',
        at: stamp,
        text,
        ...(images.length > 0 ? { images } : {}),
        ...(sellerNoteText || sellerNoteImages.length > 0
          ? {
            sellerNote: {
              text: sellerNoteText,
              ...(sellerNoteImages.length > 0 ? { images: sellerNoteImages } : {}),
            },
          }
          : {}),
      }
      target.messages.push(added)
      if (!target.type || target.type === 'other') {
        const detected = classifyType([target.subject, ...target.messages.filter(m => m && m.role === 'buyer').map(m => m.text)].join('\n'))
        if (detected !== 'other') target.type = detected
      }
      target.updatedAt = stamp
      updated = target
      return next
    })
    if ((!before.subject || before.subject === '新聊天' || before.subject === '新客服' || before.subject === 'New chat') && text) {
      try {
        const orderSnapshot = before.orderId ? state().orders.find(item => item.id === before.orderId) : null
        const generated = typeof generateSubject === 'function' ? await generateSubject(text, orderSnapshot) : ''
        const subject = String(generated || '').trim().slice(0, 300) || fallbackSubject(text)
        if (subject) {
          await mutateState(current => {
            const next = structuredClone(current)
            const target = next.conversations.find(item => item.id === conversationId)
            if (target && (!target.subject || target.subject === '新聊天' || target.subject === '新客服' || target.subject === 'New chat')) {
              target.subject = subject
              updated = target
            }
            return next
          })
        }
      } catch { /* keep the placeholder subject */ }
    }
    return { conversation: updated, message: added }
  }

  async function appendSellerNote(input = {}) {
    const conversationId = trimText(input.conversationId, 'conversationId', { max: 64 })
    const rawNote = input.note !== undefined ? input.note : input.message !== undefined ? input.message : input.text
    const noteText = trimText(rawNote, 'note', { max: 8000, required: false })
    const images = typeof saveImages === 'function' ? await saveImages(input.images) : []
    if (!noteText && images.length === 0) throw new Error('The seller note is empty.')
    let updated = null
    let attachedTo = null
    await mutateState(current => {
      const next = structuredClone(current)
      const target = next.conversations.find(item => item.id === conversationId)
      if (!target) throw new Error(`Conversation ${conversationId} was not found.`)
      if (!Array.isArray(target.messages)) target.messages = []
      const stamp = nowIso()
      let buyerMessage = [...target.messages].reverse().find(item => item && item.role === 'buyer')
      if (!buyerMessage) {
        buyerMessage = { id: nextMessageId(target), role: 'buyer', at: stamp, text: '' }
        target.messages.push(buyerMessage)
      }
      const previous = buyerMessage.sellerNote && typeof buyerMessage.sellerNote === 'object' ? buyerMessage.sellerNote : {}
      const previousText = typeof previous.text === 'string' ? previous.text : ''
      const previousImages = Array.isArray(previous.images) ? previous.images : []
      const mergedImages = [...previousImages, ...images]
      buyerMessage.sellerNote = {
        text: [previousText.trim(), noteText].filter(Boolean).join('\n'),
        ...(mergedImages.length > 0 ? { images: mergedImages } : {}),
      }
      attachedTo = buyerMessage
      target.updatedAt = stamp
      updated = target
      return next
    })
    return { conversation: updated, message: attachedTo }
  }

  async function computeReply(caseItem) {
    const current = state()
    const order = caseItem.orderId ? current.orders.find(item => item.id === caseItem.orderId) : null
    const base = buildReplyDraft(current, caseItem, order)
    if (typeof generateReply !== 'function') return { ...base, generatedByModel: false, model: null, imageCount: 0 }
    try {
      const knowledge = current.knowledge.filter(item => base.matchedKnowledge.some(entry => entry.id === item.id))
      const refined = await generateReply({
        caseItem,
        order,
        base,
        knowledge,
        settings: current.settings || {},
      })
      if (refined && typeof refined.draft === 'string' && refined.draft.trim()) {
        return { ...base, draft: refined.draft.trim(), generatedByModel: true, model: refined.model || null, imageCount: refined.imageCount || 0 }
      }
    } catch { /* fall back to the template-filled draft */ }
    return { ...base, generatedByModel: false, model: null, imageCount: 0 }
  }

  async function suggestReply({ conversationId } = {}) {
    const id = trimText(conversationId, 'conversationId', { max: 64 })
    return computeReply(findConversation(id))
  }

  async function generateReplyDraft(input = {}) {
    const id = trimText(input.conversationId, 'conversationId', { max: 64 })
    const regenerate = input.regenerate === true
    const snapshot = findConversation(id)
    const messages = Array.isArray(snapshot.messages) ? snapshot.messages : []
    const last = messages[messages.length - 1]
    const lastIsAiReply = last && last.role === 'seller' && last.meta
      && (last.meta.draft === true || last.meta.source === 'ai' || last.meta.source === 'template')
    const replaceTarget = regenerate && lastIsAiReply ? last : null
    const contextItem = replaceTarget ? { ...snapshot, messages: messages.slice(0, -1) } : snapshot
    const reply = await computeReply(contextItem)
    let conversation = null
    let message = null
    await mutateState(current => {
      const next = structuredClone(current)
      const target = next.conversations.find(item => item.id === id)
      if (!target) throw new Error(`Conversation ${id} was not found.`)
      if (!Array.isArray(target.messages)) target.messages = []
      const stamp = nowIso()
      const meta = {
        source: reply.generatedByModel ? 'ai' : 'template',
        generatedByModel: Boolean(reply.generatedByModel),
        model: reply.model || null,
        template: reply.template || null,
        knowledge: Array.isArray(reply.matchedKnowledge) ? reply.matchedKnowledge : [],
        imageCount: reply.imageCount || 0,
      }
      let replaced = false
      if (replaceTarget) {
        const index = target.messages.findIndex(item => item && item.id === replaceTarget.id)
        if (index >= 0) {
          target.messages[index] = {
            ...target.messages[index],
            text: reply.draft,
            at: stamp,
            meta: { ...(target.messages[index].meta || {}), ...meta },
          }
          message = target.messages[index]
          replaced = true
        }
      }
      if (!replaced) {
        message = { id: nextMessageId(target), role: 'seller', at: stamp, text: reply.draft, meta }
        target.messages.push(message)
      }
      target.updatedAt = stamp
      conversation = target
      return next
    })
    return { conversation, message, reply }
  }

  function listOrders({ status, query, limit } = {}) {
    let items = [...state().orders]
    if (status) items = items.filter(o => o.status === status)
    if (query) {
      const q = String(query).trim().toLowerCase()
      if (q) {
        items = items.filter(o => [o.id, o.title, o.sku, o.buyerName, o.trackingNumber, o.carrier].join('\n').toLowerCase().includes(q))
      }
    }
    items.sort((a, b) => String(a.shipByDate).localeCompare(String(b.shipByDate)))
    const max = Math.min(Math.max(Number(limit) || 50, 1), 100)
    return { total: items.length, orders: items.slice(0, max) }
  }

  async function updateOrder(input = {}) {
    const orderId = trimText(input.orderId, 'orderId', { max: 64 })
    const patch = {}
    if (input.carrier !== undefined) patch.carrier = trimText(input.carrier, 'carrier', { max: 120, required: false })
    if (input.trackingNumber !== undefined) patch.trackingNumber = trimText(input.trackingNumber, 'trackingNumber', { max: 160, required: false })
    if (input.fulfillmentStatus !== undefined) {
      if (!ORDER_STATUSES.includes(input.fulfillmentStatus)) throw new Error(`fulfillmentStatus must be one of: ${ORDER_STATUSES.join(', ')}.`)
      patch.status = input.fulfillmentStatus
    }
    if (input.status !== undefined) {
      if (!ORDER_STATUSES.includes(input.status)) throw new Error(`status must be one of: ${ORDER_STATUSES.join(', ')}.`)
      patch.status = input.status
    }
    if (input.note !== undefined) patch.note = trimText(input.note, 'note', { max: 1000, required: false })
    if (Object.keys(patch).length === 0) throw new Error('No updatable fields were provided.')
    let updated = null
    await mutateState(current => {
      const next = structuredClone(current)
      const target = next.orders.find(item => item.id === orderId)
      if (!target) throw new Error(`Order ${orderId} was not found.`)
      Object.assign(target, patch)
      updated = target
      return next
    })
    return { order: updated }
  }

  function listTemplates({ query } = {}) {
    let items = [...state().templates]
    if (query) {
      const q = String(query).trim().toLowerCase()
      if (q) items = items.filter(tpl => [tpl.id, tpl.name, tpl.category, tpl.subject, tpl.body].join('\n').toLowerCase().includes(q))
    }
    return { total: items.length, templates: items }
  }

  async function saveTemplate(input = {}) {
    const name = trimText(input.name, 'name', { max: 160 })
    const category = trimText(input.category, 'category', { max: 80, required: false }) || ''
    const subject = trimText(input.subject, 'subject', { max: 400 })
    const body = trimText(input.body, 'body', { max: 16000 })
    const id = trimText(input.id, 'id', { max: 64, required: false })
    let saved = null
    await mutateState(current => {
      const next = structuredClone(current)
      if (id) {
        const target = next.templates.find(item => item.id === id)
        if (!target) throw new Error(`Template ${id} was not found.`)
        Object.assign(target, { name, category, subject, body })
        saved = target
      } else {
        const key = trimText(input.key, 'key', { max: 80, required: false }) || `custom-${Date.now()}`
        saved = { id: nextId('TPL', next.templates), key, name, category, subject, body }
        next.templates.push(saved)
      }
      return next
    })
    return { template: saved }
  }

  async function deleteTemplate({ id } = {}) {
    const templateId = trimText(id, 'id', { max: 64 })
    await mutateState(current => {
      const next = structuredClone(current)
      const index = next.templates.findIndex(item => item.id === templateId)
      if (index < 0) throw new Error(`Template ${templateId} was not found.`)
      next.templates.splice(index, 1)
      return next
    })
    return { deleted: templateId }
  }

  async function saveKnowledge(input = {}) {
    const title = trimText(input.title, 'title', { max: 240 })
    const category = trimText(input.category, 'category', { max: 80, required: false }) || ''
    const content = trimText(input.content, 'content', { max: 20000 })
    let keywords = []
    if (Array.isArray(input.keywords)) keywords = input.keywords.map(k => String(k).trim()).filter(Boolean)
    else if (typeof input.keywords === 'string') keywords = input.keywords.split(/[,，\n]/).map(k => k.trim()).filter(Boolean)
    keywords = keywords.slice(0, 30)
    const id = trimText(input.id, 'id', { max: 64, required: false })
    let saved = null
    await mutateState(current => {
      const next = structuredClone(current)
      if (id) {
        const target = next.knowledge.find(item => item.id === id)
        if (!target) throw new Error(`Knowledge entry ${id} was not found.`)
        Object.assign(target, { title, category, content, keywords })
        saved = target
      } else {
        saved = { id: nextId('KB', next.knowledge), title, category, content, keywords }
        next.knowledge.push(saved)
      }
      return next
    })
    return { entry: saved }
  }

  async function deleteKnowledge({ id } = {}) {
    const entryId = trimText(id, 'id', { max: 64 })
    await mutateState(current => {
      const next = structuredClone(current)
      const index = next.knowledge.findIndex(item => item.id === entryId)
      if (index < 0) throw new Error(`Knowledge entry ${entryId} was not found.`)
      next.knowledge.splice(index, 1)
      return next
    })
    return { deleted: entryId }
  }

  function searchKnowledge({ query, limit } = {}) {
    const q = trimText(query, 'query', { max: 300 })
    const tokens = q.toLowerCase().split(/[^a-z0-9\u4e00-\u9fa5]+/u).filter(Boolean)
    const scored = state().knowledge
      .map(item => {
        const haystack = [item.title, item.category, item.content, ...(item.keywords || [])].join('\n').toLowerCase()
        let score = 0
        if (haystack.includes(q.toLowerCase())) score += 5
        for (const token of tokens) {
          if (token.length < 2) continue
          if ((item.keywords || []).some(k => String(k).toLowerCase().includes(token))) score += 3
          if (String(item.title).toLowerCase().includes(token)) score += 2
          if (String(item.content).toLowerCase().includes(token)) score += 1
        }
        return { item, score }
      })
      .filter(entry => entry.score > 0)
      .sort((a, b) => b.score - a.score)
    const max = Math.min(Math.max(Number(limit) || 5, 1), 20)
    return {
      results: scored.slice(0, max).map(({ item }) => ({
        id: item.id,
        title: item.title,
        category: item.category,
        keywords: item.keywords || [],
        excerpt: String(item.content || '').slice(0, 200),
      })),
    }
  }

  async function saveSettings(input = {}) {
    const next = {}
    if (input.storeName !== undefined) next.storeName = trimText(input.storeName, 'storeName', { max: 160, required: false })
    if (input.sellerName !== undefined) next.sellerName = trimText(input.sellerName, 'sellerName', { max: 160, required: false })
    if (input.supportEmail !== undefined) next.supportEmail = trimText(input.supportEmail, 'supportEmail', { max: 200, required: false })
    if (input.signature !== undefined) next.signature = trimText(input.signature, 'signature', { max: 400, required: false })
    if (input.handlingDays !== undefined) {
      const days = Number(input.handlingDays)
      if (!Number.isFinite(days) || days < 0 || days > 30) throw new Error('handlingDays must be a number between 0 and 30.')
      next.handlingDays = Math.round(days)
    }
    if (input.returnDays !== undefined) {
      const days = Number(input.returnDays)
      if (!Number.isFinite(days) || days < 0 || days > 120) throw new Error('returnDays must be a number between 0 and 120.')
      next.returnDays = Math.round(days)
    }
    if (input.defaultLanguage !== undefined) {
      if (!['en', 'zh'].includes(input.defaultLanguage)) throw new Error('defaultLanguage must be "en" or "zh".')
      next.defaultLanguage = input.defaultLanguage
    }
    let saved = null
    await mutateState(current => {
      const updated = structuredClone(current)
      updated.settings = { ...updated.settings, ...next }
      saved = updated.settings
      return updated
    })
    return { settings: saved }
  }

  return {
    listConversations,
    getConversation,
    createConversation,
    updateConversation,
    setConversationsStatus,
    addBuyerMessage,
    appendSellerNote,
    generateReplyDraft,
    sendReply,
    replyConversation,
    suggestReply,
    listOrders,
    updateOrder,
    listTemplates,
    saveTemplate,
    deleteTemplate,
    saveKnowledge,
    deleteKnowledge,
    searchKnowledge,
    saveSettings,
  }
}

function buildTools(service) {
  const renderJson = (_args, value) => [{
    type: 'text',
    text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  }]
  const output = { schema: {}, render: renderJson }
  return [
    {
      name: 'kaidun_list_conversations',
      description: 'List buyer-service conversations for the Amazon US FBM store (Kaidun Customer Care). Supports filtering by status, priority, conversation type and free text.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: CASE_STATUSES, description: 'Filter by conversation status.' },
          priority: { type: 'string', enum: PRIORITIES, description: 'Filter by priority.' },
          type: { type: 'string', enum: CASE_TYPES, description: 'Filter by conversation type.' },
          query: { type: 'string', description: 'Free-text search over subject, buyer, order id and messages.' },
          limit: { type: 'integer', description: 'Maximum conversations to return (default 20, max 50).' },
        },
      },
      output,
      async execute(args) {
        return service.listConversations(args || {})
      },
    },
    {
      name: 'kaidun_get_conversation',
      description: 'Read one buyer-service conversation in full, including its message thread, internal seller note and related order (if any).',
      parameters: {
        type: 'object',
        properties: {
          conversationId: { type: 'string', description: 'Conversation id, e.g. CS-1001.' },
        },
        required: ['conversationId'],
      },
      output,
      async execute(args) {
        return service.getConversation(args || {})
      },
    },
    {
      name: 'kaidun_create_conversation',
      description: 'Open a new conversation from the buyer\'s first inquiry message. The subject is generated automatically when omitted; type and priority are inferred from the content when omitted; buyer details are filled from the related order when available. Follow-up buyer messages go through kaidun_add_buyer_message.',
      parameters: {
        type: 'object',
        properties: {
          orderId: { type: 'string', description: 'Related Amazon order id (optional).' },
          buyerName: { type: 'string', description: 'Buyer name (optional when orderId is set).' },
          buyerEmail: { type: 'string', description: 'Buyer email (optional).' },
          subject: { type: 'string', description: 'Short conversation subject (optional; generated automatically from the message when omitted).' },
          message: { type: 'string', description: 'The buyer message text.' },
          sellerNote: { type: 'string', description: 'Optional internal seller note that is sent to the LLM together with the buyer message when drafting a reply.' },
          channel: { type: 'string', enum: CHANNELS, description: 'Where the inquiry came from (default email).' },
          priority: { type: 'string', enum: PRIORITIES, description: 'Override the inferred priority.' },
          type: { type: 'string', enum: CASE_TYPES, description: 'Override the inferred conversation type.' },
        },
        required: ['message'],
      },
      output,
      async execute(args) {
        return service.createConversation(args || {})
      },
    },
    {
      name: 'kaidun_add_buyer_message',
      description: 'Append a new buyer follow-up message to an existing long conversation. Optionally attach an internal seller note for this turn; the seller note is sent to the LLM with that buyer message and is never shown to the buyer.',
      parameters: {
        type: 'object',
        properties: {
          conversationId: { type: 'string', description: 'Conversation id, e.g. CS-1001.' },
          message: { type: 'string', description: 'The buyer follow-up message text.' },
          sellerNote: { type: 'string', description: 'Optional internal seller note for this turn (not visible to the buyer).' },
        },
        required: ['conversationId', 'message'],
      },
      output,
      async execute(args) {
        return service.addBuyerMessage(args || {})
      },
    },
    {
      name: 'kaidun_draft_reply',
      description: 'Draft an English reply for the latest turn of a conversation. Reads the full message history (buyer messages, internal seller notes and earlier seller replies), matches the best reply template, combines order details and knowledge base entries, then lets the default model write the final English draft (falling back to the filled template when the model is unavailable). Returns the draft text plus the template and knowledge entries it used; it does not save the draft. Use kaidun_reply_conversation to record the reply.',
      parameters: {
        type: 'object',
        properties: {
          conversationId: { type: 'string', description: 'Conversation id to draft a reply for.' },
        },
        required: ['conversationId'],
      },
      output,
      async execute(args) {
        return service.suggestReply(args || {})
      },
    },
    {
      name: 'kaidun_reply_conversation',
      description: 'Record a seller reply in a conversation without changing its status. Status is changed manually (pass close=true to close the conversation explicitly). This records the reply in the local workbench only; it does not send an Amazon message.',
      parameters: {
        type: 'object',
        properties: {
          conversationId: { type: 'string', description: 'Conversation id to reply to.' },
          text: { type: 'string', description: 'Reply text recorded in the conversation.' },
          close: { type: 'boolean', description: 'Whether to close the conversation after recording the reply.' },
        },
        required: ['conversationId', 'text'],
      },
      output,
      async execute(args) {
        return service.replyConversation(args || {})
      },
    },
    {
      name: 'kaidun_set_conversations_status',
      description: 'Manually set the status (open, pending, replied, closed) of one or more conversations. Recording messages or replies never changes status automatically.',
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: 'Conversation ids to update.' },
          status: { type: 'string', enum: CASE_STATUSES, description: 'New status to apply to every listed conversation.' },
        },
        required: ['ids', 'status'],
      },
      output,
      async execute(args) {
        return service.setConversationsStatus(args || {})
      },
    },
    {
      name: 'kaidun_list_orders',
      description: 'List FBM orders in the local Kaidun Customer Care store, sorted by ship-by date.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ORDER_STATUSES, description: 'Filter by fulfillment status.' },
          query: { type: 'string', description: 'Free-text search over order id, product, buyer, tracking number and carrier.' },
          limit: { type: 'integer', description: 'Maximum orders to return (default 50).' },
        },
      },
      output,
      async execute(args) {
        return service.listOrders(args || {})
      },
    },
    {
      name: 'kaidun_update_order',
      description: 'Update FBM fulfillment details for an order (carrier, tracking number, fulfillment status, note). Use when the seller ships an order or records a carrier update.',
      parameters: {
        type: 'object',
        properties: {
          orderId: { type: 'string', description: 'Amazon order id.' },
          carrier: { type: 'string', description: 'Carrier name, e.g. USPS, UPS, FedEx.' },
          trackingNumber: { type: 'string', description: 'Tracking number.' },
          fulfillmentStatus: { type: 'string', enum: ORDER_STATUSES, description: 'Order fulfillment status.' },
          note: { type: 'string', description: 'Internal note for the order.' },
        },
        required: ['orderId'],
      },
      output,
      async execute(args) {
        return service.updateOrder(args || {})
      },
    },
    {
      name: 'kaidun_list_templates',
      description: 'List reply templates in the Kaidun Customer Care store, optionally filtered by a search query.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Free-text search over template name, category, subject and body.' },
        },
      },
      output,
      async execute(args) {
        return service.listTemplates(args || {})
      },
    },
    {
      name: 'kaidun_search_knowledge',
      description: 'Search the customer-service knowledge base (Amazon US FBM policies and SOPs) by keywords or a question.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Keywords or a question.' },
          limit: { type: 'integer', description: 'Maximum entries to return (default 5, max 20).' },
        },
        required: ['query'],
      },
      output,
      async execute(args) {
        return service.searchKnowledge(args || {})
      },
    },
  ]
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('Request body is too large.'))
        try { req.destroy() } catch { /* ignore */ }
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim()
        resolve(raw ? JSON.parse(raw) : {})
      } catch {
        reject(new Error('Request body is not valid JSON.'))
      }
    })
    req.on('error', error => reject(error))
  })
}

export function apply(ctx) {
  const dataDir = resolveDataDir(ctx)
  const stateFile = path.join(dataDir, 'state.json')
  const imagesDir = path.join(dataDir, 'images')

  let state = null
  let tail = Promise.resolve()

  const ready = (async () => {
    await fs.mkdir(dataDir, { recursive: true })
    await fs.mkdir(imagesDir, { recursive: true })
    try {
      const raw = await fs.readFile(stateFile, 'utf8')
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || !parsed.settings || (!Array.isArray(parsed.conversations) && !Array.isArray(parsed.cases))) {
        throw new Error('State file has an invalid shape.')
      }
      state = normalizeState(parsed)
      state.meta.dataDir = dataDir
    } catch (error) {
      if (error && error.code !== 'ENOENT') {
        try { await fs.rename(stateFile, `${stateFile}.corrupt-${Date.now()}`) } catch { /* ignore */ }
      }
      const seeded = normalizeState(createSeedState())
      seeded.meta.dataDir = dataDir
      await fs.mkdir(dataDir, { recursive: true })
      const tmp = `${stateFile}.tmp`
      await fs.writeFile(tmp, JSON.stringify(seeded, null, 2), 'utf8')
      await fs.rename(tmp, stateFile)
      state = seeded
    }
  })()

  function currentState() {
    return state
  }

  function mutateState(recipe) {
    const run = tail.then(async () => {
      await ready
      const next = recipe(state)
      next.meta = {
        ...state.meta,
        version: STATE_VERSION,
        dataDir,
        updatedAt: nowIso(),
      }
      const tmp = `${stateFile}.tmp`
      await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf8')
      await fs.rename(tmp, stateFile)
      state = next
      return next
    })
    tail = run.catch(() => {})
    return run
  }

  const service = buildService(currentState, mutateState, {
    generateSubject: generateSubjectFor,
    saveImages: saveConversationImages,
    generateReply: generateReplyFor,
  })

  function getHostService(serviceName) {
    try {
      return typeof ctx.get === 'function' ? ctx.get(serviceName) : undefined
    } catch {
      return undefined
    }
  }

  async function saveConversationImages(inputImages) {
    if (!Array.isArray(inputImages) || inputImages.length === 0) return []
    if (inputImages.length > MAX_IMAGE_COUNT) throw new Error(`Too many images (max ${MAX_IMAGE_COUNT}).`)
    await fs.mkdir(imagesDir, { recursive: true })
    const saved = []
    for (const image of inputImages) {
      const rawType = image && typeof image.mediaType === 'string' ? image.mediaType.toLowerCase().trim() : ''
      const mediaType = rawType === 'image/jpg' ? 'image/jpeg' : rawType
      if (!IMAGE_MEDIA_TYPES.includes(mediaType)) throw new Error(`Unsupported image type: ${rawType || '(missing)'}`)
      if (!image || typeof image.data !== 'string' || image.data.length === 0) throw new Error('Image data is invalid.')
      let bytes
      try { bytes = Buffer.from(image.data, 'base64') } catch { bytes = Buffer.alloc(0) }
      if (!bytes || bytes.length === 0) throw new Error('Image data is invalid.')
      if (bytes.length > MAX_IMAGE_BYTES) throw new Error(`Image is too large (max ${MAX_IMAGE_BYTES / 1024 / 1024} MB).`)
      const ext = mediaType === 'image/png' ? 'png' : mediaType === 'image/jpeg' ? 'jpg' : mediaType === 'image/webp' ? 'webp' : 'gif'
      const id = `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${ext}`
      const safeName = (typeof image.name === 'string' && image.name.trim() ? image.name.trim() : 'buyer-message')
        .replace(/[\\/:*?"<>|\u0000-\u001f]/gu, '_')
        .slice(0, 80)
      await fs.writeFile(path.join(imagesDir, id), bytes)
      saved.push({ id, name: safeName, mediaType })
    }
    return saved
  }

  async function findTextModel() {
    try {
      const defaults = getHostService('agentDefaultModel')
      if (defaults && typeof defaults.currentSelection === 'function') {
        const selection = defaults.currentSelection()
        if (selection && typeof selection.provider === 'string' && typeof selection.model === 'string') {
          return { provider: selection.provider, model: selection.model }
        }
      }
    } catch { /* default model is optional */ }
    const llm = getHostService('llm')
    if (!llm || typeof llm.listProviders !== 'function' || typeof llm.listModels !== 'function') return null
    try {
      for (const provider of llm.listProviders() || []) {
        if (!provider || typeof provider.id !== 'string') continue
        let models = []
        try { models = await llm.listModels(provider.id) } catch { continue }
        const textModel = (models || []).find(model => model && typeof model.id === 'string'
          && (!Array.isArray(model.inputModalities) || model.inputModalities.includes('text')))
        if (textModel) return { provider: provider.id, model: textModel.id }
      }
    } catch { /* provider listing failed */ }
    return null
  }

  async function generateSubjectFor(message, order) {
    const fallback = () => fallbackSubject(message)
    try {
      const llm = getHostService('llm')
      if (!llm || typeof llm.prepareCall !== 'function') return fallback()
      const model = await findTextModel()
      if (!model) return fallback()
      const prepared = await llm.prepareCall({
        provider: model.provider,
        model: model.model,
        temperature: 0.2,
        maxTokens: 120,
      })
      const userText = [
        order && order.id ? `Order: ${order.id}` : '',
        'Buyer message:',
        String(message || '').slice(0, 4000),
        '',
        'Write a short customer-service case subject (at most 60 characters) in the same language as the buyer message. Reply with the subject only, without quotes and without a "Subject:" prefix.',
      ].filter(Boolean).join('\n')
      const stream = prepared.stream({
        ...prepared.config,
        system: 'You are a customer-service assistant for an Amazon US FBM seller. You write concise, specific case subjects.',
        messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
      })
      let text = ''
      for await (const chunk of stream) {
        if (!chunk || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
        else if (chunk.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')) break
      }
      const cleaned = text
        .replace(/^\s*(?:subject|主题)\s*[:：]\s*/iu, '')
        .replace(/[\r\n]+/gu, ' ')
        .replace(/^["'“”‘’]+|["'“”‘’]+$/gu, '')
        .replace(/\s+/gu, ' ')
        .trim()
        .slice(0, 120)
      return cleaned || fallback()
    } catch {
      return fallback()
    }
  }

  async function generateReplyFor({ caseItem, order, base, knowledge, settings, loadImageBytes }) {
    const llm = getHostService('llm')
    if (!llm || typeof llm.prepareCall !== 'function') return null
    const attachments = getHostService('attachments')
    const collectImageRefs = async imageList => {
      const refs = []
      for (const image of Array.isArray(imageList) ? imageList : []) {
        if (!image || typeof image.id !== 'string') continue
        if (refs.length >= MAX_IMAGE_COUNT) break
        try {
          const bytes = typeof loadImageBytes === 'function'
            ? await loadImageBytes(image)
            : await fs.readFile(path.join(imagesDir, image.id))
          if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) continue
          if (!attachments || typeof attachments.saveImage !== 'function') continue
          const ref = await attachments.saveImage({
            data: new Uint8Array(bytes),
            mediaType: image.mediaType || 'image/png',
            name: image.name || image.id,
          })
          refs.push(ref)
        } catch { /* an unreadable screenshot should not block the reply draft */ }
      }
      return refs
    }
    const allMessages = (Array.isArray(caseItem.messages) ? caseItem.messages : [])
      .filter(message => message && typeof message === 'object')
    const windowed = allMessages.slice(-MAX_HISTORY_MESSAGES)
    const formatTime = at => {
      try {
        const date = new Date(at)
        return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 16).replace('T', ' ')
      } catch {
        return ''
      }
    }
    // Chat-style history for the LLM: every buyer turn is a user message and
    // every seller turn is an assistant message, with screenshots attached to
    // the message they belong to. Internal seller notes ride along with their
    // buyer turn and are never sent to the buyer.
    const modelMessages = []
    let imageCount = 0
    let buyerTurn = 0
    for (const message of windowed) {
      const text = String(message.text || '').trim()
      const images = Array.isArray(message.images) ? message.images : []
      const note = message.sellerNote && typeof message.sellerNote === 'object' ? message.sellerNote : null
      const noteText = note && typeof note.text === 'string' ? note.text.trim() : ''
      const noteImages = note && Array.isArray(note.images) ? note.images : []
      if (message.role === 'buyer') {
        buyerTurn += 1
        const parts = [`[Buyer message ${buyerTurn} · ${formatTime(message.at) || 'unknown time'}]`]
        parts.push(text || '(no typed text; rely on the attached screenshot(s))')
        if (images.length > 0) parts.push(`[${images.length} buyer screenshot(s) attached]`)
        if (noteText || noteImages.length > 0) {
          parts.push(`[Internal seller note for this buyer message — use it to guide your reply, never reveal or mention it to the buyer]: ${noteText || '(no text)'}`)
          if (noteImages.length > 0) parts.push(`[${noteImages.length} internal seller-note screenshot(s) attached]`)
        }
        const remaining = Math.max(0, MAX_IMAGE_HISTORY - imageCount)
        const buyerRefs = (await collectImageRefs(images)).slice(0, remaining)
        const noteRefs = (await collectImageRefs(noteImages)).slice(0, Math.max(0, remaining - buyerRefs.length))
        const refs = [...buyerRefs, ...noteRefs]
        imageCount += refs.length
        modelMessages.push({
          role: 'user',
          content: [
            { type: 'text', text: parts.join('\n') },
            ...refs.map(ref => ({ type: 'image', attachment: ref })),
          ],
        })
      } else if (message.role === 'seller') {
        const draftFlag = message.meta && message.meta.draft === true ? ' (draft, not yet sent)' : ''
        modelMessages.push({
          id: `kaidun-history-${message.id || modelMessages.length + 1}`,
          role: 'assistant',
          content: [{ type: 'text', text: `${text || '(no text)'}${draftFlag}` }],
          source: { kind: 'model', provider: '', model: '' },
        })
      }
    }
    const model = imageCount > 0 ? await findVisionModel() : await findTextModel()
    if (!model) return null
    const prepared = await llm.prepareCall({
      provider: model.provider,
      model: model.model,
      temperature: 0.3,
      maxTokens: 900,
    })
    // DSH's request contract requires every historical assistant turn to be a
    // full durable message with an id and a model source; without them the
    // runtime throws before the adapter is even reached.
    for (const entry of modelMessages) {
      if (entry.role === 'assistant') {
        entry.source = { kind: 'model', provider: prepared.config.provider, model: prepared.config.model }
      }
    }
    const lastBuyer = [...windowed].reverse().find(message => message.role === 'buyer')
    const lastBuyerNote = lastBuyer && lastBuyer.sellerNote && typeof lastBuyer.sellerNote === 'object' ? lastBuyer.sellerNote : null
    const lastBuyerNoteText = lastBuyerNote && typeof lastBuyerNote.text === 'string' ? lastBuyerNote.text.trim() : ''
    const orderSummary = order
      ? JSON.stringify({
        id: order.id,
        title: order.title,
        sku: order.sku,
        buyerName: order.buyerName,
        carrier: order.carrier,
        trackingNumber: order.trackingNumber,
        status: order.status,
        shipByDate: order.shipByDate,
        price: order.price,
      })
      : '(no linked order)'
    const knowledgeText = knowledge.length > 0
      ? knowledge.map(item => `- ${item.title} (${item.category || 'general'}): ${String(item.content || '').slice(0, 700)}`).join('\n')
      : '(none)'
    const systemText = [
      'You are Kaidun Support, a customer-service agent for an Amazon US FBM seller. You are inside an ongoing multi-turn conversation with a buyer. Reply as the seller to the buyer\'s latest message, in English.',
      '',
      `Conversation subject: ${caseItem.subject || ''}`,
      `Case type: ${base.caseType}`,
      `Buyer: ${caseItem.buyerName || 'Customer'}${caseItem.buyerEmail ? ` <${caseItem.buyerEmail}>` : ''}`,
      `Order facts (JSON): ${orderSummary}`,
      `Service settings: storeName=${settings.storeName || ''}; sellerName=${settings.sellerName || ''}; signature=${settings.signature || ''}; handlingDays=${settings.handlingDays ?? 2}; returnDays=${settings.returnDays ?? 30}`,
      '',
      'Reply template to use as the structural starting point (keep its concrete facts such as order id, carrier, tracking number, dates and amounts exactly as given):',
      String(base.draft || '').slice(0, 4000),
      '',
      'Relevant knowledge base entries:',
      knowledgeText,
      '',
      'Rules:',
      '- Output only the final reply email body in English: start directly with the greeting (for example "Dear Customer,"), then the body and sign-off. Do not output any "Subject:" line, header, markdown or commentary.',
      '- Continue the conversation naturally from the history above: acknowledge the buyer\'s newest message, do not repeat earlier replies verbatim, and stay consistent with commitments already made.',
      '- Messages wrapped with "[Internal seller note ...]" are private instructions from the seller team: follow them but never reveal or quote them to the buyer.',
      '- Keep the tone concise, warm and professional. Reference the order id and give clear next steps when known.',
      '- Do not invent facts, tracking numbers, dates, discounts or promises that are not supported by the conversation, order, template or knowledge base.',
      '- Never output markdown code fences, commentary, or unresolved placeholders like {{buyerName}}.',
    ].join('\n')
    const instruction = [
      'Write the next seller reply to the buyer\'s latest message above.',
      lastBuyerNoteText ? `Latest internal seller note for this turn (private, guides your reply): ${lastBuyerNoteText}` : '',
      imageCount > 0 ? `Screenshots attached in order on the relevant buyer turns: ${imageCount}. Read their visible text and details together with the conversation.` : '',
    ].filter(Boolean).join('\n')
    const lastEntry = modelMessages[modelMessages.length - 1]
    if (lastEntry && lastEntry.role === 'user') {
      lastEntry.content = [...lastEntry.content, { type: 'text', text: `\n\n${instruction}` }]
    } else {
      modelMessages.push({ role: 'user', content: [{ type: 'text', text: instruction }] })
    }
    let text = ''
    try {
      const stream = prepared.stream({
        ...prepared.config,
        system: systemText,
        messages: modelMessages,
      })
      for await (const chunk of stream) {
        if (!chunk || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
        else if (chunk.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')) break
      }
    } catch (error) {
      // fall back to the template-filled draft, but keep the cause visible in the host log
      console.error('[kaidun-cs] reply model call failed:', error && error.message ? error.message : error)
    }
    const cleaned = String(text || '')
      .replace(/^\s*```[a-zA-Z]*\s*/u, '')
      .replace(/\s*```\s*$/u, '')
      .replace(/\r\n/gu, '\n')
      .replace(/^(?:\s*(?:subject|主题)\s*[:：][^\n]*\n+)+/iu, '')
      .replace(/\n{3,}/gu, '\n\n')
      .trim()
      .slice(0, 6000)
    if (!cleaned) return null
    return { draft: cleaned, model: `${prepared.config.provider}/${prepared.config.model}`, imageCount }
  }

  async function findVisionModel() {
    const llm = getHostService('llm')
    if (!llm || typeof llm.listProviders !== 'function' || typeof llm.listModels !== 'function') return null
    const providerIds = []
    let preferred = null
    try {
      const defaults = getHostService('agentDefaultModel')
      if (defaults && typeof defaults.currentSelection === 'function') {
        const selection = defaults.currentSelection()
        if (selection && typeof selection.provider === 'string' && typeof selection.model === 'string') preferred = selection
      }
    } catch { /* default model is optional */ }
    if (preferred && !providerIds.includes(preferred.provider)) providerIds.push(preferred.provider)
    try {
      for (const provider of llm.listProviders() || []) {
        if (provider && typeof provider.id === 'string' && !providerIds.includes(provider.id)) providerIds.push(provider.id)
      }
    } catch { /* provider listing failed */ }
    for (const providerId of providerIds) {
      let models = []
      try { models = await llm.listModels(providerId) } catch { continue }
      const capable = []
      for (const model of models || []) {
        if (!model || typeof model.id !== 'string') continue
        const modalities = Array.isArray(model.inputModalities) ? model.inputModalities : []
        if (modalities.includes('image')) capable.push(model)
      }
      if (capable.length === 0) continue
      if (preferred && preferred.provider === providerId) {
        const matched = capable.find(model => model.id === preferred.model)
        if (matched) return { provider: providerId, model: matched.id }
      }
      return { provider: providerId, model: capable[0].id }
    }
    return null
  }

  async function recognizeImages(payload) {
    const images = Array.isArray(payload.images) ? payload.images : []
    if (images.length === 0) throw new Error('No images were provided.')
    if (images.length > MAX_IMAGE_COUNT) throw new Error(`Too many images (max ${MAX_IMAGE_COUNT}).`)
    const attachments = getHostService('attachments')
    const llm = getHostService('llm')
    if (!attachments || typeof attachments.saveImage !== 'function') throw new Error('Image recognition is not available in this profile.')
    if (!llm || typeof llm.prepareCall !== 'function') throw new Error('Image recognition is not available in this profile.')

    const refs = []
    for (const image of images) {
      const rawType = image && typeof image.mediaType === 'string' ? image.mediaType.toLowerCase().trim() : ''
      const mediaType = rawType === 'image/jpg' ? 'image/jpeg' : rawType
      if (!IMAGE_MEDIA_TYPES.includes(mediaType)) throw new Error(`Unsupported image type: ${rawType || '(missing)'}`)
      if (!image || typeof image.data !== 'string' || image.data.length === 0) throw new Error('Image data is invalid.')
      let bytes
      try { bytes = Buffer.from(image.data, 'base64') } catch { bytes = Buffer.alloc(0) }
      if (!bytes || bytes.length === 0) throw new Error('Image data is invalid.')
      if (bytes.length > MAX_IMAGE_BYTES) throw new Error(`Image is too large (max ${MAX_IMAGE_BYTES / 1024 / 1024} MB).`)
      const safeName = (typeof image.name === 'string' && image.name.trim() ? image.name.trim() : 'buyer-message')
        .replace(/[\\/:*?"<>|\u0000-\u001f]/gu, '_')
        .slice(0, 80)
      try {
        const ref = await attachments.saveImage({ data: new Uint8Array(bytes), mediaType, name: safeName })
        refs.push(ref)
      } catch (error) {
        throw new Error(`Image recognition failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    const model = await findVisionModel()
    if (!model) throw new Error('No image-capable model is configured.')
    let prepared
    try {
      prepared = await llm.prepareCall({ provider: model.provider, model: model.model, temperature: 0 })
    } catch (error) {
      throw new Error(`Image recognition failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    const content = [
      { type: 'text', text: OCR_USER_PROMPT },
      ...refs.map(ref => ({ type: 'image', attachment: ref })),
    ]
    const request = {
      ...prepared.config,
      system: OCR_SYSTEM_PROMPT,
      messages: [{ role: 'user', content }],
    }
    let text = ''
    try {
      const stream = prepared.stream(request)
      for await (const chunk of stream) {
        if (!chunk || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
          text += chunk.text
        } else if (chunk.type === 'finish') {
          const reason = chunk.reason || {}
          if (reason.kind === 'error' || reason.kind === 'aborted') {
            const failure = reason.failure && reason.failure.message ? reason.failure.message : 'the model call failed'
            throw new Error(`Image recognition failed: ${failure}`)
          }
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.startsWith('Image recognition failed:')) throw error
      throw new Error(`Image recognition failed: ${message}`)
    }
    const output = text.replace(/\r\n/gu, '\n').trim()
    if (!output) throw new Error('No text was recognized from the image.')
    return {
      text: output,
      provider: prepared.config.provider,
      model: prepared.config.model,
      imageCount: refs.length,
    }
  }

  async function classifyInputRole(text, conversation) {
    try {
      const llm = getHostService('llm')
      if (!llm || typeof llm.prepareCall !== 'function' || !text) return 'buyer'
      const model = await findTextModel()
      if (!model) return 'buyer'
      const recent = (Array.isArray(conversation && conversation.messages) ? conversation.messages : []).slice(-8)
      const lines = []
      for (const message of recent) {
        if (!message || typeof message !== 'object') continue
        const body = String(message.text || '').trim().slice(0, 400)
        const note = message.sellerNote && typeof message.sellerNote === 'object' && typeof message.sellerNote.text === 'string'
          ? message.sellerNote.text.trim()
          : ''
        if (message.role === 'buyer') {
          lines.push(`Buyer: ${body || '(screenshot only)'}`)
          if (note) lines.push(`Seller note: ${note.slice(0, 400)}`)
        } else if (message.role === 'seller') {
          lines.push(`Seller reply: ${body.slice(0, 400)}`)
        }
      }
      const prepared = await llm.prepareCall({
        provider: model.provider,
        model: model.model,
        temperature: 0,
        maxTokens: 30,
      })
      const userText = [
        'A customer-service team typed this text into the chat box of the conversation below. Decide whether it is:',
        '- BUYER: a new message written by the customer (the buyer) to the seller; or',
        '- NOTE: an internal note or instruction written by the seller team for the AI assistant (for example what to offer, what the policy is, or how to reply).',
        '',
        `Typed text: ${String(text).slice(0, 2000)}`,
        '',
        'Conversation so far:',
        lines.length > 0 ? lines.join('\n') : '(empty)',
        '',
        'Reply with exactly one word: BUYER or NOTE.',
      ].join('\n')
      const stream = prepared.stream({
        ...prepared.config,
        system: 'You classify a chat input as either a buyer message or an internal seller note for a customer-service AI. Answer with one word only: BUYER or NOTE.',
        messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
      })
      let output = ''
      for await (const chunk of stream) {
        if (!chunk || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') output += chunk.text
        else if (chunk.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')) break
      }
      const upper = output.toUpperCase()
      return /\bNOTE\b/.test(upper) && !/\bBUYER\b/.test(upper) ? 'note' : 'buyer'
    } catch {
      return 'buyer'
    }
  }

  // ---------------------------------------------------------------------------
  // Team mode: the plugin can either keep data in the local JSON store (demo /
  // single user) or work against a self-hosted Kaidun team server. In team
  // mode the host plugin is a thin client of the team server for data, while
  // LLM work (subject generation, reply drafting, screenshot OCR and input
  // classification) still runs through the local DSH model configuration.
  // ---------------------------------------------------------------------------
  const team = createTeamBridge({ dataDir })
  const PLACEHOLDER_SUBJECTS = new Set(['', '新聊天', '新客服', 'New chat'])

  function isPlaceholderSubject(value) {
    return value === undefined || value === null || PLACEHOLDER_SUBJECTS.has(String(value).trim())
  }

  function teamSessionPublic() {
    const auth = team.getAuth()
    if (!auth || !auth.token) return null
    return {
      loggedIn: true,
      serverUrl: auth.serverUrl,
      expiresAt: auth.expiresAt,
      member: auth.member || null,
      team: auth.team || null,
    }
  }

  function withClientMeta(base) {
    return {
      ...base,
      meta: {
        ...(base && base.meta && typeof base.meta === 'object' ? base.meta : {}),
        mode: team.getConfig().mode,
        teamConfig: team.getConfig(),
        session: teamSessionPublic(),
      },
    }
  }

  function localUiState() {
    return withClientMeta(currentState())
  }

  function offlineTeamState(message) {
    const local = state || {}
    return withClientMeta({
      conversations: [],
      orders: [],
      templates: [],
      knowledge: [],
      settings: local.settings || {
        storeName: '',
        sellerName: '',
        supportEmail: '',
        signature: '',
        handlingDays: 2,
        returnDays: 30,
        defaultLanguage: 'zh',
      },
      team: null,
      me: null,
      members: [],
      invites: [],
      meta: { demo: false, teamMode: true, teamError: message || '', serverTime: nowIso() },
    })
  }

  function snapshotToState(snapshot) {
    return withClientMeta({
      conversations: Array.isArray(snapshot.conversations) ? snapshot.conversations : [],
      orders: Array.isArray(snapshot.orders) ? snapshot.orders : [],
      templates: Array.isArray(snapshot.templates) ? snapshot.templates : [],
      knowledge: Array.isArray(snapshot.knowledge) ? snapshot.knowledge : [],
      settings: snapshot.settings || {},
      team: snapshot.team || null,
      me: snapshot.me || null,
      members: Array.isArray(snapshot.members) ? snapshot.members : [],
      invites: Array.isArray(snapshot.invites) ? snapshot.invites : [],
      meta: {
        ...(snapshot.meta && typeof snapshot.meta === 'object' ? snapshot.meta : {}),
        demo: false,
        teamMode: true,
        teamError: '',
        serverTime: nowIso(),
      },
    })
  }

  async function getUiState() {
    await ready
    await team.ready
    if (team.getConfig().mode !== 'team') return localUiState()
    const auth = team.getAuth()
    if (!auth || !auth.token) return offlineTeamState('')
    try {
      const snapshot = await team.request('GET', '/snapshot')
      return snapshotToState(snapshot)
    } catch (error) {
      if (error && error.status === 401) {
        await team.saveAuth(null)
        return offlineTeamState('团队登录已过期，请重新登录。')
      }
      return offlineTeamState(error instanceof Error ? error.message : String(error))
    }
  }

  async function teamRequest(method, subPath, body) {
    await team.ready
    if (team.getConfig().mode !== 'team') throw new Error('当前是本机模式，请先在设置中切换为团队协作模式。')
    const auth = team.getAuth()
    if (!auth || !auth.token) throw new Error('请先在设置中登录团队账号。')
    try {
      return await team.request(method, subPath, body)
    } catch (error) {
      if (error && error.status === 401) {
        await team.saveAuth(null)
        throw new Error('团队登录已过期，请重新登录。')
      }
      throw error
    }
  }

  async function teamStatusPayload() {
    await team.ready
    await ready
    const config = team.getConfig()
    const local = state || {}
    return {
      config,
      session: teamSessionPublic(),
      localCounts: {
        conversations: Array.isArray(local.conversations) ? local.conversations.length : 0,
        orders: Array.isArray(local.orders) ? local.orders.length : 0,
        templates: Array.isArray(local.templates) ? local.templates.length : 0,
        knowledge: Array.isArray(local.knowledge) ? local.knowledge.length : 0,
      },
    }
  }

  async function teamLoadImage(image) {
    if (!image || typeof image.id !== 'string' || !image.id) throw new Error('Image is not available.')
    return team.requestBinary(`/attachments/${encodeURIComponent(image.id)}`)
  }

  async function remoteGenerateSubject(message, orderId) {
    try {
      const result = await teamRequest('GET', '/orders')
      const orders = Array.isArray(result.orders) ? result.orders : []
      const order = orderId ? orders.find(item => item.id === orderId) || null : null
      const generated = await generateSubjectFor(message, order)
      return String(generated || '').trim()
    } catch {
      return ''
    }
  }

  function snapshotState(snapshot) {
    return {
      conversations: Array.isArray(snapshot.conversations) ? snapshot.conversations : [],
      orders: Array.isArray(snapshot.orders) ? snapshot.orders : [],
      templates: Array.isArray(snapshot.templates) ? snapshot.templates : [],
      knowledge: Array.isArray(snapshot.knowledge) ? snapshot.knowledge : [],
      settings: snapshot.settings || {},
    }
  }

  async function computeTeamReply(caseItem, stateSnapshot, order) {
    const base = buildReplyDraft(stateSnapshot, caseItem, order)
    try {
      const knowledge = (stateSnapshot.knowledge || []).filter(item => base.matchedKnowledge.some(entry => entry.id === item.id))
      const refined = await generateReplyFor({
        caseItem,
        order,
        base,
        knowledge,
        settings: stateSnapshot.settings || {},
        loadImageBytes: teamLoadImage,
      })
      if (refined && typeof refined.draft === 'string' && refined.draft.trim()) {
        return { ...base, draft: refined.draft.trim(), generatedByModel: true, model: refined.model || null, imageCount: refined.imageCount || 0 }
      }
    } catch { /* fall back to the template-filled draft */ }
    return { ...base, generatedByModel: false, model: null, imageCount: 0 }
  }

  async function remoteSuggestFor(conversationId, { regenerate = false, persist = true } = {}) {
    const id = trimText(conversationId, 'conversationId', { max: 64 })
    const snapshot = await teamRequest('GET', '/snapshot')
    const stateSnapshot = snapshotState(snapshot)
    const caseItem = stateSnapshot.conversations.find(item => item && item.id === id)
    if (!caseItem) throw new Error(`Conversation ${id} was not found.`)
    const order = caseItem.orderId ? stateSnapshot.orders.find(o => o.id === caseItem.orderId) || null : null
    const messages = Array.isArray(caseItem.messages) ? caseItem.messages : []
    const last = messages[messages.length - 1]
    const lastIsAiReply = last && last.role === 'seller' && last.meta
      && (last.meta.draft === true || last.meta.source === 'ai' || last.meta.source === 'template')
    const replaceTarget = regenerate && lastIsAiReply ? last : null
    const contextItem = replaceTarget ? { ...caseItem, messages: messages.slice(0, -1) } : caseItem
    const reply = await computeTeamReply(contextItem, stateSnapshot, order)
    if (!persist) return { reply }
    const body = {
      text: reply.draft,
      ...(replaceTarget ? { messageId: replaceTarget.id } : {}),
      meta: {
        source: reply.generatedByModel ? 'ai' : 'template',
        generatedByModel: Boolean(reply.generatedByModel),
        model: reply.model || null,
        template: reply.template || null,
        knowledge: Array.isArray(reply.matchedKnowledge) ? reply.matchedKnowledge : [],
        imageCount: reply.imageCount || 0,
      },
    }
    const result = await teamRequest('POST', `/conversations/${encodeURIComponent(id)}/reply`, body)
    return { conversation: result.conversation, message: result.message, reply }
  }

  const remoteService = {
    async listConversations({ status, priority, type, query, limit, assignee, sort } = {}) {
      const params = new URLSearchParams()
      if (status) params.set('status', String(status))
      if (priority) params.set('priority', String(priority))
      if (type) params.set('type', String(type))
      if (query) params.set('q', String(query))
      if (limit) params.set('limit', String(limit))
      if (assignee) params.set('assignee', String(assignee))
      if (sort === 'updated') params.set('sort', 'updated')
      const qs = params.toString()
      return teamRequest('GET', `/conversations${qs ? `?${qs}` : ''}`)
    },
    async getConversation({ conversationId } = {}) {
      const id = trimText(conversationId, 'conversationId', { max: 64 })
      const result = await teamRequest('GET', `/conversations/${encodeURIComponent(id)}`)
      return { conversation: result.conversation, order: result.order || null }
    },
    async createConversation(input = {}) {
      const body = { ...input }
      delete body.conversationId
      if (isPlaceholderSubject(body.subject)) {
        if (typeof body.message === 'string' && body.message.trim()) {
          const generated = await remoteGenerateSubject(body.message, body.orderId)
          if (generated) body.subject = generated
          else delete body.subject
        } else {
          delete body.subject
        }
      }
      const result = await teamRequest('POST', '/conversations', body)
      return { conversation: result.conversation, order: result.order || null }
    },
    async updateConversation(input = {}) {
      const { conversationId, ...rest } = input
      const id = trimText(conversationId, 'conversationId', { max: 64 })
      const result = await teamRequest('PATCH', `/conversations/${encodeURIComponent(id)}`, rest)
      return { conversation: result.conversation || result }
    },
    async setConversationsStatus(input = {}) {
      return teamRequest('POST', '/conversations/batch-status', { ids: input.ids, status: input.status })
    },
    async addBuyerMessage(input = {}) {
      const { conversationId, ...rest } = input
      const id = trimText(conversationId, 'conversationId', { max: 64 })
      const body = { ...rest }
      if (typeof body.message === 'string' && body.message.trim() && isPlaceholderSubject(body.subject)) {
        try {
          const current = await teamRequest('GET', `/conversations/${encodeURIComponent(id)}`)
          const convo = current.conversation || {}
          if (isPlaceholderSubject(convo.subject)) {
            const generated = await remoteGenerateSubject(body.message, convo.orderId || '')
            if (generated) body.subject = generated
          }
        } catch { /* subject generation is best-effort */ }
      }
      const result = await teamRequest('POST', `/conversations/${encodeURIComponent(id)}/messages`, body)
      return { conversation: result.conversation, message: result.message }
    },
    async appendSellerNote(input = {}) {
      const { conversationId, ...rest } = input
      const id = trimText(conversationId, 'conversationId', { max: 64 })
      const note = rest.note !== undefined ? rest.note : rest.message !== undefined ? rest.message : rest.text
      const result = await teamRequest('POST', `/conversations/${encodeURIComponent(id)}/notes`, { note, images: rest.images })
      return { conversation: result.conversation, message: result.message }
    },
    async sendReply(input = {}) {
      const { conversationId, close, ...rest } = input
      const id = trimText(conversationId, 'conversationId', { max: 64 })
      const result = await teamRequest('POST', `/conversations/${encodeURIComponent(id)}/reply`, rest)
      let conversation = result.conversation
      if (close === true) {
        const updated = await teamRequest('PATCH', `/conversations/${encodeURIComponent(id)}`, { status: 'closed' })
        conversation = updated.conversation || conversation
      }
      return { conversation, message: result.message }
    },
    async replyConversation(input = {}) {
      return this.sendReply(input)
    },
    async suggestReply({ conversationId } = {}) {
      const result = await remoteSuggestFor(conversationId, { regenerate: false, persist: false })
      return result.reply
    },
    async generateReplyDraft(input = {}) {
      const id = trimText(input.conversationId, 'conversationId', { max: 64 })
      return remoteSuggestFor(id, { regenerate: input.regenerate === true, persist: true })
    },
    async listOrders({ status, query, limit } = {}) {
      const result = await teamRequest('GET', '/orders')
      let items = Array.isArray(result.orders) ? [...result.orders] : []
      if (status) items = items.filter(o => o.status === status)
      if (query) {
        const q = String(query).trim().toLowerCase()
        if (q) items = items.filter(o => [o.id, o.title, o.sku, o.buyerName, o.trackingNumber, o.carrier].join('\n').toLowerCase().includes(q))
      }
      items.sort((a, b) => String(a.shipByDate).localeCompare(String(b.shipByDate)))
      const max = Math.min(Math.max(Number(limit) || 50, 1), 100)
      return { total: items.length, orders: items.slice(0, max) }
    },
    async updateOrder(input = {}) {
      const { orderId, ...rest } = input
      const id = trimText(orderId, 'orderId', { max: 64 })
      const result = await teamRequest('PATCH', `/orders/${encodeURIComponent(id)}`, rest)
      return { order: result.order }
    },
    async listTemplates({ query } = {}) {
      const result = await teamRequest('GET', '/templates')
      let items = Array.isArray(result.templates) ? [...result.templates] : []
      if (query) {
        const q = String(query).trim().toLowerCase()
        if (q) items = items.filter(tpl => [tpl.id, tpl.name, tpl.category, tpl.subject, tpl.body].join('\n').toLowerCase().includes(q))
      }
      return { total: items.length, templates: items }
    },
    async saveTemplate(input = {}) {
      const id = input && typeof input.id === 'string' ? input.id.trim() : ''
      const payload = { ...input }
      delete payload.id
      const result = id
        ? await teamRequest('PATCH', `/templates/${encodeURIComponent(id)}`, payload)
        : await teamRequest('POST', '/templates', payload)
      return { template: result.template }
    },
    async deleteTemplate({ id } = {}) {
      return teamRequest('DELETE', `/templates/${encodeURIComponent(String(id || ''))}`)
    },
    async saveKnowledge(input = {}) {
      const id = input && typeof input.id === 'string' ? input.id.trim() : ''
      const payload = { ...input }
      delete payload.id
      const result = id
        ? await teamRequest('PATCH', `/knowledge/${encodeURIComponent(id)}`, payload)
        : await teamRequest('POST', '/knowledge', payload)
      return { entry: result.entry }
    },
    async deleteKnowledge({ id } = {}) {
      return teamRequest('DELETE', `/knowledge/${encodeURIComponent(String(id || ''))}`)
    },
    async searchKnowledge({ query, limit } = {}) {
      const params = new URLSearchParams()
      params.set('q', String(query || ''))
      if (limit) params.set('limit', String(limit))
      return teamRequest('GET', `/knowledge/search?${params.toString()}`)
    },
    async saveSettings(input = {}) {
      const result = await teamRequest('PUT', '/settings', input)
      return { settings: result.settings }
    },
  }

  const activeService = new Proxy({}, {
    get(_target, prop) {
      const source = team.getConfig().mode === 'team' ? remoteService : service
      const value = source[prop]
      return typeof value === 'function' ? value.bind(source) : value
    },
  })

  const actions = {
    'state.get': async () => {
      await ready
      return getUiState()
    },
    'settings.save': async payload => { await ready; return (await activeService.saveSettings(payload || {})).settings },
    'conversation.create': async payload => {
      await ready
      const input = payload && typeof payload === 'object' ? { ...payload } : {}
      const hasText = typeof input.message === 'string' && input.message.trim().length > 0
      const hasImages = Array.isArray(input.images) && input.images.length > 0
      if (!hasText && hasImages) {
        const recognized = await recognizeImages({ images: input.images })
        input.message = recognized.text
      }
      return (await activeService.createConversation(input)).conversation
    },
    'conversation.update': async payload => { await ready; return (await activeService.updateConversation(payload || {})).conversation },
    'conversations.setStatus': async payload => { await ready; return activeService.setConversationsStatus(payload || {}) },
    'conversation.addMessage': async payload => {
      await ready
      const input = payload && typeof payload === 'object' ? { ...payload } : {}
      const hasText = typeof input.message === 'string' && input.message.trim().length > 0
      const hasImages = Array.isArray(input.images) && input.images.length > 0
      if (!hasText && hasImages) {
        const recognized = await recognizeImages({ images: input.images })
        input.message = recognized.text
      }
      return activeService.addBuyerMessage(input)
    },
    'conversation.reply': async payload => { await ready; return (await activeService.replyConversation(payload || {})).conversation },
    'conversation.sendReply': async payload => { await ready; return activeService.sendReply(payload || {}) },
    'assistant.reply': async payload => { await ready; return activeService.generateReplyDraft(payload || {}) },
    'assistant.suggest': async payload => { await ready; return activeService.suggestReply(payload || {}) },
    'assistant.respond': async payload => {
      await ready
      const input = payload && typeof payload === 'object' ? { ...payload } : {}
      const conversationId = trimText(input.conversationId, 'conversationId', { max: 64 })
      const snapshot = (await activeService.getConversation({ conversationId })).conversation
      const rawText = input.message !== undefined ? input.message : input.text
      let text = trimText(rawText, 'message', { max: 8000, required: false })
      const images = Array.isArray(input.images) ? input.images : []
      if (!text && images.length > 0) {
        const recognized = await recognizeImages({ images })
        text = recognized.text
      }
      if (!text && images.length === 0) throw new Error('message is required.')
      const role = await classifyInputRole(text, snapshot)
      let added = null
      let result = null
      if (role === 'note') {
        added = await activeService.appendSellerNote({ conversationId, note: text, images })
        result = await activeService.generateReplyDraft({ conversationId, regenerate: true })
      } else {
        added = await activeService.addBuyerMessage({ conversationId, message: text, images })
        result = await activeService.generateReplyDraft({ conversationId })
      }
      return {
        conversation: result.conversation,
        input: { role, text },
        message: added.message,
        reply: result.reply,
        replyMessage: result.message,
      }
    },
    'image.recognize': async payload => { await ready; return recognizeImages(payload || {}) },
    'order.update': async payload => { await ready; return (await activeService.updateOrder(payload || {})).order },
    'template.save': async payload => { await ready; return (await activeService.saveTemplate(payload || {})).template },
    'template.delete': async payload => { await ready; return activeService.deleteTemplate(payload || {}) },
    'knowledge.save': async payload => { await ready; return (await activeService.saveKnowledge(payload || {})).entry },
    'knowledge.delete': async payload => { await ready; return activeService.deleteKnowledge(payload || {}) },
    'conversation.assign': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      const id = trimText(input.conversationId, 'conversationId', { max: 64 })
      const body = {}
      if (input.assigneeId !== undefined) body.assigneeId = input.assigneeId
      if (input.version !== undefined) body.version = input.version
      const result = await teamRequest('POST', `/conversations/${encodeURIComponent(id)}/assign`, body)
      return result.conversation || result
    },
    'conversation.markRead': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      const id = trimText(input.conversationId, 'conversationId', { max: 64 })
      const body = {}
      if (input.upToSeq !== undefined) body.upToSeq = input.upToSeq
      return teamRequest('POST', `/conversations/${encodeURIComponent(id)}/read`, body)
    },
    'team.status': async () => teamStatusPayload(),
    'team.configure': async payload => {
      await team.ready
      const input = payload && typeof payload === 'object' ? payload : {}
      const current = team.getConfig()
      const nextMode = input.mode !== undefined ? input.mode : current.mode
      if (!['local', 'team'].includes(nextMode)) throw new Error('mode must be "local" or "team".')
      const nextUrl = input.serverUrl !== undefined
        ? team.normalizeServerUrl(input.serverUrl)
        : (current.serverUrl || team.getAuth()?.serverUrl || '')
      if (nextMode === 'team' && !nextUrl) throw new Error('请先填写团队服务器地址。')
      await team.updateConfig({ mode: nextMode, serverUrl: nextUrl })
      return teamStatusPayload()
    },
    'team.login': async payload => {
      await team.ready
      const input = payload && typeof payload === 'object' ? payload : {}
      const serverUrl = team.normalizeServerUrl(input.serverUrl || team.getConfig().serverUrl || team.getAuth()?.serverUrl || '')
      if (!serverUrl) throw new Error('请先填写团队服务器地址。')
      const login = String(input.login || '').trim()
      const password = String(input.password || '')
      if (!login || !password) throw new Error('请输入登录名和密码。')
      const result = await team.request('POST', '/auth/login', { login, password }, { token: '', serverUrl })
      await team.registerSession(result, serverUrl)
      await team.updateConfig({ mode: 'team', serverUrl })
      return teamStatusPayload()
    },
    'team.bootstrap': async payload => {
      await team.ready
      const input = payload && typeof payload === 'object' ? payload : {}
      const serverUrl = team.normalizeServerUrl(input.serverUrl || team.getConfig().serverUrl || team.getAuth()?.serverUrl || '')
      if (!serverUrl) throw new Error('请先填写团队服务器地址。')
      const body = {
        token: String(input.token || '').trim(),
        teamName: String(input.teamName || '').trim() || undefined,
        name: String(input.name || '').trim(),
        login: String(input.login || '').trim(),
        password: String(input.password || ''),
      }
      if (!body.token) throw new Error('请输入初始化令牌（bootstrap token）。')
      if (!body.name || !body.login || !body.password) throw new Error('请填写管理员姓名、登录名和密码。')
      const result = await team.request('POST', '/auth/bootstrap', body, { token: '', serverUrl })
      await team.registerSession(result, serverUrl)
      await team.updateConfig({ mode: 'team', serverUrl })
      return teamStatusPayload()
    },
    'team.acceptInvite': async payload => {
      await team.ready
      const input = payload && typeof payload === 'object' ? payload : {}
      const serverUrl = team.normalizeServerUrl(input.serverUrl || team.getConfig().serverUrl || team.getAuth()?.serverUrl || '')
      if (!serverUrl) throw new Error('请先填写团队服务器地址。')
      const body = {
        code: String(input.code || '').trim(),
        name: String(input.name || '').trim(),
        login: String(input.login || '').trim(),
        password: String(input.password || ''),
      }
      if (!body.code) throw new Error('请输入邀请码。')
      if (!body.name || !body.login || !body.password) throw new Error('请填写姓名、登录名和密码。')
      const result = await team.request('POST', '/auth/invites/accept', body, { token: '', serverUrl })
      await team.registerSession(result, serverUrl)
      await team.updateConfig({ mode: 'team', serverUrl })
      return teamStatusPayload()
    },
    'team.logout': async () => {
      await team.ready
      const auth = team.getAuth()
      if (auth && auth.token) {
        try {
          await team.request('POST', '/auth/logout', undefined, {
            token: auth.token,
            serverUrl: auth.serverUrl || team.getConfig().serverUrl,
          })
        } catch { /* clearing the local session is what matters */ }
      }
      await team.saveAuth(null)
      return teamStatusPayload()
    },
    'team.invite.create': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      return teamRequest('POST', '/invites', {
        role: input.role === 'admin' ? 'admin' : 'agent',
        expiresInHours: Number(input.expiresInHours) || 72,
      })
    },
    'team.invite.delete': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      return teamRequest('DELETE', `/invites/${encodeURIComponent(String(input.id || ''))}`)
    },
    'team.member.create': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      return teamRequest('POST', '/members', {
        name: String(input.name || '').trim(),
        login: String(input.login || '').trim(),
        password: String(input.password || ''),
        role: input.role === 'admin' ? 'admin' : 'agent',
      })
    },
    'team.member.update': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      const id = String(input.memberId || input.id || '').trim()
      if (!id) throw new Error('memberId is required.')
      const body = {}
      for (const key of ['name', 'role', 'status', 'password']) {
        if (input[key] !== undefined) body[key] = input[key]
      }
      return teamRequest('PATCH', `/members/${encodeURIComponent(id)}`, body)
    },
    'team.member.disable': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      const id = String(input.memberId || input.id || '').trim()
      if (!id) throw new Error('memberId is required.')
      return teamRequest('POST', `/members/${encodeURIComponent(id)}/disable`, {})
    },
    'team.member.resetPassword': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      const id = String(input.memberId || input.id || '').trim()
      const password = String(input.password || '')
      if (!id) throw new Error('memberId is required.')
      if (!password) throw new Error('请输入新密码。')
      return teamRequest('POST', `/members/${encodeURIComponent(id)}/reset-password`, { password })
    },
    'team.rename': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      const name = String(input.name || '').trim()
      if (!name) throw new Error('请输入团队名称。')
      return teamRequest('PUT', '/team', { name })
    },
    'team.activity': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      const params = new URLSearchParams()
      if (input.limit) params.set('limit', String(input.limit))
      if (input.actor) params.set('actor', String(input.actor))
      if (input.type) params.set('type', String(input.type))
      if (input.before) params.set('before', String(input.before))
      const qs = params.toString()
      return teamRequest('GET', `/activity${qs ? `?${qs}` : ''}`)
    },
    'team.reviewTemplate': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      const id = String(input.id || '').trim()
      const action = input.action === 'reject' ? 'reject' : 'approve'
      if (!id) throw new Error('id is required.')
      return teamRequest('POST', `/templates/${encodeURIComponent(id)}/${action}`, { note: String(input.note || '') })
    },
    'team.reviewKnowledge': async payload => {
      const input = payload && typeof payload === 'object' ? payload : {}
      const id = String(input.id || '').trim()
      const action = input.action === 'reject' ? 'reject' : 'approve'
      if (!id) throw new Error('id is required.')
      return teamRequest('POST', `/knowledge/${encodeURIComponent(id)}/${action}`, { note: String(input.note || '') })
    },
    'team.importLocal': async payload => {
      await ready
      await team.ready
      if (team.getConfig().mode !== 'team') throw new Error('当前是本机模式，请先在设置中切换为团队协作模式。')
      const current = currentState()
      const attachments = []
      const seen = new Set()
      const collect = list => {
        for (const image of Array.isArray(list) ? list : []) {
          if (image && typeof image.id === 'string' && !seen.has(image.id)) {
            seen.add(image.id)
            attachments.push(image)
          }
        }
      }
      for (const convo of current.conversations || []) {
        for (const message of convo.messages || []) {
          if (!message) continue
          collect(message.images)
          if (message.sellerNote) collect(message.sellerNote.images)
        }
      }
      const importAttachments = []
      for (const image of attachments) {
        try {
          const bytes = await fs.readFile(path.join(imagesDir, image.id))
          importAttachments.push({
            id: image.id,
            name: image.name || image.id,
            mediaType: image.mediaType || 'image/png',
            data: bytes.toString('base64'),
          })
        } catch { /* skip missing local image files */ }
      }
      const importState = {
        conversations: current.conversations || [],
        orders: current.orders || [],
        templates: (current.templates || []).map(tpl => ({
          id: tpl.id,
          key: tpl.key,
          name: tpl.name,
          category: tpl.category,
          subject: tpl.subject,
          body: tpl.body,
        })),
        knowledge: (current.knowledge || []).map(entry => ({
          id: entry.id,
          title: entry.title,
          category: entry.category,
          content: entry.content,
          keywords: Array.isArray(entry.keywords) ? entry.keywords : [],
        })),
        settings: current.settings || {},
        attachments: importAttachments,
      }
      return teamRequest('POST', '/import', { state: importState, force: payload && payload.force === true })
    },
  }

  async function handleRequest(req, res) {
    try {
      await ready
      const url = new URL(req.url || '/', 'http://localhost')
      const pathname = url.pathname.replace(/\/+$/u, '') || '/'
      const method = String(req.method || 'GET').toUpperCase()

      if (pathname.startsWith(`${API_PREFIX}/image/`) && method === 'GET') {
        const id = decodeURIComponent(pathname.slice(`${API_PREFIX}/image/`.length))
        if (!/^[A-Za-z0-9._-]+$/u.test(id) || id.includes('..')) {
          sendJson(res, 400, { ok: false, error: 'Invalid image id.' })
          return
        }
        const ext = id.split('.').pop().toLowerCase()
        const contentType = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'application/octet-stream'
        try {
          const bytes = await fs.readFile(path.join(imagesDir, id))
          res.writeHead(200, {
            'content-type': contentType,
            'content-length': bytes.length,
            'cache-control': 'private, max-age=31536000, immutable',
            'x-content-type-options': 'nosniff',
          })
          res.end(bytes)
        } catch (localError) {
          if (team.getConfig().mode === 'team' && id.startsWith('att-')) {
            try {
              const bytes = await teamLoadImage({ id })
              res.writeHead(200, {
                'content-type': contentType,
                'content-length': bytes.length,
                'cache-control': 'private, max-age=3600',
                'x-content-type-options': 'nosniff',
              })
              res.end(bytes)
              return
            } catch (remoteError) {
              sendJson(res, 404, { ok: false, error: remoteError instanceof Error ? remoteError.message : 'Image not found.' })
              return
            }
          }
          sendJson(res, 404, { ok: false, error: 'Image not found.' })
        }
        return
      }
      if (pathname === `${API_PREFIX}/state` && method === 'GET') {
        sendJson(res, 200, { ok: true, data: await getUiState() })
        return
      }
      if (pathname === `${API_PREFIX}/action` && method === 'POST') {
        const body = await readJsonBody(req)
        const action = body && typeof body.action === 'string' ? body.action : ''
        const handler = Object.prototype.hasOwnProperty.call(actions, action) ? actions[action] : undefined
        if (!handler) {
          sendJson(res, 404, { ok: false, error: `Unknown action: ${action || '(empty)'}` })
          return
        }
        const result = await handler(body.payload && typeof body.payload === 'object' ? body.payload : {})
        if (action === 'assistant.suggest' || action === 'image.recognize') {
          sendJson(res, 200, { ok: true, data: result })
        } else {
          sendJson(res, 200, { ok: true, data: await getUiState(), result })
        }
        return
      }
      sendJson(res, 404, { ok: false, error: 'Not found.' })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      sendJson(res, 400, { ok: false, error: message })
    }
  }

  try {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['webServer'], (webCtx) => {
        webCtx.effect(() => {
          const dispose = webCtx.webServer.register({
            kind: 'prefix',
            path: API_PREFIX,
            handler: handleRequest,
          })
          return () => {
            if (typeof dispose === 'function') dispose()
          }
        }, 'kaidun-cs: api routes')
      })
    }
  } catch (error) {
    try { ctx.logger?.debug?.(`[kaidun-cs] api routes skipped: ${error instanceof Error ? error.message : String(error)}`) } catch { /* ignore */ }
  }

  try {
    const tools = buildTools(activeService)
    const registerAll = () => tools.map(tool => ctx.tools.register(tool))
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => {
        const disposers = registerAll()
        return () => {
          for (const dispose of disposers) {
            try { if (typeof dispose === 'function') dispose() } catch { /* ignore */ }
          }
        }
      }, 'kaidun-cs: tools')
    } else {
      registerAll()
    }
  } catch (error) {
    try { ctx.logger?.debug?.(`[kaidun-cs] tool registration skipped: ${error instanceof Error ? error.message : String(error)}`) } catch { /* ignore */ }
  }
}

export default { name, inject, apply }
