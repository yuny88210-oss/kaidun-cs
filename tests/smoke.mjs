// Smoke test for the Kaidun Customer Care host half:
// registers the plugin on a fake Cordis context, exposes the HTTP API through a local server,
// and exercises both the API actions and the agent tools against an isolated data directory.
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'

const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kaidun-cs-test-'))
process.env.KAIDUN_CS_DATA_DIR = dataDir

const { apply } = await import('../index.js')

const tools = new Map()
let route = null

const savedImages = []
const llmRequests = []
const services = {
  attachments: {
    async saveImage(input) {
      const ref = {
        attachmentId: `att-${savedImages.length + 1}`,
        mediaType: input.mediaType,
        bytes: input.data.length,
        width: 1,
        height: 1,
        name: input.name,
      }
      savedImages.push({ mediaType: input.mediaType, name: input.name, bytes: input.data.length })
      return ref
    },
  },
  llm: {
    listProviders() {
      return [{ id: 'deepseek-account' }, { id: 'modlens-deepseek-account' }]
    },
    async listModels(provider) {
      if (provider === 'modlens-deepseek-account') return [{ id: 'deepseek-v4-pro', inputModalities: ['text', 'image'] }]
      return [{ id: 'deepseek-flash', inputModalities: ['text'] }]
    },
    async prepareCall(config) {
      const resolvedConfig = {
        provider: config.provider,
        model: config.model,
        reasoningEffort: 'high',
        maxTokens: config.maxTokens ?? 8192,
        ...(config.temperature === undefined ? {} : { temperature: config.temperature }),
      }
      return {
        config: resolvedConfig,
        stream(options) {
          for (const key of ['provider', 'model', 'reasoningEffort', 'temperature', 'maxTokens']) {
            if (options[key] !== resolvedConfig[key]) {
              throw new Error('prepared LLM call config changed before adapter dispatch')
            }
          }
          for (const message of options.messages || []) {
            if (message.role !== 'assistant') continue
            if (typeof message.id !== 'string' || !message.id || !message.source
              || message.source.kind !== 'model' || typeof message.source.provider !== 'string') {
              throw new Error('TypeError: Cannot read properties of undefined (reading \'replayState\')')
            }
          }
          llmRequests.push(options)
          const prompt = JSON.stringify({ system: options.system || '', messages: options.messages || [] })
          const isReply = prompt.includes('Kaidun Support, a customer-service agent')
          const isClassify = prompt.includes('Answer with one word only: BUYER or NOTE')
          const text = isReply
            ? `Subject: Re: Your order\n\nDear Customer,\n\nThank you for your patience. We are arranging ${prompt.includes('free replacement') ? 'a free replacement' : prompt.includes('full refund') ? 'a full refund' : 'a resolution'} for you now.\n\nWarm regards,\nKaidun Support`
            : isClassify
              ? (prompt.includes('客服说明') || prompt.includes('内部') ? 'NOTE' : 'BUYER')
              : 'Hello, your package is late.'
          return (async function* () {
            yield { type: 'text-delta', text }
            yield { type: 'finish', reason: { kind: 'stop' } }
          })()
        },
      }
    },
  },
  agentDefaultModel: {
    currentSelection() {
      return { provider: 'deepseek-account', model: 'deepseek-flash' }
    },
  },
}

const ctx = {
  tools: {
    register(tool) {
      tools.set(tool.name, tool)
      return () => tools.delete(tool.name)
    },
  },
  effect(fn) {
    fn()
  },
  inject(_names, callback) {
    callback({
      webServer: {
        register(registered) {
          route = registered
          return () => { route = null }
        },
      },
      effect(fn) {
        fn()
      },
    })
  },
  get(name) {
    return services[name]
  },
  logger: { debug() {}, info() {}, warn() {} },
}

apply(ctx, {})

const server = http.createServer((req, res) => {
  if (!route) {
    res.writeHead(503)
    res.end('route not registered')
    return
  }
  route.handler(req, res)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const base = `http://127.0.0.1:${port}${route.path}`

async function getState() {
  const response = await fetch(`${base}/state`)
  const json = await response.json()
  assert.equal(response.status, 200)
  assert.equal(json.ok, true)
  return json.data
}

async function action(name, payload) {
  const response = await fetch(`${base}/action`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: name, payload }),
  })
  const json = await response.json()
  return { status: response.status, json }
}

let passed = 0
function check(label, condition) {
  assert.ok(condition, label)
  passed += 1
  console.log(`ok ${passed} - ${label}`)
}

// ---- initial state ----
const state = await getState()
check('seeded 5 cases', state.conversations.length === 5)
check('seeded 5 orders', state.orders.length === 5)
check('seeded 6 templates', state.templates.length === 6)
check('seeded 6 knowledge entries', state.knowledge.length === 6)
check('meta records dataDir', state.meta.dataDir === dataDir)
check('route path registered', route.kind === 'prefix' && route.path === '/plugins/kaidun-cs')
check('11 agent tools registered', tools.size === 11)

// ---- create case with auto classification ----
const created = await action('conversation.create', {
  message: 'The filter arrived damaged and cracked. I would like a replacement.',
  subject: 'Damaged filter',
  channel: 'amazon',
})
check('case.create returns state + result', created.status === 200 && created.json.ok === true)
const newCaseId = created.json.result.id
check('new case id is CS-1006', newCaseId === 'CS-1006')
check('auto type is damaged', created.json.result.type === 'damaged')
check('auto priority is high', created.json.result.priority === 'high')
check('case persisted into state', created.json.data.conversations.length === 6)

// ---- suggestion uses template + knowledge ----
const suggested = await action('assistant.suggest', { conversationId: newCaseId })
check('assistant.suggest status 200', suggested.status === 200 && suggested.json.ok === true)
check('suggestion includes draft template body', suggested.json.data.draft.includes('free replacement'))
check('suggestion uses damaged template', suggested.json.data.template && suggested.json.data.template.key === 'damaged-replacement')
check('suggestion matches knowledge', suggested.json.data.matchedKnowledge.length >= 1)
check('suggestion draft is written by the model without a Subject line', suggested.json.data.generatedByModel === true && suggested.json.data.draft.startsWith('Dear Customer') && !/^\s*subject\s*[:：]/im.test(suggested.json.data.draft))
const suggestRequest = llmRequests[llmRequests.length - 1]
const suggestText = (suggestRequest.messages || [])
  .flatMap(message => Array.isArray(message.content) ? message.content : [])
  .filter(block => block.type === 'text')
  .map(block => block.text || '')
  .join('\n')
const suggestPrompt = `${suggestRequest.system || ''}\n${suggestText}`
check(
  'suggestion prompt combines case, template and matched knowledge',
  suggestRequest.provider === 'deepseek-account' && suggestRequest.model === 'deepseek-flash'
    && suggestPrompt.includes('Damaged filter') && suggestPrompt.includes('free replacement')
    && suggestPrompt.includes('Relevant knowledge base entries:')
    && suggested.json.data.matchedKnowledge.every(entry => suggestPrompt.includes(entry.title)),
)

// ---- reply records message and moves status ----
const replied = await action('conversation.reply', { conversationId: newCaseId, text: 'Dear Customer,\n\nWe are sending a replacement today.' })
check('case.reply ok', replied.status === 200 && replied.json.ok === true)
check('recording a reply leaves the status unchanged', replied.json.result.status === 'open')
check('reply appended message', replied.json.result.messages.length === 2 && replied.json.result.messages[1].role === 'seller')

// ---- update order tracking ----
const orderUpdate = await action('order.update', {
  orderId: '114-2278632-5581049',
  carrier: 'USPS',
  trackingNumber: '9400111899223344551234',
  fulfillmentStatus: 'shipped',
  note: '已发货',
})
check('order.update ok', orderUpdate.status === 200 && orderUpdate.json.ok === true)
check('order status updated to shipped', orderUpdate.json.result.status === 'shipped')
check('order tracking saved', orderUpdate.json.result.trackingNumber === '9400111899223344551234')

// ---- template + knowledge CRUD ----
const tplSaved = await action('template.save', { name: '测试模板', category: '测试', subject: 'Hi {{buyerName}}', body: 'Body for {{orderId}}' })
check('template.save creates template', tplSaved.status === 200 && tplSaved.json.result.id.startsWith('TPL-'))
const tplId = tplSaved.json.result.id
const tplDeleted = await action('template.delete', { id: tplId })
check('template.delete ok', tplDeleted.status === 200 && tplDeleted.json.data.templates.length === 6)

const kbSaved = await action('knowledge.save', { title: '测试知识', category: '测试', keywords: 'test, 测试', content: '内容' })
check('knowledge.save creates entry', kbSaved.status === 200 && kbSaved.json.result.id.startsWith('KB-'))
const kbId = kbSaved.json.result.id
const kbDeleted = await action('knowledge.delete', { id: kbId })
check('knowledge.delete ok', kbDeleted.status === 200 && kbDeleted.json.data.knowledge.length === 6)

// ---- settings ----
const settingsSaved = await action('settings.save', { handlingDays: 3, storeName: 'Test Store' })
check('settings.save ok', settingsSaved.status === 200 && settingsSaved.json.result.handlingDays === 3 && settingsSaved.json.result.storeName === 'Test Store')

// ---- validation errors ----
const badAction = await action('nope', {})
check('unknown action returns 404 envelope', badAction.status === 404 && badAction.json.ok === false)
const emptyChat = await action('conversation.create', { subject: 'New chat' })
check(
  'conversation.create allows an empty chat',
  emptyChat.status === 200 && emptyChat.json.ok === true
    && Array.isArray(emptyChat.json.result.messages) && emptyChat.json.result.messages.length === 0
    && emptyChat.json.result.subject === 'New chat',
)
const updatedChat = await action('conversation.update', {
  conversationId: emptyChat.json.result.id,
  orderId: '114-2278632-5581049',
  channel: 'amazon',
  type: 'tracking',
  priority: 'high',
})
check(
  'conversation.update supports chat info fields',
  updatedChat.status === 200 && updatedChat.json.ok === true
    && updatedChat.json.result.channel === 'amazon'
    && updatedChat.json.result.orderId === '114-2278632-5581049'
    && updatedChat.json.result.buyerName === 'Michael Johnson'
    && updatedChat.json.result.type === 'tracking'
    && updatedChat.json.result.priority === 'high',
)

// ---- agent tools share the same operations ----
const toolCase = await tools.get('kaidun_create_conversation').execute({ subject: 'Where is my refund?', message: 'I cancelled last week and still no refund.' }, {})
check('tool create case works', toolCase.conversation && toolCase.conversation.type === 'cancel')
const toolSuggest = await tools.get('kaidun_draft_reply').execute({ conversationId: toolCase.conversation.id }, {})
check('tool draft reply works', toolSuggest.draft.includes('full refund'))
const toolGet = await tools.get('kaidun_get_conversation').execute({ conversationId: toolCase.conversation.id }, {})
check('tool get case works', toolGet.conversation.id === toolCase.conversation.id)
const toolList = await tools.get('kaidun_list_conversations').execute({ status: 'open' }, {})
check('tool list cases filters by status', toolList.conversations.every(item => item.status === 'open'))
const toolUpdate = await tools.get('kaidun_update_order').execute({ orderId: '112-7845120-3365210', note: '已查件' }, {})
check('tool update order works', toolUpdate.order.note === '已查件')
const toolSearch = await tools.get('kaidun_search_knowledge').execute({ query: 'damaged replacement' }, {})
check('tool search knowledge returns hits', toolSearch.results.length >= 1)
const toolTemplates = await tools.get('kaidun_list_templates').execute({}, {})
check('tool list templates works', toolTemplates.templates.length === 6)
const toolOrders = await tools.get('kaidun_list_orders').execute({ status: 'shipped' }, {})
check('tool list orders works', toolOrders.orders.length === 3)
const toolReply = await tools.get('kaidun_reply_conversation').execute({ conversationId: toolCase.conversation.id, text: 'Refund confirmed.', close: true }, {})
check('tool reply closes case', toolReply.conversation.status === 'closed' && toolReply.conversation.messages.length === 2)
const toolAdd = await tools.get('kaidun_add_buyer_message').execute({ conversationId: toolCase.conversation.id, message: 'Any update on the refund?', sellerNote: 'Check with finance.' }, {})
check(
  'tool add buyer message appends a follow-up turn without changing status',
  toolAdd.conversation.messages.length === 3
    && toolAdd.conversation.messages[2].role === 'buyer'
    && toolAdd.conversation.messages[2].sellerNote.text === 'Check with finance.'
    && toolAdd.conversation.status === 'closed',
)

// ---- state file persisted ----
// ---- image recognition (mocked host services) ----
const noImages = await action('image.recognize', { images: [] })
check('image.recognize rejects empty images', noImages.status === 400 && noImages.json.ok === false && noImages.json.error === 'No images were provided.')
const recognized = await action('image.recognize', {
  images: [{ name: 'buyer message.png', mediaType: 'image/png', data: Buffer.from('fake-png-content').toString('base64') }],
})
check(
  'image.recognize returns recognized text',
  recognized.status === 200 && recognized.json.ok === true && recognized.json.data.text === 'Hello, your package is late.' && recognized.json.data.imageCount === 1,
)
check(
  'image.recognize picks a vision-capable provider',
  recognized.json.data.provider === 'modlens-deepseek-account' && recognized.json.data.model === 'deepseek-v4-pro',
)
check('image.recognize saves the image through attachments', savedImages.length === 1 && savedImages[0].mediaType === 'image/png' && savedImages[0].bytes === 16)
const llmRequest = llmRequests.find(request => JSON.stringify(request.messages || []).includes('Transcribe the buyer message'))
check(
  'image.recognize sends an image block to the model',
  Array.isArray(llmRequest.messages) && llmRequest.messages.length === 1 && llmRequest.messages[0].content.some(block => block.type === 'image' && block.attachment && block.attachment.attachmentId === 'att-1'),
)
const badType = await action('image.recognize', { images: [{ name: 'a.txt', mediaType: 'text/plain', data: 'eA==' }] })
check('image.recognize rejects unsupported types', badType.status === 400 && badType.json.error.startsWith('Unsupported image type'))

// ---- buyer message images are kept with the case and served to the page ----
const inlinePng = Buffer.from('fake-png-content')
const caseWithImages = await action('conversation.create', {
  message: '订单号5555，内容：补发一颗圣诞树',
  channel: 'amazon',
  images: [{ name: 'buyer message.png', mediaType: 'image/png', data: inlinePng.toString('base64') }],
})
check(
  'case.create stores attached images on the buyer message',
  caseWithImages.status === 200 && caseWithImages.json.ok === true
    && Array.isArray(caseWithImages.json.result.messages[0].images)
    && caseWithImages.json.result.messages[0].images.length === 1,
)
const caseImage = caseWithImages.json.result.messages[0].images[0]
check('case image metadata is kept', caseImage.mediaType === 'image/png' && caseImage.name === 'buyer message.png' && /\.png$/u.test(caseImage.id))
const imageResponse = await fetch(`${base}/image/${encodeURIComponent(caseImage.id)}`)
const imageBody = Buffer.from(await imageResponse.arrayBuffer())
check(
  'case image can be fetched from the plugin route',
  imageResponse.status === 200 && imageResponse.headers.get('content-type') === 'image/png' && imageBody.equals(inlinePng),
)
check('image route rejects traversal ids', (await fetch(`${base}/image/..%2fstate.json`)).status === 400)
const badCaseImage = await action('conversation.create', { message: 'hello', images: [{ name: 'a.txt', mediaType: 'text/plain', data: 'eA==' }] })
check('case.create rejects unsupported images', badCaseImage.status === 400 && badCaseImage.json.error.startsWith('Unsupported image type'))
const suggestWithImage = await action('assistant.suggest', { conversationId: caseWithImages.json.result.id })
const imageSuggestRequest = llmRequests.find(request => request.provider === 'modlens-deepseek-account' && JSON.stringify(request.messages || []).includes('订单号5555'))
check(
  'assistant.suggest sends buyer screenshots with the typed message to a vision model',
  suggestWithImage.status === 200 && suggestWithImage.json.ok === true
    && suggestWithImage.json.data.generatedByModel === true
    && suggestWithImage.json.data.imageCount === 1
    && suggestWithImage.json.data.model === 'modlens-deepseek-account/deepseek-v4-pro'
    && imageSuggestRequest && imageSuggestRequest.provider === 'modlens-deepseek-account'
    && imageSuggestRequest.messages[0].content.some(block => block.type === 'text' && block.text.includes('订单号5555，内容：补发一颗圣诞树'))
    && imageSuggestRequest.messages[0].content.some(block => block.type === 'image' && block.attachment && block.attachment.attachmentId),
)
const ocrCase = await action('conversation.create', {
  channel: 'amazon',
  images: [{ name: 'buyer.png', mediaType: 'image/png', data: inlinePng.toString('base64') }],
})
check(
  'case.create with empty message recognizes the buyer message from the image',
  ocrCase.status === 200 && ocrCase.json.ok === true
    && ocrCase.json.result.messages[0].text === 'Hello, your package is late.'
    && ocrCase.json.result.messages[0].images.length === 1,
)

// ---- seller note is stored and sent to the LLM together with the buyer message ----
const notePng = Buffer.from('fake-note-png')
const caseWithNote = await action('conversation.create', {
  message: 'My package arrived damaged.',
  images: [{ name: 'buyer.png', mediaType: 'image/png', data: inlinePng.toString('base64') }],
  sellerNote: 'Customer already accepted a replacement; do not offer a refund.',
  sellerNoteImages: [{ name: 'note.png', mediaType: 'image/png', data: notePng.toString('base64') }],
})
check(
  'case.create stores the seller note text and images',
  caseWithNote.status === 200 && caseWithNote.json.ok === true
    && caseWithNote.json.result.messages[0].sellerNote
    && caseWithNote.json.result.messages[0].sellerNote.text === 'Customer already accepted a replacement; do not offer a refund.'
    && Array.isArray(caseWithNote.json.result.messages[0].sellerNote.images)
    && caseWithNote.json.result.messages[0].sellerNote.images.length === 1,
)
const noteImage = caseWithNote.json.result.messages[0].sellerNote.images[0]
const noteImageResponse = await fetch(`${base}/image/${encodeURIComponent(noteImage.id)}`)
const noteImageBody = Buffer.from(await noteImageResponse.arrayBuffer())
check(
  'seller note image can be fetched from the plugin route',
  noteImageResponse.status === 200 && noteImageResponse.headers.get('content-type') === 'image/png' && noteImageBody.equals(notePng),
)
const beforeNoteSuggest = llmRequests.length
const suggestWithNote = await action('assistant.suggest', { conversationId: caseWithNote.json.result.id })
const noteSuggestRequest = llmRequests[beforeNoteSuggest]
const noteContent = noteSuggestRequest ? noteSuggestRequest.messages[0].content : []
const noteRequestText = noteContent.filter(block => block.type === 'text').map(block => block.text || '').join('\n')
check(
  'assistant.suggest sends buyer message, seller note and both screenshots to the model',
  suggestWithNote.status === 200 && suggestWithNote.json.ok === true
    && suggestWithNote.json.data.generatedByModel === true
    && suggestWithNote.json.data.imageCount === 2
    && noteSuggestRequest && noteSuggestRequest.provider === 'modlens-deepseek-account'
    && noteRequestText.includes('Customer already accepted a replacement')
    && noteRequestText.includes('1 buyer screenshot(s) attached')
    && noteRequestText.includes('1 internal seller-note screenshot(s) attached')
    && noteContent.filter(block => block.type === 'image').length === 2,
)

// ---- long conversation: buyer follow-up + AI reply draft + send ----
const followUp = await action('conversation.addMessage', {
  conversationId: caseWithNote.json.result.id,
  message: 'It has been three days. Is the replacement shipped yet?',
  sellerNote: 'Replacement is packed; promise the tracking number today.',
})
check(
  'conversation.addMessage appends a buyer turn with its seller note',
  followUp.status === 200 && followUp.json.ok === true
    && followUp.json.result.conversation.messages.length === 2
    && followUp.json.result.conversation.messages[1].role === 'buyer'
    && followUp.json.result.conversation.messages[1].sellerNote.text === 'Replacement is packed; promise the tracking number today.'
    && followUp.json.result.conversation.status === 'open',
)
const replyRequestsBefore = llmRequests.length
const autoReply = await action('assistant.reply', { conversationId: caseWithNote.json.result.id })
const autoReplyRequest = llmRequests[replyRequestsBefore]
const autoReplyMsgs = autoReplyRequest ? autoReplyRequest.messages : []
check(
  'assistant.reply stores the AI reply as a seller message without changing status',
  autoReply.status === 200 && autoReply.json.ok === true
    && autoReply.json.result.message.role === 'seller'
    && autoReply.json.result.message.meta.draft !== true
    && autoReply.json.result.message.meta.source === 'ai'
    && autoReply.json.result.message.meta.generatedByModel === true
    && autoReply.json.result.conversation.messages.length === 3
    && autoReply.json.result.conversation.status === 'open'
    && autoReply.json.result.reply.generatedByModel === true,
)
check(
  'assistant.reply sends multi-turn chat history to the model',
  autoReplyMsgs.length === 2
    && autoReplyMsgs[0].role === 'user' && autoReplyMsgs[1].role === 'user'
    && JSON.stringify(autoReplyMsgs).includes('My package arrived damaged.')
    && JSON.stringify(autoReplyMsgs).includes('Is the replacement shipped yet?')
    && JSON.stringify(autoReplyMsgs).includes('Replacement is packed; promise the tracking number today.')
    && autoReplyRequest.system.includes('Relevant knowledge base entries:')
    && autoReplyMsgs[0].content.some(block => block.type === 'image'),
)
const sentReply = await action('conversation.sendReply', {
  conversationId: caseWithNote.json.result.id,
  messageId: autoReply.json.result.message.id,
  text: 'Dear Customer,\n\nYour replacement ships today with tracking to follow.',
})
check(
  'conversation.sendReply saves an edited reply without changing status',
  sentReply.status === 200 && sentReply.json.ok === true
    && sentReply.json.data.conversations.find(item => item.id === caseWithNote.json.result.id).status === 'open'
    && sentReply.json.result.message.meta.draft === false
    && sentReply.json.result.message.text.startsWith('Dear Customer'),
)
const addedWithoutText = await action('conversation.addMessage', {
  conversationId: caseWithNote.json.result.id,
  images: [{ name: 'followup.png', mediaType: 'image/png', data: Buffer.from('fake-png-content').toString('base64') }],
})
check(
  'conversation.addMessage recognizes the buyer text from screenshots when the message is empty',
  addedWithoutText.status === 200 && addedWithoutText.json.ok === true
    && addedWithoutText.json.result.message.text === 'Hello, your package is late.',
)
const searchReply = await tools.get('kaidun_list_conversations').execute({ query: 'Your replacement ships today' }, {})
check(
  'list conversations search matches AI reply content',
  searchReply.conversations.some(item => item.id === caseWithNote.json.result.id),
)
const searchNote = await tools.get('kaidun_list_conversations').execute({ query: 'Customer already accepted a replacement' }, {})
check(
  'list conversations search matches internal seller notes',
  searchNote.conversations.some(item => item.id === caseWithNote.json.result.id),
)
const reply2Before = llmRequests.length
const autoReply2 = await action('assistant.reply', { conversationId: caseWithNote.json.result.id })
const reply2Request = llmRequests[reply2Before]
check(
  'assistant.reply keeps the prior seller reply in the chat history',
  autoReply2.status === 200 && autoReply2.json.ok === true
    && reply2Request.messages.map(message => message.role).join(',') === 'user,user,assistant,user'
    && JSON.stringify(reply2Request.messages).includes('Your replacement ships today')
    && reply2Request.messages.filter(message => message.role === 'assistant').every(message => typeof message.id === 'string' && message.id && message.source && message.source.kind === 'model' && message.source.provider === reply2Request.provider && message.source.model === reply2Request.model)
    && reply2Request.messages[3].content.some(block => block.type === 'image'),
)

// ---- unified input: the model decides whether the input is a buyer message or a seller note ----
const respondBuyer = await action('assistant.respond', {
  conversationId: caseWithNote.json.result.id,
  message: 'The buyer says the replacement still has not arrived.',
})
check(
  'assistant.respond classifies a buyer message and generates a reply',
  respondBuyer.status === 200 && respondBuyer.json.ok === true
    && respondBuyer.json.result.input.role === 'buyer'
    && respondBuyer.json.result.message.role === 'buyer'
    && respondBuyer.json.result.message.text === 'The buyer says the replacement still has not arrived.'
    && respondBuyer.json.result.replyMessage.role === 'seller'
    && respondBuyer.json.result.replyMessage.meta.source === 'ai'
    && respondBuyer.json.result.conversation.status === 'open',
)
const respondNote = await action('assistant.respond', {
  conversationId: caseWithNote.json.result.id,
  message: '客服说明：库存不足，改为全额退款并致歉。',
})
check(
  'assistant.respond classifies a seller note and regenerates the reply',
  respondNote.status === 200 && respondNote.json.ok === true
    && respondNote.json.result.input.role === 'note'
    && respondNote.json.result.message.role === 'buyer'
    && respondNote.json.result.message.sellerNote
    && respondNote.json.result.message.sellerNote.text.includes('库存不足')
    && respondNote.json.result.replyMessage.role === 'seller'
    && respondNote.json.result.conversation.messages.length === respondBuyer.json.result.conversation.messages.length,
)

// ---- subject auto-generation on case creation ----
const autoSubjectRequestCount = llmRequests.length
const autoSubjectCase = await action('conversation.create', {
  message: '订单号5555，内容：补发一颗圣诞树',
  channel: 'amazon',
})
check('case.create works without a subject', autoSubjectCase.status === 200 && autoSubjectCase.json.ok === true)
check('empty subject is generated by the model', autoSubjectCase.json.result.subject === 'Hello, your package is late.')
const autoSubjectRequest = llmRequests[autoSubjectRequestCount]
check(
  'subject generation sends the buyer message as text to the default model',
  autoSubjectRequest.provider === 'deepseek-account' && autoSubjectRequest.model === 'deepseek-flash'
    && autoSubjectRequest.messages[0].content.every(block => block.type === 'text')
    && autoSubjectRequest.messages[0].content.some(block => block.text.includes('补发一颗圣诞树')),
)
const originalPrepareCall = services.llm.prepareCall
services.llm.prepareCall = async () => { throw new Error('llm unavailable') }
const fallbackCase = await action('conversation.create', { message: 'Where is my package? It has been three weeks.' })
services.llm.prepareCall = originalPrepareCall
check(
  'subject falls back to the message when the model is unavailable',
  fallbackCase.status === 200 && fallbackCase.json.ok === true && fallbackCase.json.result.subject === 'Where is my package? It has been three weeks.',
)
const toolAutoSubject = await tools.get('kaidun_create_conversation').execute({ message: 'The package never arrived.' }, {})
check('create-case tool works without a subject', toolAutoSubject.conversation && toolAutoSubject.conversation.subject.length > 0)

const fallbackPrepareCall = services.llm.prepareCall
services.llm.prepareCall = async () => { throw new Error('llm unavailable') }
const fallbackSuggest = await action('assistant.suggest', { conversationId: newCaseId })
services.llm.prepareCall = fallbackPrepareCall
check(
  'assistant.suggest falls back to the template draft when the model is unavailable',
  fallbackSuggest.status === 200 && fallbackSuggest.json.ok === true
    && fallbackSuggest.json.data.generatedByModel === false
    && fallbackSuggest.json.data.draft.includes('free replacement')
    && fallbackSuggest.json.data.draft.startsWith('Dear ')
    && !/^\s*subject\s*[:：]/im.test(fallbackSuggest.json.data.draft),
)

// ---- manual + batch status changes ----
const batch = await action('conversations.setStatus', { ids: [newCaseId, caseWithNote.json.result.id], status: 'pending' })
check(
  'conversations.setStatus updates multiple chats',
  batch.status === 200 && batch.json.ok === true && batch.json.result.updated === 2
    && batch.json.data.conversations.filter(item => item.status === 'pending').length >= 2,
)
const batchUnknown = await action('conversations.setStatus', { ids: ['CS-9999'], status: 'closed' })
check('conversations.setStatus rejects unknown ids', batchUnknown.status === 400 && batchUnknown.json.ok === false)
const batchBadStatus = await action('conversations.setStatus', { ids: [newCaseId], status: 'bogus' })
check('conversations.setStatus rejects invalid status', batchBadStatus.status === 400 && batchBadStatus.json.ok === false && batchBadStatus.json.error.startsWith('status must be one of'))
const batchEmpty = await action('conversations.setStatus', { ids: [], status: 'open' })
check('conversations.setStatus rejects empty ids', batchEmpty.status === 400 && batchEmpty.json.ok === false)
const toolBatch = await tools.get('kaidun_set_conversations_status').execute({ ids: [newCaseId], status: 'closed' }, {})
check('tool batch status update works', toolBatch.updated === 1 && toolBatch.conversations[0].status === 'closed')

const persisted = JSON.parse(await fs.readFile(path.join(dataDir, 'state.json'), 'utf8'))
check('state file contains created case', persisted.conversations.some(item => item.id === toolCase.conversation.id))
check('state file records template deletion', persisted.templates.length === 6)
check('bad tool input rejects', await (async () => {
  try {
    await tools.get('kaidun_get_conversation').execute({ conversationId: 'CS-9999' }, {})
    return false
  } catch {
    return true
  }
})())

server.close()
await fs.rm(dataDir, { recursive: true, force: true })
console.log(`\nAll ${passed} checks passed.`)
