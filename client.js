window.__ModuleLoader__.load({
  id: '@local/kaidun-cs',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useMemo, useRef } = React;

    const PANEL_ID = 'kaidun-cs';
    const NS = 'kaidunCs';
    const API = '/plugins/kaidun-cs';
    const caseImageUrl = id => `${API}/image/${encodeURIComponent(String(id))}`;

    const CASE_STATUSES = ['open', 'pending', 'replied', 'closed'];
    const PRIORITIES = ['high', 'medium', 'low'];
    const CASE_TYPES = ['late_shipment', 'tracking', 'damaged', 'return', 'cancel', 'feedback', 'other'];
    const CHANNELS = ['email', 'amazon', 'phone'];
    const ORDER_STATUSES = ['pending', 'shipped', 'delivered', 'returned'];
    const PRIORITY_WEIGHT = { high: 0, medium: 1, low: 2 };
    const MAX_IMAGE_COUNT = 4;
    const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
    const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    const INPUT_HEIGHT_KEY = 'kaidun-cs.inputHeight';
    const INPUT_MIN_HEIGHT = 72;
    const INPUT_MAX_HEIGHT = 640;
    const PLACEHOLDERS = [
      'buyerName', 'orderId', 'productTitle', 'carrier', 'trackingNumber',
      'sellerName', 'storeName', 'orderTotal', 'followUpDate',
      'handlingDays', 'returnDays', 'rmaNumber',
    ];

    const zh = {
      'entry.label': '凯顿客服',
      'app.title': '凯顿客服',
      'app.subtitle': 'Amazon US · FBM 卖家客服工作台',
      'app.badge': '本地演示数据 · v1.0',
      'app.badgeLive': '本地数据 · v1.0',
      'app.return': '返回对话',
      'app.refresh': '刷新',
      'app.loading': '正在加载客服工作台…',
      'app.loadFailed': '加载失败：{message}',
      'app.refreshFailed': '刷新失败：{message}',
      'app.retry': '重试',
      'nav.dashboard': '工作台',
      'nav.cases': '聊天',
      'nav.orders': '订单与物流',
      'nav.templates': '回复模板',
      'nav.knowledge': '知识库',
      'nav.settings': '设置',
      'common.save': '保存',
      'common.cancel': '取消',
      'common.delete': '删除',
      'common.confirmDelete': '确认删除',
      'common.new': '新建',
      'common.copy': '复制',
      'common.copied': '已复制到剪贴板',
      'common.copyFailed': '复制失败，请手动选择文本复制',
      'common.all': '全部',
      'common.loading': '处理中…',
      'common.auto': '自动识别',
      'common.back': '返回',
      'toast.error': '操作失败：{message}',
      'dash.welcome': '你好，{name}',
      'dash.overview': '今天是 {date}，以下是客服工作概览。',
      'dash.stat.pendingCases': '待处理聊天',
      'dash.stat.highPriority': '高优先级',
      'dash.stat.pendingOrders': '待发货订单',
      'dash.stat.knowledge': '知识库条目',
      'dash.urgent.title': '优先处理',
      'dash.urgent.empty': '暂无待处理的聊天，保持得不错。',
      'dash.ship.title': '发货提醒',
      'dash.ship.empty': '暂无待发货订单。',
      'dash.ship.note': 'FBM 订单需在承诺发货日前上传有效跟踪号。',
      'dash.quick.title': '快捷操作',
      'dash.quick.newCase': '新建客服',
      'dash.quick.orders': '查看订单',
      'dash.quick.templates': '打开模板库',
      'dash.viewAll': '查看全部',
      'status.open': '待处理',
      'status.pending': '跟进中',
      'status.replied': '已回复',
      'status.closed': '已关闭',
      'prio.high': '高',
      'prio.medium': '中',
      'prio.low': '低',
      'type.late_shipment': '物流延迟',
      'type.tracking': '物流查询',
      'type.damaged': '破损/错发',
      'type.return': '退货',
      'type.cancel': '取消订单',
      'type.feedback': '评价反馈',
      'type.other': '其他',
      'channel.email': '买家消息',
      'channel.amazon': '亚马逊站内',
      'channel.phone': '电话备注',
      'order.status.pending': '待发货',
      'order.status.shipped': '已发货',
      'order.status.delivered': '已签收',
      'order.status.returned': '退件',
      'cases.title': '客服',
      'cases.count': '共 {count} 个聊天',
      'cases.search': '搜索主题、买家、订单号、消息内容…',
      'cases.searchMatch': '匹配消息：{text}',
      'cases.new': '新建客服',
      'cases.empty': '暂无聊天',
      'cases.emptyFiltered': '没有符合筛选条件的聊天',
      'cases.selectHint': '从左侧选择一个聊天，或点击「新建客服」开始',
      'cases.buyer': '买家',
      'cases.order': '关联订单',
      'cases.orderNone': '不关联订单',
      'cases.subject': '主题',
      'cases.message': '买家消息',
      'cases.sellerNote': '客服说明',
      'cases.sellerNoteHint': '可直接粘贴截图（Ctrl+V），最多 4 张；选填。生成回复建议时会与买家消息一起发给大模型。',
      'cases.channel': '渠道',
      'cases.buyerName': '买家姓名',
      'cases.buyerEmail': '买家邮箱',
      'cases.priority': '优先级',
      'cases.type': '类型',
      'cases.status': '状态',
      'cases.thread': '聊天记录',
      'cases.roleBuyer': '买家',
      'cases.roleSeller': '凯顿客服',
      'cases.reply': '回复内容',
      'cases.replyPlaceholder': '编辑 AI 生成的回复草稿，或手工输入英文回复…',
      'cases.suggest': '生成回复建议',
      'cases.sending': '生成中…',
      'cases.send': '发送',
      'cases.closeCase': '关闭聊天',
      'cases.reopenCase': '重新打开',
      'cases.copyReply': '复制回复',
      'cases.draftHint': '点击「生成回复建议」，系统会先匹配回复模板与知识库，再由大模型生成英文草稿；可在此基础上修改后保存。',
      'cases.aiDraft': 'AI 结合回复模板与知识库生成英文草稿',
      'cases.templateFallback': '大模型暂不可用，已使用模板与知识库生成草稿',
      'cases.matchedTemplate': '使用模板',
      'cases.matchedKnowledge': '相关知识库',
      'cases.created': '已新建聊天',
      'cases.overwriteDraft': '当前回复草稿已有内容，重新生成建议将覆盖现有草稿。是否继续？',
      'cases.discardDraft': '放弃当前填写的聊天内容？',
      'cases.saved': '聊天已更新',
      'cases.replyRecorded': '回复已记录到聊天',
      'cases.noteRecorded': '已作为客服说明记录，并生成回复',
      'cases.suggestionReady': '已生成回复建议',
      'cases.autoHint': '类型与优先级留空时将根据内容自动识别',
      'cases.image.remove': '移除图片',
      'cases.image.retry': '重新识别',
      'cases.image.alt': '买家消息截图',
    'cases.image.open': '点击查看大图',
    'cases.image.close': '关闭预览',
      'cases.image.statusDone': '已识别',
      'cases.image.statusFailed': '识别失败',
      'cases.image.hint': '可直接粘贴截图（Ctrl+V）；消息内容留空时会自动识别图片里的买家消息并生成聊天。图片会随聊天保存，并在生成回复建议时一并发给大模型参考。',
      'cases.image.recognizing': '正在识别图片文字…',
      'cases.image.noImage': '没有可识别的图片。',
      'cases.image.tooMany': '最多只能添加 4 张图片。',
      'cases.image.tooLarge': '单张图片不能超过 {max} MB。',
      'cases.image.unsupported': '只支持 PNG、JPEG、WEBP、GIF 格式的图片。',
      'cases.image.invalid': '图片数据无效，请重新粘贴或选择图片。',
      'cases.image.readFailed': '读取图片失败，请重试。',
      'cases.image.noModel': '当前没有可用的图片识别模型，请在设置中启用支持图片的模型（例如 modlens 视觉桥接）后重试。',
      'cases.image.empty': '未能从图片中识别出文字，请换一张更清晰的截图。',
      'cases.image.unavailable': '当前 DSH Profile 未提供图片识别服务。',
      'cases.image.failed': '图片识别失败：{detail}',
      'cases.createTitle': '新建客服',
      'cases.required': '请填写买家消息内容',
      'cases.subjectHint': '留空时由 AI 根据买家消息内容自动生成主题',
      'cases.noOrder': '不关联订单',
    'cases.updatedAt': '更新于 {time}',
    'cases.sort': '排序',
    'cases.sortUpdated': '按最近更新',
    'cases.sortPriority': '按优先级',
      'cases.sortToggle': '切换排序方向',
      'cases.select': '选择聊天',
      'cases.selectAll': '全选',
      'cases.selectNone': '取消全选',
      'cases.batchSelected': '已选 {count} 项',
      'cases.batchStatus': '批量标记状态',
      'cases.batchApply': '标记',
      'cases.batchClear': '取消选择',
      'cases.batchDone': '已将 {count} 条聊天标记为{status}',
      'cases.localNote': '回复仅记录到本地工作台，不会自动发送到亚马逊消息中心，请复制后到卖家后台发送。',
      'cases.buyerPlaceholder': '输入买家消息和客服说明，一起发给大模型生成回复…',
      'cases.inputLabel': '输入',
      'cases.inputPlaceholder': '输入买家消息或客服说明，由大模型判断并生成回复…',
      'cases.resizeHandle': '拖动调整输入框高度',
      'cases.notePlaceholder': '给 AI 的客服说明（仅内部参考，不会发给买家）…',
      'cases.buyerComposerHint': '买家的最新消息，可附带截图',
      'cases.sellerNoteHint2': '仅内部参考，AI 生成回复时会一并参考，不会发给买家',
      'cases.sendBuyerAndReply': '发送并生成回复',
      'cases.sendBuyerOnly': '仅记录',
      'cases.generatingReply': '正在生成回复…',
      'cases.regenerate': '重新生成',
      'cases.replyDraft': '回复',
      'cases.draftBadge': 'AI 回复',
      'cases.replyDraftReady': 'AI 回复已生成',
      'cases.buyerAdded': '买家消息已记录',
      'cases.replySent': '回复已记录，状态请手动标记',
      'cases.buyerRequired': '请输入内容或粘贴图片',
      'cases.replyRequired': '请填写回复内容',
      'cases.composerHint': '输入内容会与原聊天历史、回复模板和知识库一起提供给大模型',
      'cases.viewOrder': '查看订单',
      'orders.title': '订单与物流',
      'orders.count': '共 {count} 单',
      'orders.search': '搜索订单号、商品、买家、跟踪号…',
      'orders.empty': '暂无订单',
      'orders.emptyFiltered': '没有符合筛选条件的订单',
      'orders.selectHint': '选择订单查看或更新物流信息',
      'orders.id': '订单号',
      'orders.product': '商品',
      'orders.asin': 'ASIN',
      'orders.sku': 'SKU',
      'orders.buyer': '买家',
      'orders.qty': '数量',
      'orders.price': '金额',
      'orders.shipBy': '承诺发货日',
      'orders.purchased': '下单日期',
      'orders.carrier': '承运商',
      'orders.tracking': '跟踪号',
      'orders.status': '履约状态',
      'orders.note': '内部备注',
      'orders.save': '保存物流信息',
      'orders.saved': '物流信息已保存',
      'orders.copyTracking': '复制跟踪号',
      'orders.trackingMissing': '未上传跟踪号',
      'orders.dueToday': '今天截止',
      'orders.dueIn': '还剩 {days} 天',
      'orders.overdue': '已超时 {days} 天',
      'orders.placeholderCarrier': '如 USPS / UPS / FedEx',
      'orders.placeholderTracking': '输入跟踪号',
      'orders.feedbackHint': '买家反馈',
      'orders.relatedCases': '相关聊天',
      'tpl.title': '回复模板',
      'tpl.count': '共 {count} 个模板',
      'tpl.search': '搜索模板名称、分类、主题…',
      'tpl.new': '新建模板',
      'tpl.empty': '暂无模板',
      'tpl.selectHint': '选择模板查看或编辑',
      'tpl.name': '模板名称',
      'tpl.category': '分类',
      'tpl.subject': '邮件主题',
      'tpl.body': '模板正文',
      'tpl.variables': '可用变量（点击插入正文）',
      'tpl.save': '保存模板',
      'tpl.saved': '模板已保存',
      'tpl.deleted': '模板已删除',
      'tpl.deleteConfirm': '确认删除该模板？',
      'tpl.copyBody': '复制正文',
      'tpl.copySubject': '复制主题',
      'tpl.unknown': '未分类',
      'tpl.required': '请填写模板名称、主题与正文',
      'kb.title': '客服知识库',
      'kb.count': '共 {count} 条',
      'kb.search': '搜索标题、关键词、内容…',
      'kb.new': '新建条目',
      'kb.empty': '暂无知识库条目',
      'kb.selectHint': '选择条目查看或编辑',
      'kb.entryTitle': '标题',
      'kb.category': '分类',
      'kb.keywords': '关键词（逗号分隔）',
      'kb.content': '内容',
      'kb.save': '保存条目',
      'kb.saved': '知识库条目已保存',
      'kb.deleted': '知识库条目已删除',
      'kb.deleteConfirm': '确认删除该条目？',
      'kb.unknown': '未分类',
      'kb.required': '请填写标题和内容',
      'set.title': '客服设置',
      'set.storeName': '店铺名称',
      'set.sellerName': '客服署名',
      'set.supportEmail': '客服邮箱',
      'set.signature': '邮件签名',
      'set.handlingDays': '默认处理时效（工作日）',
      'set.returnDays': '退货窗口（天）',
      'set.defaultLanguage': '默认回复语言',
      'set.langEn': '英文',
      'set.langZh': '中文',
      'set.save': '保存设置',
      'set.saved': '设置已保存',
      'set.dataDir': '本地数据目录',
      'set.noteTitle': '当前版本说明',
      'set.note': '本插件是本地客服工作台：聊天、订单、回复模板与知识库保存在本机 DSH Profile 的数据目录中，不会自动连接或同步 Amazon Seller Central。FBM 订单发货与买家消息需在卖家后台完成操作，再在此登记跟踪号与处理记录。后续版本可接入 SP-API 实现自动同步。',
      'set.demo': '当前包含演示数据，可直接修改或自由使用。',
      'set.langHint': '面向亚马逊美国站买家，回复草稿统一使用英文。',
      'set.invalidHandling': 'Handling time 需为 0–30 的整数天。',
      'set.invalidReturn': 'Return window 需为 0–120 的整数天。',
      'set.workflowTitle': 'FBM 客服常用流程',
      'set.workflow1': '1. 收到买家消息 → 在「工作台」中新建或更新聊天。',
      'set.workflow2': '2. 点击「生成回复建议」→ 系统匹配模板与知识库并由大模型生成英文草稿 → 核对修改后保存回复。',
      'set.workflow3': '3. 发货后在「订单与物流」上传承运商与跟踪号。',
      'err.caseNotFound': '未找到聊天 {detail}，可能已被删除或更新。',
      'err.orderNotFound': '未找到订单 {detail}。',
      'err.templateNotFound': '未找到回复模板 {detail}。',
      'err.knowledgeNotFound': '未找到知识库条目 {detail}。',
      'err.required': '必填项未填写：{detail}',
      'err.tooLong': '{detail} 内容过长（最多 {max} 个字符）。',
      'err.invalidOption': '{detail} 的取值无效，请重新选择。',
      'err.invalidType': '字段 {detail} 的格式不正确。',
      'err.handlingDays': 'Handling time 需为 0–30 的整数天。',
      'err.returnDays': 'Return window 需为 0–120 的整数天。',
      'err.noFields': '没有需要保存的修改。',
      'err.tags': '标签格式不正确。',
      'err.server': '服务暂时不可用（状态码 {status}），请稍后重试。',
      'err.network': '无法连接到本地服务，请检查连接后重试。',
      'err.unknown': '操作失败，请稍后重试。',
      'err.unknownDetail': '操作失败：{detail}',
      'err.teamToken': '初始化令牌无效，请检查是否与团队服务器启动时生成的令牌一致。',
      'err.teamInitialized': '团队已经初始化，请直接登录或使用邀请码加入。',
      'err.teamPassword': '密码至少需要 8 位字符。',
      'err.teamLogin': '登录名只能包含字母、数字和 . _ @ + -，长度为 2–80 位。',
      'err.teamLoginRequired': '请填写登录名。',
      'err.teamBadCredentials': '登录名或密码不正确。',
      'err.teamLoginTaken': '该登录名已被使用，请换一个。',
      'err.teamInviteInvalid': '邀请码无效。',
      'err.teamInviteUsed': '邀请码已被使用。',
      'err.teamInviteExpired': '邀请码已过期。',
      'err.teamLastAdmin': '团队至少需要保留一名启用状态的管理员。',
      'err.teamForce': '团队已有聊天数据，确认覆盖后才能导入。',
      'err.teamConflict': '数据已被其他成员更新，请刷新后重试。',
      'err.teamForbidden': '当前账号没有执行此操作的权限。',
      'err.teamAuth': '登录已失效，请重新登录团队账号。',
      'err.teamNotFound': '未找到对应的数据，请刷新后重试。',
      'cases.untitled': '新客服',
      'cases.info': '聊天信息',
      'cases.hideInfo': '收起信息',
      'cases.saveInfo': '保存信息',
      'cases.infoSaved': '聊天信息已保存',
      'app.badgeTeam': '团队协作',
      'team.title': '团队协作',
      'team.mode.local': '本机模式',
      'team.mode.team': '团队协作模式',
      'team.serverUrl': '团队服务器地址',
      'team.serverUrlHint': '例如 http://192.168.1.20:7788',
      'team.saveServer': '保存地址',
      'team.saveServerOk': '服务器地址已保存',
      'team.switchToTeam': '切换到团队协作',
      'team.switchToLocal': '切换到本机模式',
      'team.modeChanged': '模式已切换',
      'team.modeDesc': '本机模式下数据只保存在这台电脑；团队协作模式下，聊天、订单、回复模板、知识库和设置保存在团队服务器，所有成员共享。',
      'team.notLoggedIn': '尚未登录团队账号。请登录，或用初始化令牌创建团队、用邀请码加入团队。',
      'team.loggedInAs': '已登录：{name}（{role}）',
      'team.logout': '退出登录',
      'team.loggedOut': '已退出团队登录',
      'team.role.admin': '管理员',
      'team.role.agent': '客服',
      'team.auth.login': '登录',
      'team.auth.bootstrap': '创建团队',
      'team.auth.invite': '邀请码加入',
      'team.loginName': '登录名',
      'team.password': '密码',
      'team.doLogin': '登录',
      'team.bootstrapToken': '初始化令牌（bootstrap token）',
      'team.teamName': '团队名称',
      'team.adminName': '管理员姓名',
      'team.doBootstrap': '创建团队并登录',
      'team.inviteCode': '邀请码',
      'team.yourName': '姓名',
      'team.doAcceptInvite': '接受邀请并登录',
      'team.bootstrapHint': '初始化令牌由团队服务器启动时生成，见服务器控制台或 README。',
      'team.teamInfo': '团队信息',
      'team.renameTeam': '团队名称',
      'team.saveTeamName': '保存团队名称',
      'team.members': '团队成员',
      'team.members.readonly': '仅管理员可以管理成员。',
      'team.member.name': '姓名',
      'team.member.login': '登录名',
      'team.member.role': '角色',
      'team.member.status': '状态',
      'team.member.statusActive': '启用',
      'team.member.statusDisabled': '已停用',
      'team.member.add': '添加成员',
      'team.member.addPassword': '初始密码',
      'team.member.disable': '停用',
      'team.member.enable': '启用',
      'team.member.reset': '重置密码',
      'team.member.newPassword': '新密码',
      'team.member.doReset': '确认重置',
      'team.member.added': '成员已添加',
      'team.member.updated': '成员已更新',
      'team.invites': '邀请码',
      'team.invite.role': '邀请角色',
      'team.invite.hours': '有效期（小时）',
      'team.invite.create': '生成邀请码',
      'team.invite.created': '邀请码已生成',
      'team.invite.code': '邀请码',
      'team.invite.copied': '邀请码已复制',
      'team.invite.delete': '删除',
      'team.invite.empty': '暂无有效邀请码',
      'team.invite.expires': '{time} 过期',
      'team.activity': '成员动态',
      'team.activity.load': '刷新动态',
      'team.activity.empty': '暂无动态',
      'team.import': '导入本机数据',
      'team.importHint': '把本机模式下的聊天、订单、回复模板、知识库和设置导入团队服务器，重复数据会跳过。',
      'team.importForce': '覆盖导入',
      'team.importForceConfirm': '确认覆盖团队数据',
      'team.importForceHint': '将用本机数据覆盖团队服务器上的全部聊天、订单、模板与知识库，此操作不可撤销。',
      'team.imported': '本机数据已导入',
      'team.unread': '未读 {count}',
      'team.assignee': '负责人',
      'team.unassigned': '未分配',
      'team.claim': '分配给我',
      'team.release': '取消分配',
      'team.assigneeChanged': '负责人已更新',
      'team.review.pending': '待审核',
      'team.review.published': '已发布',
      'team.review.rejected': '已驳回',
      'team.review.approve': '通过',
      'team.review.reject': '驳回',
      'team.review.approved': '已通过审核',
      'team.review.rejectedMsg': '已驳回',
      'team.reviewNote': '审核说明',
      'team.reviewed': '审核已提交',
      'team.reviewPendingHint': '你提交的修改需要管理员审核后才会生效。',
      'team.notLoggedInBanner': '当前处于团队协作模式，但尚未登录团队账号。',
      'team.connectionError': '团队服务器连接失败：{message}',
      'team.goSettings': '去设置',
      'team.openSettings': '打开设置',
    };

    const en = {
      'entry.label': 'Kaidun Support',
      'app.title': 'Kaidun Customer Care',
      'app.subtitle': 'Amazon US · FBM seller service desk',
      'app.badge': 'Local demo data · v1.0',
      'app.badgeLive': 'Local data · v1.0',
      'app.return': 'Back to chat',
      'app.refresh': 'Refresh',
      'app.loading': 'Loading the service desk…',
      'app.loadFailed': 'Failed to load: {message}',
      'app.refreshFailed': 'Refresh failed: {message}',
      'app.retry': 'Retry',
      'nav.dashboard': 'Dashboard',
      'nav.cases': 'Chat',
      'nav.orders': 'Orders & shipping',
      'nav.templates': 'Templates',
      'nav.knowledge': 'Knowledge',
      'nav.settings': 'Settings',
      'common.save': 'Save',
      'common.cancel': 'Cancel',
      'common.delete': 'Delete',
      'common.confirmDelete': 'Confirm delete',
      'common.new': 'New',
      'common.copy': 'Copy',
      'common.copied': 'Copied to clipboard',
      'common.copyFailed': 'Copy failed — please select the text and copy manually',
      'common.all': 'All',
      'common.loading': 'Working…',
      'common.auto': 'Auto-detect',
      'common.back': 'Back',
      'toast.error': 'Action failed: {message}',
      'dash.welcome': 'Hello, {name}',
      'dash.overview': 'Today is {date}. Here is your service overview.',
      'dash.stat.pendingCases': 'Pending chats',
      'dash.stat.highPriority': 'High priority',
      'dash.stat.pendingOrders': 'Orders to ship',
      'dash.stat.knowledge': 'Knowledge entries',
      'dash.urgent.title': 'Handle first',
      'dash.urgent.empty': 'No pending chats right now — well done.',
      'dash.ship.title': 'Shipping reminders',
      'dash.ship.empty': 'No orders waiting to ship.',
      'dash.ship.note': 'FBM orders must have a valid tracking number before the ship-by date.',
      'dash.quick.title': 'Quick actions',
      'dash.quick.newCase': 'New chat',
      'dash.quick.orders': 'View orders',
      'dash.quick.templates': 'Open templates',
      'dash.viewAll': 'View all',
      'status.open': 'Open',
      'status.pending': 'In progress',
      'status.replied': 'Replied',
      'status.closed': 'Closed',
      'prio.high': 'High',
      'prio.medium': 'Medium',
      'prio.low': 'Low',
      'type.late_shipment': 'Late shipment',
      'type.tracking': 'Tracking',
      'type.damaged': 'Damaged / wrong item',
      'type.return': 'Return',
      'type.cancel': 'Cancellation',
      'type.feedback': 'Feedback',
      'type.other': 'Other',
      'channel.email': 'Buyer message',
      'channel.amazon': 'Amazon inbox',
      'channel.phone': 'Phone note',
      'order.status.pending': 'Pending shipment',
      'order.status.shipped': 'Shipped',
      'order.status.delivered': 'Delivered',
      'order.status.returned': 'Returned',
      'cases.title': 'Customer service',
      'cases.count': '{count} total',
      'cases.search': 'Search subject, buyer, order id, messages…',
      'cases.searchMatch': 'Matched message: {text}',
      'cases.new': 'New chat',
      'cases.empty': 'No chats yet',
      'cases.emptyFiltered': 'No chats match the filters',
      'cases.selectHint': 'Select a chat on the left or click "New chat" to start',
      'cases.buyer': 'Buyer',
      'cases.order': 'Related order',
      'cases.orderNone': 'No related order',
      'cases.subject': 'Subject',
      'cases.message': 'Buyer message',
      'cases.sellerNote': 'Seller note',
      'cases.sellerNoteHint': 'Paste a screenshot (Ctrl+V), up to 4 images; optional. Sent together with the buyer message to the LLM when generating a reply suggestion.',
      'cases.channel': 'Channel',
      'cases.buyerName': 'Buyer name',
      'cases.buyerEmail': 'Buyer email',
      'cases.priority': 'Priority',
      'cases.type': 'Type',
      'cases.status': 'Status',
      'cases.thread': 'Chat history',
      'cases.roleBuyer': 'Buyer',
      'cases.roleSeller': 'Kaidun Support',
      'cases.reply': 'Reply',
      'cases.replyPlaceholder': 'Edit the AI reply draft, or type an English reply manually…',
      'cases.suggest': 'Draft reply',
      'cases.sending': 'Drafting…',
      'cases.send': 'Send',
      'cases.closeCase': 'Close chat',
      'cases.reopenCase': 'Reopen chat',
      'cases.copyReply': 'Copy reply',
      'cases.draftHint': 'Click "Draft reply": the plugin matches a reply template and knowledge base entries, then the LLM writes the final English draft for you to edit before saving.',
      'cases.aiDraft': 'AI draft built from the reply template and knowledge base',
      'cases.templateFallback': 'The LLM is unavailable; the draft was filled from the template and knowledge base',
      'cases.matchedTemplate': 'Template',
      'cases.matchedKnowledge': 'Knowledge',
      'cases.created': 'Chat created',
      'cases.overwriteDraft': 'The draft already has content. Generating a new suggestion will overwrite it. Continue?',
      'cases.discardDraft': 'Discard the chat you are creating?',
      'cases.saved': 'Chat updated',
      'cases.replyRecorded': 'Reply recorded in the chat',
      'cases.noteRecorded': 'Recorded as a seller note and generated a reply',
      'cases.suggestionReady': 'Reply draft ready',
      'cases.autoHint': 'Type and priority are detected from the content when left empty',
      'cases.image.remove': 'Remove image',
      'cases.image.retry': 'Retry recognition',
      'cases.image.alt': 'Buyer message screenshot',
    'cases.image.open': 'Open full-size image',
    'cases.image.close': 'Close preview',
      'cases.image.statusDone': 'recognized',
      'cases.image.statusFailed': 'recognition failed',
      'cases.image.hint': 'Paste a screenshot (Ctrl+V); if the message box is empty, the buyer message is recognized from the image to create the chat. Images are stored with the chat and sent to the LLM as context when generating a reply suggestion.',
      'cases.image.recognizing': 'Reading text from the image…',
      'cases.image.noImage': 'There are no images to recognize.',
      'cases.image.tooMany': 'You can add at most 4 images.',
      'cases.image.tooLarge': 'Each image must be {max} MB or smaller.',
      'cases.image.unsupported': 'Only PNG, JPEG, WEBP and GIF images are supported.',
      'cases.image.invalid': 'The image data is invalid. Paste or choose the image again.',
      'cases.image.readFailed': 'Could not read the image. Please try again.',
      'cases.image.noModel': 'No image-capable model is available. Enable a vision-capable model (for example the modlens bridge) in settings and retry.',
      'cases.image.empty': 'No text was recognized from the image. Try a clearer screenshot.',
      'cases.image.unavailable': 'Image recognition is not available in this DSH profile.',
      'cases.image.failed': 'Image recognition failed: {detail}',
      'cases.createTitle': 'New chat',
      'cases.required': 'Please fill in the buyer message',
      'cases.subjectHint': 'Leave blank and AI will generate a subject from the buyer message',
      'cases.noOrder': 'No related order',
    'cases.updatedAt': 'Updated {time}',
    'cases.sort': 'Sort',
    'cases.sortUpdated': 'Latest update',
    'cases.sortPriority': 'Priority',
      'cases.sortToggle': 'Toggle sort direction',
      'cases.select': 'Select chat',
      'cases.selectAll': 'Select all',
      'cases.selectNone': 'Clear selection',
      'cases.batchSelected': '{count} selected',
      'cases.batchStatus': 'Set status for selected',
      'cases.batchApply': 'Apply',
      'cases.batchClear': 'Clear selection',
      'cases.batchDone': 'Marked {count} chats as {status}',
      'cases.localNote': 'Replies are recorded in this local workbench only; they are not sent to Amazon Messages automatically. Copy the text and send it from Seller Central.',
      'cases.buyerPlaceholder': 'Type the buyer message and seller note here; the model drafts the reply from it (Ctrl+V pastes screenshots)…',
      'cases.inputLabel': 'Input',
      'cases.inputPlaceholder': 'Type a buyer message or a seller note; the model decides and writes the reply…',
      'cases.resizeHandle': 'Drag to resize the message box',
      'cases.notePlaceholder': 'Internal seller note for the AI (not shown to the buyer)…',
      'cases.buyerComposerHint': 'Latest buyer message; screenshots welcome',
      'cases.sellerNoteHint2': 'Internal only; used as context for the AI reply, never sent to the buyer',
      'cases.sendBuyerAndReply': 'Send and generate reply',
      'cases.sendBuyerOnly': 'Record only',
      'cases.generatingReply': 'Generating reply…',
      'cases.regenerate': 'Regenerate',
      'cases.replyDraft': 'Reply',
      'cases.draftBadge': 'AI reply',
      'cases.replyDraftReady': 'AI reply generated',
      'cases.buyerAdded': 'Buyer message recorded',
      'cases.replySent': 'Reply recorded; set the status manually',
      'cases.buyerRequired': 'Enter a message or paste screenshots',
      'cases.replyRequired': 'Enter the reply text first',
      'cases.composerHint': 'Your input is sent to the model together with the history, reply template and knowledge base',
      'cases.viewOrder': 'View order',
      'orders.title': 'Orders & shipping',
      'orders.count': '{count} orders',
      'orders.search': 'Search order id, product, buyer, tracking…',
      'orders.empty': 'No orders yet',
      'orders.emptyFiltered': 'No orders match the current filters',
      'orders.selectHint': 'Select an order to view or update shipping details',
      'orders.id': 'Order id',
      'orders.product': 'Product',
      'orders.asin': 'ASIN',
      'orders.sku': 'SKU',
      'orders.buyer': 'Buyer',
      'orders.qty': 'Qty',
      'orders.price': 'Amount',
      'orders.shipBy': 'Ship-by date',
      'orders.purchased': 'Purchased',
      'orders.carrier': 'Carrier',
      'orders.tracking': 'Tracking number',
      'orders.status': 'Fulfillment status',
      'orders.note': 'Internal note',
      'orders.save': 'Save shipping details',
      'orders.saved': 'Shipping details saved',
      'orders.copyTracking': 'Copy tracking number',
      'orders.trackingMissing': 'No tracking number yet',
      'orders.dueToday': 'Due today',
      'orders.dueIn': 'Due in {days} day(s)',
      'orders.overdue': '{days} day(s) overdue',
      'orders.placeholderCarrier': 'e.g. USPS / UPS / FedEx',
      'orders.placeholderTracking': 'Enter tracking number',
      'orders.feedbackHint': 'Buyer feedback',
      'orders.relatedCases': 'Related chats',
      'tpl.title': 'Reply templates',
      'tpl.count': '{count} templates',
      'tpl.search': 'Search template name, category, subject…',
      'tpl.new': 'New template',
      'tpl.empty': 'No templates yet',
      'tpl.selectHint': 'Select a template to view or edit',
      'tpl.name': 'Template name',
      'tpl.category': 'Category',
      'tpl.subject': 'Email subject',
      'tpl.body': 'Body',
      'tpl.variables': 'Variables (click to insert into the body)',
      'tpl.save': 'Save template',
      'tpl.saved': 'Template saved',
      'tpl.deleted': 'Template deleted',
      'tpl.deleteConfirm': 'Delete this template?',
      'tpl.copyBody': 'Copy body',
      'tpl.copySubject': 'Copy subject',
      'tpl.unknown': 'Uncategorized',
      'tpl.required': 'Name, subject and body are required',
      'kb.title': 'Knowledge base',
      'kb.count': '{count} entries',
      'kb.search': 'Search title, keywords, content…',
      'kb.new': 'New entry',
      'kb.empty': 'No knowledge entries yet',
      'kb.selectHint': 'Select an entry to view or edit',
      'kb.entryTitle': 'Title',
      'kb.category': 'Category',
      'kb.keywords': 'Keywords (comma separated)',
      'kb.content': 'Content',
      'kb.save': 'Save entry',
      'kb.saved': 'Knowledge entry saved',
      'kb.deleted': 'Knowledge entry deleted',
      'kb.deleteConfirm': 'Delete this entry?',
      'kb.unknown': 'Uncategorized',
      'kb.required': 'Title and content are required',
      'set.title': 'Service settings',
      'set.storeName': 'Store name',
      'set.sellerName': 'Seller signature name',
      'set.supportEmail': 'Support email',
      'set.signature': 'Email signature',
      'set.handlingDays': 'Default handling time (business days)',
      'set.returnDays': 'Return window (days)',
      'set.defaultLanguage': 'Default reply language',
      'set.langEn': 'English',
      'set.langZh': 'Chinese',
      'set.save': 'Save settings',
      'set.saved': 'Settings saved',
      'set.dataDir': 'Local data directory',
      'set.noteTitle': 'About this version',
      'set.note': 'This plugin is a local service desk: chats, orders, reply templates and knowledge are stored in the data directory of this DSH profile. It does not connect to or sync with Amazon Seller Central. Ship FBM orders and send buyer messages in Seller Central, then record tracking numbers and replies here. A future version can integrate SP-API for automatic sync.',
      'set.demo': 'Demo data is included and can be edited or used freely.',
      'set.langHint': 'Replies to Amazon US buyers are always drafted in English.',
      'set.invalidHandling': 'Handling time must be a whole number of days between 0 and 30.',
      'set.invalidReturn': 'Return window must be a whole number of days between 0 and 120.',
      'set.workflowTitle': 'Typical FBM service flow',
      'set.workflow1': '1. A buyer message arrives → create or update a chat in the Workbench.',
      'set.workflow2': '2. Click "Draft reply" → the plugin matches template and knowledge, the LLM writes an English draft → check, edit and save the reply.',
      'set.workflow3': '3. After shipping, upload carrier and tracking number in Orders & shipping.',
      'err.caseNotFound': 'Chat {detail} was not found. It may have been removed or updated.',
      'err.orderNotFound': 'Order {detail} was not found.',
      'err.templateNotFound': 'Reply template {detail} was not found.',
      'err.knowledgeNotFound': 'Knowledge entry {detail} was not found.',
      'err.required': 'Required field is missing: {detail}',
      'err.tooLong': '{detail} is too long (max {max} characters).',
      'err.invalidOption': 'The selected value for {detail} is not valid. Please choose again.',
      'err.invalidType': 'Field {detail} has an invalid format.',
      'err.handlingDays': 'Handling time must be a whole number of days between 0 and 30.',
      'err.returnDays': 'Return window must be a whole number of days between 0 and 120.',
      'err.noFields': 'There are no changes to save.',
      'err.tags': 'Tags have an invalid format.',
      'err.server': 'The service is temporarily unavailable (status {status}). Please try again.',
      'err.network': 'Cannot reach the local service. Check your connection and try again.',
      'err.unknown': 'The action failed. Please try again.',
      'err.unknownDetail': 'The action failed: {detail}',
      'err.teamToken': 'The bootstrap token is invalid. Check that it matches the token printed when the team server started.',
      'err.teamInitialized': 'The team is already initialized. Log in or join with an invite code instead.',
      'err.teamPassword': 'The password must be at least 8 characters.',
      'err.teamLogin': 'The login may only contain letters, numbers and . _ @ + - (2–80 characters).',
      'err.teamLoginRequired': 'Please enter a login name.',
      'err.teamBadCredentials': 'The login name or password is incorrect.',
      'err.teamLoginTaken': 'That login name is already in use.',
      'err.teamInviteInvalid': 'The invite code is invalid.',
      'err.teamInviteUsed': 'The invite code has already been used.',
      'err.teamInviteExpired': 'The invite code has expired.',
      'err.teamLastAdmin': 'The team must keep at least one active administrator.',
      'err.teamForce': 'The team already has chat data. Confirm the overwrite before importing.',
      'err.teamConflict': 'The data was updated by another member. Refresh and try again.',
      'err.teamForbidden': 'Your account does not have permission to do that.',
      'err.teamAuth': 'Your session has expired. Log in to the team again.',
      'err.teamNotFound': 'The item was not found. Refresh and try again.',
      'cases.untitled': 'New chat',
      'cases.info': 'Chat info',
      'cases.hideInfo': 'Hide info',
      'cases.saveInfo': 'Save info',
      'cases.infoSaved': 'Chat info saved',
      'app.badgeTeam': 'Team workspace',
      'team.title': 'Team collaboration',
      'team.mode.local': 'Local mode',
      'team.mode.team': 'Team mode',
      'team.serverUrl': 'Team server URL',
      'team.serverUrlHint': 'e.g. http://192.168.1.20:7788',
      'team.saveServer': 'Save URL',
      'team.saveServerOk': 'Server URL saved',
      'team.switchToTeam': 'Switch to team mode',
      'team.switchToLocal': 'Switch to local mode',
      'team.modeChanged': 'Mode changed',
      'team.modeDesc': 'Local mode keeps data on this computer only. Team mode stores chats, orders, reply templates, knowledge and settings on the team server so every member shares them.',
      'team.notLoggedIn': 'Not signed in to a team yet. Sign in, create a team with the bootstrap token, or join with an invite code.',
      'team.loggedInAs': 'Signed in as {name} ({role})',
      'team.logout': 'Sign out',
      'team.loggedOut': 'Signed out of the team',
      'team.role.admin': 'Admin',
      'team.role.agent': 'Agent',
      'team.auth.login': 'Sign in',
      'team.auth.bootstrap': 'Create team',
      'team.auth.invite': 'Join with invite',
      'team.loginName': 'Login',
      'team.password': 'Password',
      'team.doLogin': 'Sign in',
      'team.bootstrapToken': 'Bootstrap token',
      'team.teamName': 'Team name',
      'team.adminName': 'Admin name',
      'team.doBootstrap': 'Create team and sign in',
      'team.inviteCode': 'Invite code',
      'team.yourName': 'Your name',
      'team.doAcceptInvite': 'Accept invite and sign in',
      'team.bootstrapHint': 'The bootstrap token is printed by the team server on first start. See the server console or README.',
      'team.teamInfo': 'Team info',
      'team.renameTeam': 'Team name',
      'team.saveTeamName': 'Save team name',
      'team.members': 'Team members',
      'team.members.readonly': 'Only admins can manage members.',
      'team.member.name': 'Name',
      'team.member.login': 'Login',
      'team.member.role': 'Role',
      'team.member.status': 'Status',
      'team.member.statusActive': 'Active',
      'team.member.statusDisabled': 'Disabled',
      'team.member.add': 'Add member',
      'team.member.addPassword': 'Initial password',
      'team.member.disable': 'Disable',
      'team.member.enable': 'Enable',
      'team.member.reset': 'Reset password',
      'team.member.newPassword': 'New password',
      'team.member.doReset': 'Confirm reset',
      'team.member.added': 'Member added',
      'team.member.updated': 'Member updated',
      'team.invites': 'Invite codes',
      'team.invite.role': 'Invite role',
      'team.invite.hours': 'Valid (hours)',
      'team.invite.create': 'Create invite',
      'team.invite.created': 'Invite created',
      'team.invite.code': 'Invite code',
      'team.invite.copied': 'Invite code copied',
      'team.invite.delete': 'Delete',
      'team.invite.empty': 'No active invites',
      'team.invite.expires': 'Expires {time}',
      'team.activity': 'Team activity',
      'team.activity.load': 'Refresh activity',
      'team.activity.empty': 'No activity yet',
      'team.import': 'Import local data',
      'team.importHint': 'Import local chats, orders, templates, knowledge and settings into the team server. Duplicates are skipped.',
      'team.importForce': 'Overwrite import',
      'team.importForceConfirm': 'Confirm overwrite',
      'team.importForceHint': 'Replaces all team conversations, orders, templates and knowledge with local data. This cannot be undone.',
      'team.imported': 'Local data imported',
      'team.unread': '{count} unread',
      'team.assignee': 'Assignee',
      'team.unassigned': 'Unassigned',
      'team.claim': 'Assign to me',
      'team.release': 'Unassign',
      'team.assigneeChanged': 'Assignee updated',
      'team.review.pending': 'Pending review',
      'team.review.published': 'Published',
      'team.review.rejected': 'Rejected',
      'team.review.approve': 'Approve',
      'team.review.reject': 'Reject',
      'team.review.approved': 'Approved',
      'team.review.rejectedMsg': 'Rejected',
      'team.reviewNote': 'Review note',
      'team.reviewed': 'Review submitted',
      'team.reviewPendingHint': 'Your changes take effect after an admin approves them.',
      'team.notLoggedInBanner': 'Team mode is on, but no team account is signed in.',
      'team.connectionError': 'Team server connection failed: {message}',
      'team.goSettings': 'Go to settings',
      'team.openSettings': 'Open settings',
    };

    const C = {
      bg: 'var(--dsw-alias-bg-base)',
      layer: 'var(--dsw-alias-bg-layer-2)',
      hover: 'var(--dsw-alias-interactive-bg-hover)',
      border: 'var(--dsw-alias-border-l2)',
      borderSoft: 'var(--dsw-alias-border-l1)',
      focus: 'var(--dsw-alias-border-focus)',
      text: 'var(--dsw-alias-label-primary)',
      text2: 'var(--dsw-alias-label-secondary)',
      text3: 'var(--dsw-alias-label-tertiary)',
      brand: 'var(--dsw-alias-brand-primary)',
      onBrand: 'var(--dsw-alias-label-primary-foreground)',
      primaryBg: 'var(--dsw-alias-button-primary-fill)',
      primaryHover: 'var(--dsw-alias-button-primary-hover)',
      error: 'var(--dsw-alias-state-error-primary)',
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      idle: 'var(--dsw-alias-state-idle-primary)',
      overlay: 'var(--dsw-alias-bg-layer-1, #1c1c1e)',
      mask: 'var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.45))',
    };

    const NAV = [
      { id: 'dashboard', labelKey: 'nav.dashboard' },
      { id: 'orders', labelKey: 'nav.orders' },
      { id: 'templates', labelKey: 'nav.templates' },
      { id: 'knowledge', labelKey: 'nav.knowledge' },
      { id: 'settings', labelKey: 'nav.settings' },
    ];

    function pad2(value) {
      return String(value).padStart(2, '0');
    }

    function fmtTime(iso) {
      if (!iso) return '';
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return String(iso);
      const now = new Date();
      const sameYear = date.getFullYear() === now.getFullYear();
      const head = sameYear ? `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` : `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
      return `${head} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    }

    function fmtToday() {
      const date = new Date();
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
    }

    function daysUntil(dateStr) {
      if (!dateStr) return null;
      const target = new Date(`${dateStr}T00:00:00`);
      if (Number.isNaN(target.getTime())) return null;
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return Math.round((target.getTime() - today.getTime()) / 86400000);
    }

    function dueInfo(t, shipByDate) {
      const days = daysUntil(shipByDate);
      if (days === null) return null;
      if (days < 0) return { text: t('orders.overdue', { days: -days }), color: C.error };
      if (days === 0) return { text: t('orders.dueToday'), color: C.warn };
      return { text: t('orders.dueIn', { days }), color: days <= 1 ? C.warn : C.text2 };
    }

    function extractMessage(t, error) {
      const message = String((error && error.message) || error || '');
      if (/^(?:No images were provided|Too many images|Image is too large|Unsupported image type|Image data is invalid|No image-capable model is configured|Image recognition is not available in this profile|No text was recognized from the image|Image recognition failed:)/u.test(message)) {
        return extractOcrError(t, error);
      }
      const patterns = [
        [/^Bootstrap token is missing or invalid\.?$/, 'err.teamToken'],
        [/^The team has already been initialized\.?$/, 'err.teamInitialized'],
        [/^password must be at least 8 characters\.?$/, 'err.teamPassword'],
        [/^login may only contain letters, numbers, \. _ @ \+ - \(2-80 characters\)\.?$/, 'err.teamLogin'],
        [/^login is required\.?$/, 'err.teamLoginRequired'],
        [/^Login or password is incorrect\.?$/, 'err.teamBadCredentials'],
        [/^That login is already in use\.?$/, 'err.teamLoginTaken'],
        [/^Invite code is invalid\.?$/, 'err.teamInviteInvalid'],
        [/^Invite code has already been used\.?$/, 'err.teamInviteUsed'],
        [/^Invite code has expired\.?$/, 'err.teamInviteExpired'],
        [/^The last admin cannot be (?:demoted|disabled)\.?$/, 'err.teamLastAdmin'],
        [/^Team already has conversation data\..*$/, 'err.teamForce'],
        [/^Administrator permission is required\.?$/, 'err.teamForbidden'],
        [/^Session is not valid\.?$/, 'err.teamAuth'],
        [/^(?:Conversation|Order) was updated by another member\..*$/, 'err.teamConflict'],
        [/^(?:Message|Member|Invite|Attachment)(?: file)? was not found\.?$/, 'err.teamNotFound'],
        [/^Case (.+?) was not found\.?$/, 'err.caseNotFound'],
        [/^Conversation (.+?) was not found\.?$/, 'err.caseNotFound'],
        [/^Order (.+?) was not found\.?$/, 'err.orderNotFound'],
        [/^Template (.+?) was not found\.?$/, 'err.templateNotFound'],
        [/^Knowledge entry (.+?) was not found\.?$/, 'err.knowledgeNotFound'],
        [/^(.+?) is required\.?$/, 'err.required'],
        [/^(.+?) is too long \(max (\d+) characters\)\.?$/, 'err.tooLong'],
        [/^(.+?) must be one of: .+$/, 'err.invalidOption'],
        [/^(.+?) must be a string\.?$/, 'err.invalidType'],
        [/^handlingDays must be a number between 0 and 30\.?$/, 'err.handlingDays'],
        [/^returnDays must be a number between 0 and 120\.?$/, 'err.returnDays'],
        [/^No updatable fields were provided\.?$/, 'err.noFields'],
        [/^tags must be an array of strings\.?$/, 'err.tags'],
        [/^Invalid response \((\d+)\)$/, 'err.server'],
        [/^Request failed \((\d+)\)$/, 'err.server'],
        [/^Failed to fetch$/, 'err.network'],
      ];
      for (const [pattern, key] of patterns) {
        const match = message.match(pattern);
        if (match) return key === 'err.server' ? t(key, { status: match[1] }) : t(key, { detail: match[1], max: match[2] });
      }
      if (message) console.warn('[kaidun-cs]', message);
      return message ? t('err.unknownDetail', { detail: message }) : t('err.unknown');
    }

    function extractOcrError(t, error) {
      const message = String((error && error.message) || error || '');
      const patterns = [
        [/^No images were provided\.?$/, 'cases.image.noImage'],
        [/^Too many images \(max \d+\)\.?$/, 'cases.image.tooMany'],
        [/^Image is too large \(max (\d+) MB\)\.?$/, 'cases.image.tooLarge'],
        [/^Unsupported image type: .+$/, 'cases.image.unsupported'],
        [/^Image data is invalid\.?$/, 'cases.image.invalid'],
        [/^No image-capable model is configured\.?$/, 'cases.image.noModel'],
        [/^Image recognition is not available in this profile\.?$/, 'cases.image.unavailable'],
        [/^No text was recognized from the image\.?$/, 'cases.image.empty'],
        [/^Image recognition failed: (.+)$/, 'cases.image.failed'],
      ];
      for (const [pattern, key] of patterns) {
        const match = message.match(pattern);
        if (!match) continue;
        if (key === 'cases.image.tooLarge') return t(key, { max: match[1] });
        if (key === 'cases.image.failed') return t(key, { detail: match[1] });
        return t(key);
      }
      if (message === 'Failed to fetch') return t('err.network');
      const serverStatus = /^(?:Request failed|Invalid response) \((\d+)\)$/u.exec(message);
      if (serverStatus) return t('err.server', { status: serverStatus[1] });
      if (message) return t('cases.image.failed', { detail: message });
      return t('cases.image.failed', { detail: t('err.unknown') });
    }

    function readImageAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read the image. Please try again.'));
        reader.readAsDataURL(file);
      });
    }

    async function copyText(text) {
      const value = String(text === undefined || text === null ? '' : text);
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(value);
          return;
        } catch (error) {
          // fall back to the legacy copy command below
        }
      }
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      try {
        area.select();
        const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
        if (!ok) throw new Error('copy failed');
      } finally {
        document.body.removeChild(area);
      }
    }

    async function requestJson(url, options) {
      const response = await fetch(url, options);
      let json = null;
      try {
        json = await response.json();
      } catch (error) {
        throw new Error(`Invalid response (${response.status})`);
      }
      if (!response.ok || !json || json.ok === false) {
        throw new Error(json && json.error ? json.error : `Request failed (${response.status})`);
      }
      return json;
    }

    async function fetchState() {
      const json = await requestJson(`${API}/state`, { credentials: 'same-origin', cache: 'no-store' });
      return json.data;
    }

    async function postAction(action, payload) {
      return requestJson(`${API}/action`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, payload: payload || {} }),
      });
    }

    // ---------- primitives ----------

    function PanelButton({ children, onClick, primary, danger, disabled, small, title, style }) {
      const [hovered, setHovered] = useState(false);
      const on = hovered && !disabled;
      return h(
        'button',
        {
          type: 'button',
          title,
          onClick,
          disabled,
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            height: small ? 26 : 30,
            padding: small ? '0 9px' : '0 12px',
            boxSizing: 'border-box',
            borderRadius: 8,
            border: primary ? '1px solid transparent' : `1px solid ${C.border}`,
            background: primary ? `var(${on ? '--dsw-alias-button-primary-hover' : '--dsw-alias-button-primary-fill'})` : on ? C.hover : 'transparent',
            color: primary ? C.onBrand : danger ? C.error : C.text2,
            fontFamily: 'inherit',
            fontSize: small ? 12 : 12.5,
            fontWeight: primary ? 600 : 500,
            lineHeight: 1,
            whiteSpace: 'nowrap',
            cursor: disabled ? 'default' : 'pointer',
            opacity: disabled ? 0.45 : 1,
            transition: 'background-color 120ms ease, color 120ms ease',
            ...style,
          },
        },
        children,
      );
    }

    function Chip({ children, color, border }) {
      return h(
        'span',
        {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            padding: '2px 8px',
            borderRadius: 999,
            fontSize: 11,
            lineHeight: '16px',
            fontWeight: 500,
            whiteSpace: 'nowrap',
            color: color || C.text2,
            border: `1px solid ${border || C.border}`,
            background: 'transparent',
            boxSizing: 'border-box',
          },
        },
        children,
      );
    }

    function Card({ title, actions, children, style }) {
      const head = title || actions;
      return h(
        'section',
        {
          style: {
            background: C.layer,
            border: `1px solid ${C.border}`,
            borderRadius: 12,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            minWidth: 0,
            boxSizing: 'border-box',
            ...style,
          },
        },
        head
          ? h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minHeight: 22 } },
              title ? h('h3', { style: { margin: 0, fontSize: 13.5, fontWeight: 700, lineHeight: '20px', flex: '1 1 auto' } }, title) : h('span', { style: { flex: 1 } }),
              actions || null,
            )
          : null,
        children,
      );
    }

    function EmptyState({ text }) {
      return h('div', { style: { padding: '24px 12px', textAlign: 'center', fontSize: 12.5, color: C.text3, lineHeight: 1.7 } }, text);
    }

    function Field({ label, children, hint }) {
      return h(
        'label',
        { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } },
        h('span', { style: { fontSize: 12, color: C.text2, fontWeight: 500 } }, label),
        children,
        hint ? h('span', { style: { fontSize: 11.5, color: C.text3, lineHeight: 1.5 } }, hint) : null,
      );
    }

    function TextInput({ value, onChange, placeholder, type, disabled, ariaLabel, monospace, inputRef, autoFocus }) {
      const [focused, setFocused] = useState(false);
      return h('input', {
        type: type || 'text',
        ref: inputRef,
        autoFocus: Boolean(autoFocus),
        value: value === undefined || value === null ? '' : value,
        placeholder,
        disabled,
        'aria-label': ariaLabel,
        onChange: event => onChange(event.target.value),
        onFocus: () => setFocused(true),
        onBlur: () => setFocused(false),
        style: {
          height: 30,
          width: '100%',
          boxSizing: 'border-box',
          padding: '0 10px',
          borderRadius: 8,
          border: `1px solid ${focused ? C.focus : C.border}`,
          background: C.bg,
          color: C.text,
          fontFamily: monospace ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' : 'inherit',
          fontSize: monospace ? 12 : 12.5,
          outline: 'none',
        },
      });
    }

    function TextArea({ value, onChange, placeholder, minHeight, ariaLabel, mono, inputRef, onPaste, onKeyDown, height }) {
      const [focused, setFocused] = useState(false);
      return h('textarea', {
        ref: inputRef,
        value: value === undefined || value === null ? '' : value,
        placeholder,
        'aria-label': ariaLabel,
        spellCheck: false,
        onChange: event => onChange(event.target.value),
        onPaste,
        onKeyDown,
        onFocus: () => setFocused(true),
        onBlur: () => setFocused(false),
        style: {
          width: '100%',
          boxSizing: 'border-box',
          minHeight: minHeight || 120,
          ...(height ? { height } : {}),
          resize: 'vertical',
          padding: '9px 11px',
          borderRadius: 8,
          border: `1px solid ${focused ? C.focus : C.border}`,
          background: C.bg,
          color: C.text,
          fontFamily: mono ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' : 'inherit',
          fontSize: mono ? 12.5 : 13,
          lineHeight: 1.6,
          outline: 'none',
        },
      });
    }

    function SelectInput({ value, onChange, options, ariaLabel, style, disabled }) {
      const [focused, setFocused] = useState(false);
      return h(
        'select',
        {
          disabled: Boolean(disabled),
          value: value === undefined || value === null ? '' : value,
          'aria-label': ariaLabel,
          onChange: event => onChange(event.target.value),
          onFocus: () => setFocused(true),
          onBlur: () => setFocused(false),
          style: {
            height: 30,
            boxSizing: 'border-box',
            padding: '0 8px',
            borderRadius: 8,
            border: `1px solid ${focused ? C.focus : C.border}`,
            background: C.bg,
            color: C.text,
            fontFamily: 'inherit',
            fontSize: 12.5,
            outline: 'none',
            cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled ? 0.72 : 1,
            ...style,
          },
        },
        options.map(option => h('option', { key: option.value, value: option.value }, option.label)),
      );
    }

    function RowButton({ onClick, children, style }) {
      const [hovered, setHovered] = useState(false);
      return h(
        'button',
        {
          type: 'button',
          onClick,
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            width: '100%',
            boxSizing: 'border-box',
            padding: '8px 10px',
            borderRadius: 8,
            border: `1px solid ${C.borderSoft}`,
            background: hovered ? C.hover : 'transparent',
            color: 'inherit',
            fontFamily: 'inherit',
            fontSize: 12.5,
            textAlign: 'left',
            cursor: 'pointer',
            ...style,
          },
        },
        children,
      );
    }

    function StatusPill({ t, status }) {
      const color = status === 'open' ? C.warn : status === 'pending' ? C.brand : status === 'replied' ? C.ok : C.text3;
      return h(Chip, { color, border: color }, t(`status.${status}`));
    }

    function OrderStatusPill({ t, status }) {
      const color = status === 'pending' ? C.warn : status === 'shipped' ? C.brand : status === 'delivered' ? C.ok : C.error;
      return h(Chip, { color, border: color }, t(`order.status.${status}`));
    }

    function PriorityTag({ t, priority }) {
      const color = priority === 'high' ? C.error : priority === 'medium' ? C.warn : C.text3;
      return h(
        'span',
        { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color, whiteSpace: 'nowrap' } },
        h('span', { style: { width: 6, height: 6, borderRadius: 999, background: color, display: 'inline-block' } }),
        t(`prio.${priority}`),
      );
    }

    function ReviewChip({ t, status }) {
      if (!status) return null;
      const color = status === 'rejected' ? C.error : status === 'pending' ? C.warn : C.text3;
      return h(Chip, { color, border: color }, t(`team.review.${status === 'rejected' ? 'rejected' : status === 'pending' ? 'pending' : 'published'}`));
    }

    function ImageLightbox({ t, src, alt, onClose }) {
      useEffect(() => {
        if (!src) return undefined;
        const onKeyDown = event => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
      }, [src]);
      if (!src) return null;
      return h(
        'div',
        {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('cases.image.open'),
          onClick: onClose,
          style: {
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(0, 0, 0, 0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            boxSizing: 'border-box',
            cursor: 'zoom-out',
          },
        },
        h('img', {
          src,
          alt: alt || t('cases.image.alt'),
          onClick: event => event.stopPropagation(),
          style: {
            maxWidth: '92vw',
            maxHeight: '88vh',
            objectFit: 'contain',
            display: 'block',
            borderRadius: 8,
            border: `1px solid ${C.border}`,
            background: C.bg,
            boxShadow: '0 12px 40px rgba(0, 0, 0, 0.5)',
            cursor: 'default',
          },
        }),
        h(
          'button',
          {
            type: 'button',
            title: t('cases.image.close'),
            'aria-label': t('cases.image.close'),
            onClick: event => {
              event.stopPropagation();
              onClose();
            },
            style: {
              position: 'absolute',
              top: 14,
              right: 16,
              width: 30,
              height: 30,
              borderRadius: 15,
              border: '1px solid rgba(255, 255, 255, 0.35)',
              background: 'rgba(0, 0, 0, 0.55)',
              color: '#fff',
              fontSize: 18,
              lineHeight: '28px',
              cursor: 'pointer',
              padding: 0,
            },
          },
          '×',
        ),
      );
    }

    function ChatImageGrid({ t, images }) {
      const [preview, setPreview] = useState(null);
      const list = Array.isArray(images) ? images.filter(image => image && typeof image.id === 'string' && image.id) : [];
      if (list.length === 0) return null;
      return h(
        React.Fragment,
        null,
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
          list.map(image =>
            h(
              'button',
              {
                key: image.id,
                type: 'button',
                title: t('cases.image.open'),
                'aria-label': t('cases.image.open'),
                onClick: () => setPreview({ src: caseImageUrl(image.id), alt: image.name || t('cases.image.alt') }),
                style: { display: 'inline-flex', padding: 0, border: 'none', background: 'none', lineHeight: 0, cursor: 'zoom-in' },
              },
              h('img', {
                src: caseImageUrl(image.id),
                alt: image.name || t('cases.image.alt'),
                style: {
                  maxWidth: 200,
                  maxHeight: 150,
                  borderRadius: 8,
                  border: `1px solid ${C.borderSoft}`,
                  objectFit: 'cover',
                  display: 'block',
                  background: C.bg,
                },
              }),
            ),
          ),
        ),
        preview ? h(ImageLightbox, { t, src: preview.src, alt: preview.alt, onClose: () => setPreview(null) }) : null,
      );
    }

    function MessageBubble({ t, message }) {
      const buyer = message.role === 'buyer';
      const images = Array.isArray(message.images)
        ? message.images.filter(image => image && typeof image.id === 'string' && image.id)
        : [];
      const hasText = typeof message.text === 'string' && message.text.length > 0;
      const note = message.sellerNote && typeof message.sellerNote === 'object' ? message.sellerNote : null;
      const noteText = note && typeof note.text === 'string' ? note.text : '';
      const noteImages = note && Array.isArray(note.images)
        ? note.images.filter(image => image && typeof image.id === 'string' && image.id)
        : [];
      const roleLabel = buyer ? t('cases.roleBuyer') : t('cases.roleSeller');
      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: buyer ? 'row-reverse' : 'row',
            alignItems: 'flex-start',
            gap: 8,
            width: '100%',
            boxSizing: 'border-box',
          },
        },
        buyer
          ? null
          : h(
              'span',
              {
                style: {
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: C.hover,
                  border: `1px solid ${C.brand}`,
                  color: C.brand,
                  fontSize: 10,
                  fontWeight: 700,
                  flex: '0 0 auto',
                  marginTop: 2,
                },
              },
              'AI',
            ),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 4, alignItems: buyer ? 'flex-end' : 'flex-start', minWidth: 0, maxWidth: '86%' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: C.text3 } },
            h('span', null, `${roleLabel} · ${fmtTime(message.at)}`),
          ),
          h(
            'div',
            {
              style: {
                maxWidth: '100%',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '10px 13px',
                borderRadius: buyer ? '12px 4px 12px 12px' : '4px 12px 12px 12px',
                border: `1px solid ${buyer ? C.border : C.border}`,
                background: buyer ? C.hover : C.layer,
                color: C.text,
                fontSize: 13,
                lineHeight: 1.65,
                boxSizing: 'border-box',
                wordBreak: 'break-word',
              },
            },
            h(ChatImageGrid, { t, images }),
            hasText ? h('div', { style: { whiteSpace: 'pre-wrap' } }, message.text) : null,
            noteText || noteImages.length > 0
              ? h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                      padding: '7px 9px',
                      borderRadius: 8,
                      border: `1px solid ${C.borderSoft}`,
                      background: C.bg,
                    },
                  },
                  h('span', { style: { fontSize: 10.5, fontWeight: 600, color: C.text3 } }, t('cases.sellerNote')),
                  h(ChatImageGrid, { t, images: noteImages }),
                  noteText ? h('span', { style: { fontSize: 12, color: C.text2, whiteSpace: 'pre-wrap', lineHeight: 1.55 } }, noteText) : null,
                )
              : null,
          ),
        ),
      );
    }

    // ---------- dashboard (conversation workbench) ----------

    function DashboardPage({ t, data, actions, selectedId }) {
      const conversations = Array.isArray(data.conversations) ? data.conversations : [];
      const pending = conversations.filter(item => item.status === 'open' || item.status === 'pending');
      const high = pending.filter(item => item.priority === 'high');
      const pendingOrders = data.orders.filter(order => order.status === 'pending');
      const stats = [
        { label: t('dash.stat.pendingCases'), value: pending.length, color: C.warn },
        { label: t('dash.stat.highPriority'), value: high.length, color: C.error },
        { label: t('dash.stat.pendingOrders'), value: pendingOrders.length, color: C.brand },
        { label: t('dash.stat.knowledge'), value: data.knowledge.length, color: C.ok },
      ];

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', justifyContent: 'space-between' } },
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 2, flex: '1 1 220px', minWidth: 0 } },
            h('h2', { style: { margin: 0, fontSize: 18, fontWeight: 700, lineHeight: '26px' } }, t('dash.welcome', { name: data.settings.sellerName || data.settings.storeName || 'Kaidun' })),
            h('p', { style: { margin: 0, fontSize: 12.5, color: C.text2 } }, t('dash.overview', { date: fmtToday() })),
          ),
          h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
            stats.map((stat, index) =>
              h(
                'div',
                {
                  key: index,
                  style: { background: C.layer, border: `1px solid ${C.border}`, borderRadius: 10, padding: '7px 12px', minWidth: 92, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 2 },
                },
                h('span', { style: { fontSize: 11, color: C.text2 } }, stat.label),
                h('span', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                  h('span', { style: { fontSize: 19, fontWeight: 700, lineHeight: '24px', color: C.text } }, String(stat.value)),
                  h('span', { style: { height: 3, width: 20, borderRadius: 999, background: stat.color } }),
                ),
              ),
            ),
          ),
        ),
        h(CasesPage, { t, data, selectedId, actions }),
      );
    }

    // ---------- cases ----------

    function CaseListItem({ t, caseItem, active, selected, onToggleSelect, onClick, matchText }) {
      const [hovered, setHovered] = useState(false);
      return h(
        'div',
        { style: { display: 'flex', alignItems: 'stretch', gap: 4 } },
        h(
          'button',
          {
            type: 'button',
            role: 'checkbox',
            'aria-checked': Boolean(selected),
            'aria-label': t('cases.select'),
            title: t('cases.select'),
            onClick: event => {
              event.stopPropagation();
              onToggleSelect();
            },
            style: {
              flex: '0 0 auto',
              width: 26,
              boxSizing: 'border-box',
              borderRadius: 8,
              border: `1px solid ${selected ? C.brand : C.border}`,
              background: selected ? C.brand : C.bg,
              color: selected ? C.onBrand : C.text2,
              fontFamily: 'inherit',
              fontSize: 12,
              lineHeight: 1,
              cursor: 'pointer',
            },
          },
          selected ? '✓' : '',
        ),
        h(
          'button',
          {
            type: 'button',
            onClick,
            onMouseEnter: () => setHovered(true),
            onMouseLeave: () => setHovered(false),
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              flex: '1 1 auto',
              minWidth: 0,
              boxSizing: 'border-box',
              textAlign: 'left',
              padding: '10px 12px',
              borderRadius: 10,
              border: `1px solid ${active ? C.brand : hovered ? C.focus : C.border}`,
              background: active ? C.hover : C.layer,
              fontFamily: 'inherit',
              color: C.text,
              cursor: 'pointer',
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('span', { style: { fontSize: 11, color: C.text3 } }, caseItem.id),
            h(PriorityTag, { t, priority: caseItem.priority }),
            Number(caseItem.unreadCount) > 0 ? h(Chip, { color: C.brand, border: C.brand }, t('team.unread', { count: caseItem.unreadCount })) : null,
            h('span', { style: { flex: 1 } }),
            h(StatusPill, { t, status: caseItem.status }),
          ),
          h(
            'span',
            { title: caseItem.subject, style: { fontSize: 13, fontWeight: 600, lineHeight: '18px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
            caseItem.subject,
          ),
          matchText
            ? h(
                'span',
                { style: { fontSize: 11.5, color: C.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                t('cases.searchMatch', { text: matchText }),
              )
            : null,
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0 } },
            h(
              'span',
              { style: { fontSize: 11.5, color: C.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } },
              `${caseItem.buyerName || '—'} · ${caseItem.orderId || '—'}${caseItem.assigneeName ? ` · ${caseItem.assigneeName}` : ''}`,
            ),
            h(
              'span',
              {
                title: caseItem.updatedAt || '',
                style: { fontSize: 11, color: C.text3, whiteSpace: 'nowrap', flex: '0 0 auto' },
              },
              caseItem.updatedAt ? t('cases.updatedAt', { time: fmtTime(caseItem.updatedAt) }) : '',
            ),
          ),
        ),
      );
    }

    function CaseDetail({ t, data, caseItem, actions }) {
      const order = caseItem.orderId ? data.orders.find(item => item.id === caseItem.orderId) || null : null;
      const messages = Array.isArray(caseItem.messages) ? caseItem.messages : [];
      const visibleMessages = messages;
      const teamMeta = data.meta || {};
      const teamMode = teamMeta.mode === 'team' && Boolean(teamMeta.session);
      const me = (teamMeta.session && teamMeta.session.member) || data.me || null;
      const members = Array.isArray(data.members) ? data.members : [];

      const [inputText, setInputText] = useState('');
      const [inputImages, setInputImages] = useState([]);
      const [inputHeight, setInputHeight] = useState(() => {
        try {
          const stored = Number(window.localStorage.getItem(INPUT_HEIGHT_KEY));
          if (Number.isFinite(stored)) return Math.min(INPUT_MAX_HEIGHT, Math.max(INPUT_MIN_HEIGHT, stored));
        } catch (error) {
          // storage may be unavailable; fall back to the default height
        }
        return INPUT_MIN_HEIGHT;
      });
      const [imageError, setImageError] = useState('');
      const [error, setError] = useState('');
      const [patching, setPatching] = useState(false);
      const [adding, setAdding] = useState(false);
      const [generating, setGenerating] = useState(false);
      const threadRef = useRef(null);
      const inputImagesRef = useRef([]);
      const imageSeqRef = useRef(0);
      const resizeStartRef = useRef(null);
      const [showInfo, setShowInfo] = useState(false);
      const [previewImage, setPreviewImage] = useState(null);
      const [savingInfo, setSavingInfo] = useState(false);
      const [infoSubject, setInfoSubject] = useState(caseItem.subject || '');
      const [infoOrderId, setInfoOrderId] = useState(caseItem.orderId || '');
      const [infoChannel, setInfoChannel] = useState(caseItem.channel || 'email');
      const [infoType, setInfoType] = useState(caseItem.type || 'other');
      const [infoPriority, setInfoPriority] = useState(caseItem.priority || 'medium');
      const [infoStatus, setInfoStatus] = useState(caseItem.status || 'open');
      const [infoBuyerName, setInfoBuyerName] = useState(caseItem.buyerName || '');
      const [infoBuyerEmail, setInfoBuyerEmail] = useState(caseItem.buyerEmail || '');
      const readMarkedRef = useRef('');

      useEffect(() => {
        try {
          window.localStorage.setItem(INPUT_HEIGHT_KEY, String(inputHeight));
        } catch (error) {
          // persistence is best-effort
        }
      }, [inputHeight]);

      const maxInputHeight = () => {
        const viewport = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 800;
        return Math.round(Math.min(INPUT_MAX_HEIGHT, Math.max(240, viewport * 0.6)));
      };
      const onResizePointerDown = event => {
        if (event.button !== undefined && event.button !== 0) return;
        event.preventDefault();
        resizeStartRef.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: inputHeight };
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch (error) {
          // pointer capture is an enhancement
        }
      };
      const onResizePointerMove = event => {
        const start = resizeStartRef.current;
        if (!start || start.pointerId !== event.pointerId) return;
        const next = start.startHeight + (start.startY - event.clientY);
        setInputHeight(Math.min(maxInputHeight(), Math.max(INPUT_MIN_HEIGHT, Math.round(next))));
      };
      const onResizePointerUp = event => {
        resizeStartRef.current = null;
        try {
          event.currentTarget.releasePointerCapture(event.pointerId);
        } catch (error) {
          // nothing to release
        }
      };

      useEffect(() => {
        if (!teamMode || !caseItem || !caseItem.id) return;
        if (Number(caseItem.unreadCount) > 0) {
          if (readMarkedRef.current === caseItem.id) return;
          readMarkedRef.current = caseItem.id;
          try {
            const pending = actions.mutate('conversation.markRead', { conversationId: caseItem.id });
            if (pending && typeof pending.catch === 'function') pending.catch(() => {});
          } catch (error) {
            // marking read is best-effort
          }
        } else {
          readMarkedRef.current = '';
        }
      }, [caseItem.id, caseItem.unreadCount, teamMode]);

      const changeAssignee = async value => {
        try {
          await actions.mutate('conversation.assign', { conversationId: caseItem.id, assigneeId: value ? value : null });
          actions.notify(t('team.assigneeChanged'));
        } catch (error) {
          // reported by mutate
        }
      };
      const claimCase = () => changeAssignee(me && me.id ? me.id : '');

      const writeInputImages = updater => {
        const next = updater(inputImagesRef.current);
        inputImagesRef.current = next;
        setInputImages(next);
      };

      const removeImage = id => {
        writeInputImages(prev => prev.filter(item => item.id !== id));
        setImageError('');
      };

      const addImageFiles = async fileList => {
        const files = Array.from(fileList || []);
        if (files.length === 0) return;
        setImageError('');
        for (const file of files) {
          if (!file || !IMAGE_MEDIA_TYPES.includes(file.type)) {
            setImageError(t('cases.image.unsupported'));
            continue;
          }
          if (file.size > MAX_IMAGE_BYTES) {
            setImageError(t('cases.image.tooLarge', { max: MAX_IMAGE_BYTES / 1024 / 1024 }));
            continue;
          }
          if (inputImagesRef.current.length >= MAX_IMAGE_COUNT) {
            setImageError(t('cases.image.tooMany'));
            break;
          }
          try {
            const dataUrl = await readImageAsDataUrl(file);
            const match = /^data:([^;]+);base64,(.*)$/u.exec(dataUrl);
            if (!match) throw new Error('Image data is invalid.');
            const id = (imageSeqRef.current += 1);
            const item = {
              id,
              name: file.name || `image-${id}`,
              mediaType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1],
              base64: match[2],
              dataUrl,
            };
            writeInputImages(prev => [...prev, item]);
          } catch (err) {
            setImageError(t('cases.image.readFailed'));
          }
        }
      };

      const pasteImageFiles = event => {
        const clipboard = event && event.clipboardData;
        if (!clipboard) return;
        const files = [];
        const items = clipboard.items ? Array.from(clipboard.items) : [];
        for (const item of items) {
          if (item && item.kind === 'file' && typeof item.type === 'string' && item.type.indexOf('image/') === 0) {
            const file = typeof item.getAsFile === 'function' ? item.getAsFile() : null;
            if (file) files.push(file);
          }
        }
        if (files.length === 0 && clipboard.files) {
          for (const file of Array.from(clipboard.files)) {
            if (file && typeof file.type === 'string' && file.type.indexOf('image/') === 0) files.push(file);
          }
        }
        if (files.length === 0) return;
        let plain = '';
        try {
          plain = typeof clipboard.getData === 'function' ? clipboard.getData('text/plain') : '';
        } catch (err) {
          plain = '';
        }
        if (!plain) event.preventDefault();
        addImageFiles(files);
      };

      useEffect(() => {
        if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
      }, [messages.length, generating]);

      useEffect(() => {
        setError('');
        setImageError('');
      }, [caseItem.id]);

      const patchCase = async payload => {
        if (patching) return;
        setPatching(true);
        try {
          await actions.mutate('conversation.update', { conversationId: caseItem.id, ...payload });
          actions.notify(t('cases.saved'));
        } catch (err) {
          // reported by mutate
        } finally {
          setPatching(false);
        }
      };

      useEffect(() => {
        setInfoSubject(caseItem.subject || '');
        setInfoOrderId(caseItem.orderId || '');
        setInfoChannel(caseItem.channel || 'email');
        setInfoType(caseItem.type || 'other');
        setInfoPriority(caseItem.priority || 'medium');
        setInfoStatus(caseItem.status || 'open');
        setInfoBuyerName(caseItem.buyerName || '');
        setInfoBuyerEmail(caseItem.buyerEmail || '');
      }, [caseItem.id, caseItem.subject, caseItem.orderId, caseItem.channel, caseItem.type, caseItem.priority, caseItem.status, caseItem.buyerName, caseItem.buyerEmail]);

      const saveInfo = async () => {
        if (savingInfo) return;
        const subject = infoSubject.trim();
        if (!subject && caseItem.subject) {
          setError(t('cases.subjectRequired'));
          return;
        }
        setError('');
        setSavingInfo(true);
        try {
          const payload = {
            conversationId: caseItem.id,
            orderId: infoOrderId,
            channel: infoChannel,
            type: infoType,
            priority: infoPriority,
            status: infoStatus,
            buyerName: infoBuyerName,
            buyerEmail: infoBuyerEmail,
          };
          if (subject) payload.subject = subject;
          await actions.mutate('conversation.update', payload);
          actions.notify(t('cases.infoSaved'));
        } catch (err) {
          // reported by mutate
        } finally {
          setSavingInfo(false);
        }
      };

      const submitInput = async () => {
        if (adding || generating || actions.busy) return;
        const text = inputText.trim();
        const hasImages = inputImagesRef.current.length > 0;
        if (!text && !hasImages) {
          const lastVisible = visibleMessages.length > 0 ? visibleMessages[visibleMessages.length - 1] : null;
          if (lastVisible && lastVisible.role === 'buyer') {
            setError('');
            setGenerating(true);
            try {
              await actions.mutate('assistant.reply', { conversationId: caseItem.id });
              actions.notify(t('cases.replyRecorded'));
            } catch (err) {
              // reported by mutate
            } finally {
              setGenerating(false);
            }
          } else {
            setError(t('cases.buyerRequired'));
          }
          return;
        }
        setError('');
        setAdding(true);
        setGenerating(true);
        try {
          const payload = { conversationId: caseItem.id, message: inputText };
          if (inputImagesRef.current.length > 0) {
            payload.images = inputImagesRef.current.map(item => ({ name: item.name, mediaType: item.mediaType, data: item.base64 }));
          }
          const result = await actions.mutate('assistant.respond', payload);
          writeInputImages(() => []);
          setInputText('');
          setImageError('');
          const role = result && result.input ? result.input.role : 'buyer';
          actions.notify(role === 'note' ? t('cases.noteRecorded') : t('cases.replyRecorded'));
        } catch (err) {
          setError(extractMessage(t, err));
        } finally {
          setAdding(false);
          setGenerating(false);
        }
      };

      const renderThumbs = list =>
        list.length === 0
          ? null
          : h(
              'div',
              { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
              list.map(item =>
                h(
                  'div',
                  {
                    key: item.id,
                    style: {
                      position: 'relative',
                      width: 58,
                      height: 58,
                      borderRadius: 8,
                      overflow: 'hidden',
                      border: `1px solid ${C.border}`,
                      background: C.bg,
                      flex: '0 0 auto',
                    },
                  },
                  h(
                    'button',
                    {
                      type: 'button',
                      title: t('cases.image.open'),
                      'aria-label': t('cases.image.open'),
                      onClick: () => setPreviewImage({ src: item.dataUrl, alt: item.name || t('cases.image.alt') }),
                      style: { display: 'block', width: '100%', height: '100%', padding: 0, border: 'none', background: 'none', cursor: 'zoom-in' },
                    },
                    h('img', { src: item.dataUrl, alt: t('cases.image.alt'), style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' } }),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      title: t('cases.image.remove'),
                      'aria-label': t('cases.image.remove'),
                      onClick: () => removeImage(item.id),
                      style: {
                        position: 'absolute',
                        top: 2,
                        right: 2,
                        width: 18,
                        height: 18,
                        boxSizing: 'border-box',
                        borderRadius: 9,
                        border: 'none',
                        padding: 0,
                        background: 'rgba(0, 0, 0, 0.6)',
                        color: '#fff',
                        fontSize: 12,
                        lineHeight: '18px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      },
                    },
                    '×',
                  ),
                ),
              ),
            );

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 } },
        h(
          'div',
          {
            style: {
              background: C.bg,
              border: `1px solid ${C.border}`,
              borderRadius: 12,
              padding: '10px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('h3', { style: { margin: 0, fontSize: 14.5, fontWeight: 700, lineHeight: '20px', wordBreak: 'break-word', flex: '1 1 180px', minWidth: 0 } }, caseItem.subject || t('cases.untitled')),
            h(SelectInput, {
              value: caseItem.status,
              onChange: value => patchCase({ status: value }),
              ariaLabel: t('cases.status'),
              disabled: actions.busy || patching,
              options: CASE_STATUSES.map(value => ({ value, label: t(`status.${value}`) })),
              style: { height: 26, fontSize: 12, padding: '0 6px' },
            }),
            h(PriorityTag, { t, priority: caseItem.priority }),
            teamMode
              ? h(
                  React.Fragment,
                  null,
                  h(SelectInput, {
                    value: caseItem.assigneeId || '',
                    onChange: changeAssignee,
                    ariaLabel: t('team.assignee'),
                    disabled: actions.busy,
                    options: [{ value: '', label: t('team.unassigned') }, ...members.map(member => ({ value: member.id, label: member.name || member.login || member.id }))],
                    style: { height: 26, fontSize: 12, padding: '0 6px' },
                  }),
                  me && caseItem.assigneeId !== me.id ? h(PanelButton, { small: true, disabled: actions.busy, onClick: claimCase }, t('team.claim')) : null,
                )
              : null,
            h(PanelButton, { small: true, onClick: () => setShowInfo(value => !value) }, showInfo ? t('cases.hideInfo') : t('cases.info')),
            order ? h(PanelButton, { small: true, onClick: () => actions.openOrder(order.id) }, t('cases.viewOrder')) : null,
            h(
              PanelButton,
              {
                small: true,
                disabled: actions.busy || patching,
                onClick: () => patchCase({ status: caseItem.status === 'closed' ? 'open' : 'closed' }),
              },
              caseItem.status === 'closed' ? t('cases.reopenCase') : t('cases.closeCase'),
            ),
          ),
          h(
            'div',
            { style: { fontSize: 12, color: C.text3, wordBreak: 'break-word' } },
            [
              caseItem.id,
              `${caseItem.buyerName || '—'}${caseItem.buyerEmail ? ` · ${caseItem.buyerEmail}` : ''}`,
              t(`type.${caseItem.type || 'other'}`),
              t(`channel.${caseItem.channel || 'email'}`),
              ...(teamMode ? [`${t('team.assignee')}: ${caseItem.assigneeName || t('team.unassigned')}`] : []),
            ].join(' · '),
          ),
          order
            ? h('div', { style: { fontSize: 12, color: C.text2, wordBreak: 'break-word' } }, `${t('cases.order')}: ${order.id} · ${order.title} · ${t(`order.status.${order.status}`)}`)
            : null,
          showInfo
            ? h(
                'div',
                {
                  style: {
                    borderTop: `1px solid ${C.borderSoft}`,
                    paddingTop: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  },
                },
                h(
                  'div',
                  { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 } },
                  h(Field, { label: t('cases.subject') }, h(TextInput, { value: infoSubject, onChange: setInfoSubject, ariaLabel: t('cases.subject') })),
                  h(Field, { label: t('cases.buyerName') }, h(TextInput, { value: infoBuyerName, onChange: setInfoBuyerName, ariaLabel: t('cases.buyerName') })),
                  h(Field, { label: t('cases.buyerEmail') }, h(TextInput, { value: infoBuyerEmail, onChange: setInfoBuyerEmail, ariaLabel: t('cases.buyerEmail') })),
                  h(
                    Field,
                    { label: t('cases.order') },
                    h(SelectInput, {
                      value: infoOrderId,
                      onChange: setInfoOrderId,
                      ariaLabel: t('cases.order'),
                      options: [{ value: '', label: t('cases.orderNone') }, ...data.orders.map(item => ({ value: item.id, label: `${item.id} · ${item.title}` }))],
                    }),
                  ),
                  h(
                    Field,
                    { label: t('cases.channel') },
                    h(SelectInput, { value: infoChannel, onChange: setInfoChannel, ariaLabel: t('cases.channel'), options: CHANNELS.map(value => ({ value, label: t(`channel.${value}`) })) }),
                  ),
                  h(
                    Field,
                    { label: t('cases.type') },
                    h(SelectInput, { value: infoType, onChange: setInfoType, ariaLabel: t('cases.type'), options: CASE_TYPES.map(value => ({ value, label: t(`type.${value}`) })) }),
                  ),
                  h(
                    Field,
                    { label: t('cases.priority') },
                    h(SelectInput, { value: infoPriority, onChange: setInfoPriority, ariaLabel: t('cases.priority'), options: PRIORITIES.map(value => ({ value, label: t(`prio.${value}`) })) }),
                  ),
                  h(
                    Field,
                    { label: t('cases.status') },
                    h(SelectInput, { value: infoStatus, onChange: setInfoStatus, ariaLabel: t('cases.status'), options: CASE_STATUSES.map(value => ({ value, label: t(`status.${value}`) })) }),
                  ),
                ),
                h(PanelButton, { primary: true, small: true, disabled: actions.busy || savingInfo, onClick: saveInfo }, savingInfo ? t('common.loading') : t('cases.saveInfo')),
              )
            : null,
        ),
        h(
          'div',
          {
            style: {
              background: C.layer,
              border: `1px solid ${C.border}`,
              borderRadius: 12,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              minWidth: 0,
            },
          },
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                padding: '8px 14px',
                borderBottom: `1px solid ${C.borderSoft}`,
                background: C.layer,
              },
            },
            h('span', { style: { fontSize: 12, fontWeight: 600, color: C.text } }, t('cases.thread')),
          ),
          h(
            'div',
            {
              ref: threadRef,
              style: {
                height: 'clamp(300px, 52vh, 640px)',
                overflow: 'auto',
                padding: '16px 16px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
                background: C.bg,
                boxSizing: 'border-box',
              },
            },
            visibleMessages.map((message, index) => h(MessageBubble, { key: message.id || index, t, message })),
            generating
              ? h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      alignSelf: 'flex-start',
                      padding: '8px 12px',
                      borderRadius: 12,
                      border: `1px dashed ${C.border}`,
                      background: C.layer,
                      color: C.text3,
                      fontSize: 12.5,
                    },
                  },
                  t('cases.generatingReply'),
                )
              : null,
          ),
          h(
            'div',
            {
              style: {
                borderTop: `1px solid ${C.borderSoft}`,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                background: C.layer,
              },
            },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('span', { style: { fontSize: 12, fontWeight: 600, color: C.text } }, t('cases.inputLabel')),
            ),
            h(TextArea, {
              value: inputText,
              onChange: setInputText,
              placeholder: t('cases.inputPlaceholder'),
              minHeight: 72,
              height: inputHeight,
              ariaLabel: t('cases.inputLabel'),
              onPaste: pasteImageFiles,
              onKeyDown: event => {
                if (event.key !== 'Enter') return;
                if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
                if ((event.nativeEvent && event.nativeEvent.isComposing) || event.keyCode === 229) return;
                event.preventDefault();
                submitInput();
              },
            }),
            h(
              'div',
              {
                role: 'separator',
                'aria-orientation': 'horizontal',
                'aria-label': t('cases.resizeHandle'),
                'aria-valuemin': INPUT_MIN_HEIGHT,
                'aria-valuemax': maxInputHeight(),
                'aria-valuenow': inputHeight,
                tabIndex: 0,
                title: t('cases.resizeHandle'),
                onPointerDown: onResizePointerDown,
                onPointerMove: onResizePointerMove,
                onPointerUp: onResizePointerUp,
                onPointerCancel: onResizePointerUp,
                onKeyDown: event => {
                  if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setInputHeight(current => Math.min(maxInputHeight(), current + 16));
                  } else if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setInputHeight(current => Math.max(INPUT_MIN_HEIGHT, current - 16));
                  }
                },
                style: {
                  height: 14,
                  marginTop: -2,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'ns-resize',
                  touchAction: 'none',
                  userSelect: 'none',
                  outline: 'none',
                },
              },
              h('div', { style: { width: 44, height: 4, borderRadius: 2, background: C.border } }),
            ),
            renderThumbs(inputImages),
            imageError ? h('div', { role: 'alert', style: { fontSize: 12, color: C.error, lineHeight: 1.5 } }, imageError) : null,
            error ? h('div', { role: 'alert', style: { fontSize: 12, color: C.error } }, error) : null,
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h(
                PanelButton,
                {
                  primary: true,
                  disabled: adding || generating || actions.busy,
                  onClick: submitInput,
                },
                generating ? t('cases.generatingReply') : adding ? t('common.loading') : t('cases.send'),
              ),
            ),
          ),
        ),
        previewImage
          ? h(ImageLightbox, { t, src: previewImage.src, alt: previewImage.alt, onClose: () => setPreviewImage(null) })
          : null,
      );
    }

    function CasesPage({ t, data, selectedId, actions }) {
      const [filter, setFilter] = useState('all');
      const [query, setQuery] = useState('');
      const [sortBy, setSortBy] = useState('updated');
      const [sortDesc, setSortDesc] = useState(true);
      const [selectedIds, setSelectedIds] = useState([]);
      const [batchStatus, setBatchStatus] = useState('replied');
      const conversations = Array.isArray(data.conversations) ? data.conversations : [];
      const selected = conversations.find(item => item.id === selectedId) || null;

      const list = useMemo(() => {
        const q = query.trim().toLowerCase();
        return conversations
          .filter(item => {
            if (filter !== 'all' && item.status !== filter) return false;
            if (!q) return true;
            const messages = Array.isArray(item.messages) ? item.messages : [];
            const haystack = [
              item.id,
              item.subject,
              item.buyerName,
              item.buyerEmail,
              item.orderId,
              ...messages.map(message => `${message.text || ''}\n${(message.sellerNote && message.sellerNote.text) || ''}`),
            ].join('\n').toLowerCase();
            return haystack.includes(q);
          })
          .slice()
          .sort((a, b) => {
            const direction = sortDesc ? 1 : -1;
            if (sortBy === 'priority') {
              const diff = ((PRIORITY_WEIGHT[a.priority] ?? 1) - (PRIORITY_WEIGHT[b.priority] ?? 1)) * direction;
              if (diff !== 0) return diff;
              return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
            }
            const diff = String(a.updatedAt || '').localeCompare(String(b.updatedAt || '')) * -direction;
            if (diff !== 0) return diff;
            return (PRIORITY_WEIGHT[a.priority] ?? 1) - (PRIORITY_WEIGHT[b.priority] ?? 1);
          });
      }, [conversations, filter, query, sortBy, sortDesc]);

      const searchQ = query.trim().toLowerCase();
      const findMessageMatch = item => {
        if (!searchQ) return '';
        const messages = Array.isArray(item.messages) ? item.messages : [];
        for (const message of messages) {
          const text = String(message.text || '');
          const index = text.toLowerCase().indexOf(searchQ);
          if (index >= 0) {
            const start = Math.max(0, index - 20);
            const raw = text.slice(start, start + 90).replace(/\s+/g, ' ');
            return `${start > 0 ? '…' : ''}${raw}${start + 90 < text.length ? '…' : ''}`;
          }
        }
        return '';
      };

      const changeQuery = value => {
        setQuery(value);
        setSelectedIds([]);
      };
      const changeFilter = value => {
        setFilter(value);
        setSelectedIds([]);
      };
      const toggleSelect = id => {
        setSelectedIds(ids => (ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]));
      };
      const allVisibleSelected = list.length > 0 && list.every(item => selectedIds.includes(item.id));
      const toggleSelectAll = () => {
        setSelectedIds(allVisibleSelected ? [] : list.map(item => item.id));
      };
      const applyBatch = async () => {
        if (selectedIds.length === 0 || actions.busy) return;
        try {
          const result = await actions.mutate('conversations.setStatus', { ids: selectedIds, status: batchStatus });
          const count = result && typeof result.updated === 'number' ? result.updated : selectedIds.length;
          actions.notify(t('cases.batchDone', { count, status: t(`status.${batchStatus}`) }));
          setSelectedIds([]);
        } catch (error) {
          // reported by mutate
        }
      };

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start' } },
          h(
            'div',
            { style: { flex: '0 1 330px', maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('h2', { style: { margin: 0, fontSize: 16, fontWeight: 700, flex: '1 1 auto' } }, t('cases.title')),
              h('span', { style: { fontSize: 12, color: C.text3 } }, t('cases.count', { count: list.length })),
              h(PanelButton, { primary: true, small: true, disabled: actions.busy, onClick: () => actions.newCase() }, t('cases.new')),
            ),
            h(TextInput, { value: query, onChange: changeQuery, placeholder: t('cases.search'), ariaLabel: t('cases.search') }),
            h(
              'div',
              { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
              ['all', ...CASE_STATUSES].map(value =>
                h(
                  'button',
                  {
                    key: value,
                    type: 'button',
                    'aria-pressed': filter === value,
                    onClick: () => changeFilter(value),
                    style: {
                      height: 26,
                      padding: '0 10px',
                      borderRadius: 999,
                      border: `1px solid ${filter === value ? C.brand : C.border}`,
                      background: filter === value ? C.hover : 'transparent',
                      color: filter === value ? C.text : C.text2,
                      fontFamily: 'inherit',
                      fontSize: 12,
                      cursor: 'pointer',
                    },
                  },
                  value === 'all' ? t('common.all') : t(`status.${value}`),
                ),
              ),
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              h('span', { style: { fontSize: 12, color: C.text3 } }, t('cases.sort')),
              h(SelectInput, {
                value: sortBy,
                onChange: setSortBy,
                ariaLabel: t('cases.sort'),
                options: [
                  { value: 'updated', label: t('cases.sortUpdated') },
                  { value: 'priority', label: t('cases.sortPriority') },
                ],
              }),
              h(
                'button',
                {
                  type: 'button',
                  title: t('cases.sortToggle'),
                  'aria-label': t('cases.sortToggle'),
                  'aria-pressed': sortDesc,
                  onClick: () => setSortDesc(value => !value),
                  style: {
                    height: 30,
                    width: 32,
                    boxSizing: 'border-box',
                    borderRadius: 8,
                    border: `1px solid ${C.border}`,
                    background: C.bg,
                    color: C.text2,
                    fontFamily: 'inherit',
                    fontSize: 13,
                    cursor: 'pointer',
                  },
                },
                sortDesc ? '↓' : '↑',
              ),
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minHeight: 30 } },
              h(PanelButton, { small: true, disabled: list.length === 0, onClick: toggleSelectAll }, allVisibleSelected ? t('cases.selectNone') : t('cases.selectAll')),
              selectedIds.length > 0
                ? h('span', { style: { fontSize: 12, color: C.text2 } }, t('cases.batchSelected', { count: selectedIds.length }))
                : null,
              selectedIds.length > 0
                ? h(SelectInput, {
                    value: batchStatus,
                    onChange: setBatchStatus,
                    ariaLabel: t('cases.batchStatus'),
                    options: CASE_STATUSES.map(value => ({ value, label: t(`status.${value}`) })),
                    style: { height: 28, fontSize: 12, padding: '0 6px' },
                  })
                : null,
              selectedIds.length > 0
                ? h(PanelButton, { primary: true, small: true, disabled: actions.busy, onClick: applyBatch }, t('cases.batchApply'))
                : null,
              selectedIds.length > 0
                ? h(PanelButton, { small: true, disabled: actions.busy, onClick: () => setSelectedIds([]) }, t('cases.batchClear'))
                : null,
            ),
            list.length === 0
              ? h(EmptyState, { text: query || filter !== 'all' ? t('cases.emptyFiltered') : t('cases.empty') })
              : h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                  list.map(caseItem =>
                    h(CaseListItem, {
                      key: caseItem.id,
                      t,
                      caseItem,
                      active: caseItem.id === selectedId,
                      selected: selectedIds.includes(caseItem.id),
                      onToggleSelect: () => toggleSelect(caseItem.id),
                      onClick: () => actions.selectCase(caseItem.id),
                      matchText: findMessageMatch(caseItem),
                    }),
                  ),
                ),
          ),
          h(
            'div',
            { style: { flex: '1 1 420px', minWidth: 0 } },
            selected
              ? h(CaseDetail, { key: selected.id, t, data, caseItem: selected, actions })
              : h(
                  Card,
                  null,
                  h(EmptyState, { text: t('cases.selectHint') }),
                  h(
                    'div',
                    { style: { display: 'flex', justifyContent: 'center', marginTop: 10 } },
                    h(PanelButton, { primary: true, small: true, disabled: actions.busy, onClick: () => actions.newCase() }, t('cases.new')),
                  ),
                ),
          ),
        ),
      );
    }

    // ---------- orders ----------

    function OrderDetail({ t, data, order, actions }) {
      const [carrier, setCarrier] = useState(order.carrier || '');
      const [tracking, setTracking] = useState(order.trackingNumber || '');
      const [status, setStatus] = useState(order.status || 'pending');
      const [note, setNote] = useState(order.note || '');
      const [saving, setSaving] = useState(false);
      useEffect(() => {
        setCarrier(order.carrier || '');
        setTracking(order.trackingNumber || '');
        setStatus(order.status || 'pending');
        setNote(order.note || '');
      }, [actions.refreshVersion, order.id]);
      const due = dueInfo(t, order.shipByDate);

      const save = async () => {
        if (saving) return;
        setSaving(true);
        try {
          await actions.mutate('order.update', {
            orderId: order.id,
            carrier,
            trackingNumber: tracking,
            fulfillmentStatus: status,
            note,
          });
          actions.notify(t('orders.saved'));
        } catch (error) {
          // reported by mutate
        } finally {
          setSaving(false);
        }
      };

      const copyTracking = async () => {
        try {
          await copyText(tracking.trim());
          actions.notify(t('common.copied'));
        } catch (error) {
          actions.notify(t('common.copyFailed'), 'error');
        }
      };

      const relatedCases = (Array.isArray(data.conversations) ? data.conversations : []).filter(item => item.orderId === order.id);

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 } },
        h(
          Card,
          {
            title: t('orders.product'),
            actions: h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h(OrderStatusPill, { t, status: order.status }),
              due ? h(Chip, { color: due.color, border: due.color }, due.text) : null,
            ),
          },
          h('div', { style: { fontSize: 13.5, fontWeight: 600, lineHeight: 1.55, wordBreak: 'break-word' } }, order.title),
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8, fontSize: 12, color: C.text2 } },
            h('span', null, `${t('orders.id')}: ${order.id}`),
            h('span', null, `${t('orders.buyer')}: ${order.buyerName}${order.buyerEmail ? ` · ${order.buyerEmail}` : ''}`),
            h('span', null, `${t('orders.asin')}: ${order.asin} · ${t('orders.sku')}: ${order.sku}`),
            h('span', null, `${t('orders.qty')}: ${order.quantity} · ${t('orders.price')}: $${Number(order.price).toFixed(2)}`),
            h('span', null, `${t('orders.purchased')}: ${order.purchaseDate}`),
            h('span', null, `${t('orders.shipBy')}: ${order.shipByDate}`),
          ),
        ),
        h(
          Card,
          { title: t('orders.tracking') },
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 } },
            h(Field, { label: t('orders.carrier') }, h(TextInput, { value: carrier, onChange: setCarrier, placeholder: t('orders.placeholderCarrier') })),
            h(
              Field,
              { label: t('orders.tracking') },
              h(
                'div',
                { style: { display: 'flex', gap: 6, minWidth: 0 } },
                h(TextInput, { value: tracking, onChange: setTracking, placeholder: t('orders.placeholderTracking'), monospace: true }),
                h(PanelButton, { small: true, disabled: !tracking.trim(), onClick: copyTracking, style: { height: 30 } }, t('common.copy')),
              ),
            ),
          ),
          h(
            Field,
            { label: t('orders.status') },
            h(SelectInput, {
              value: status,
              onChange: setStatus,
              style: { width: 200 },
              options: ORDER_STATUSES.map(value => ({ value, label: t(`order.status.${value}`) })),
            }),
          ),
          h(Field, { label: t('orders.note') }, h(TextArea, { value: note, onChange: setNote, minHeight: 70 })),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h(PanelButton, { primary: true, disabled: saving || actions.busy, onClick: save }, saving ? t('common.loading') : t('orders.save')),
            h('span', { style: { fontSize: 11.5, color: C.text3 } }, order.trackingNumber ? order.trackingNumber : t('orders.trackingMissing')),
          ),
        ),
        relatedCases.length > 0
          ? h(
              Card,
              { title: t('orders.relatedCases') },
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                relatedCases.map(caseItem =>
                  h(
                    RowButton,
                    { key: caseItem.id, onClick: () => actions.openCase(caseItem.id) },
                    h(PriorityTag, { t, priority: caseItem.priority }),
                    h('span', { style: { flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, caseItem.subject),
                    h(StatusPill, { t, status: caseItem.status }),
                  ),
                ),
              ),
            )
          : null,
      );
    }

    function OrderListItem({ t, order, active, onClick }) {
      const [hovered, setHovered] = useState(false);
      const due = dueInfo(t, order.shipByDate);
      return h(
        'button',
        {
          type: 'button',
          'aria-current': active ? 'true' : undefined,
          onClick,
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            width: '100%',
            boxSizing: 'border-box',
            textAlign: 'left',
            padding: '10px 12px',
            borderRadius: 10,
            border: `1px solid ${active ? C.brand : hovered ? C.focus : C.border}`,
            background: active ? C.hover : C.layer,
            fontFamily: 'inherit',
            color: C.text,
            cursor: 'pointer',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('span', { style: { fontSize: 11.5, color: C.text3, fontVariantNumeric: 'tabular-nums' } }, order.id),
          h('span', { style: { flex: 1 } }),
          h(OrderStatusPill, { t, status: order.status }),
        ),
        h(
          'span',
          { title: order.title, style: { fontSize: 12.5, fontWeight: 600, lineHeight: '18px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
          order.title,
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: C.text2 } },
          h('span', null, order.buyerName),
          h('span', null, '·'),
          h('span', null, order.trackingNumber || t('orders.trackingMissing')),
          due ? h(Chip, { color: due.color, border: due.color }, due.text) : null,
        ),
      );
    }

    function OrdersPage({ t, data, selectedId, actions }) {
      const [status, setStatus] = useState('all');
      const [query, setQuery] = useState('');
      const selected = data.orders.find(item => item.id === selectedId) || null;
      const list = useMemo(() => {
        const q = query.trim().toLowerCase();
        return data.orders
          .filter(order => {
            if (status !== 'all' && order.status !== status) return false;
            if (!q) return true;
            return [order.id, order.title, order.sku, order.buyerName, order.trackingNumber, order.carrier].join('\n').toLowerCase().includes(q);
          })
          .slice()
          .sort((a, b) => String(a.shipByDate).localeCompare(String(b.shipByDate)));
      }, [data.orders, status, query]);

      return h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start' } },
        h(
          'div',
          { style: { flex: '0 1 340px', maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('h2', { style: { margin: 0, fontSize: 16, fontWeight: 700, flex: '1 1 auto' } }, t('orders.title')),
            h('span', { style: { fontSize: 12, color: C.text3 } }, t('orders.count', { count: list.length })),
          ),
          h(TextInput, { value: query, onChange: setQuery, placeholder: t('orders.search'), ariaLabel: t('orders.search') }),
          h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
            ['all', ...ORDER_STATUSES].map(value =>
              h(
                'button',
                {
                  key: value,
                  type: 'button',
                  'aria-pressed': status === value,
                  onClick: () => setStatus(value),
                  style: {
                    height: 26,
                    padding: '0 10px',
                    borderRadius: 999,
                    border: `1px solid ${status === value ? C.brand : C.border}`,
                    background: status === value ? C.hover : 'transparent',
                    color: status === value ? C.text : C.text2,
                    fontFamily: 'inherit',
                    fontSize: 12,
                    cursor: 'pointer',
                  },
                },
                value === 'all' ? t('common.all') : t(`order.status.${value}`),
              ),
            ),
          ),
          list.length === 0
            ? h(EmptyState, { text: query || status !== 'all' ? t('orders.emptyFiltered') : t('orders.empty') })
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                list.map(order =>
                  h(OrderListItem, {
                    key: order.id,
                    t,
                    order,
                    active: order.id === selectedId,
                    onClick: () => actions.selectOrder(order.id),
                  }),
                ),
              ),
        ),
        h(
          'div',
          { style: { flex: '1 1 420px', minWidth: 0 } },
          selected ? h(OrderDetail, { key: selected.id, t, data, order: selected, actions }) : h(Card, null, h(EmptyState, { text: t('orders.selectHint') })),
        ),
      );
    }

    // ---------- templates ----------

    function TemplatesPage({ t, data, actions }) {
      const [query, setQuery] = useState('');
      const [selectedId, setSelectedId] = useState(data.templates[0] ? data.templates[0].id : null);
      const [creating, setCreating] = useState(false);
      const isAdmin = Boolean(data.me && data.me.role === 'admin');
      const teamMode = Boolean(data.meta && data.meta.mode === 'team');

      useEffect(() => {
        if (!creating && !data.templates.some(item => item.id === selectedId)) {
          setSelectedId(data.templates[0] ? data.templates[0].id : null);
        }
      }, [data.templates, selectedId, creating]);

      const list = useMemo(() => {
        const q = query.trim().toLowerCase();
        return data.templates.filter(item => !q || [item.name, item.category, item.subject, item.body].join('\n').toLowerCase().includes(q));
      }, [data.templates, query]);

      const selected = creating ? null : data.templates.find(item => item.id === selectedId) || null;

      return h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start' } },
        h(
          'div',
          { style: { flex: '0 1 330px', maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('h2', { style: { margin: 0, fontSize: 16, fontWeight: 700, flex: '1 1 auto' } }, t('tpl.title')),
            h('span', { style: { fontSize: 12, color: C.text3 } }, t('tpl.count', { count: list.length })),
            h(PanelButton, { primary: true, small: true, onClick: () => setCreating(true) }, t('tpl.new')),
          ),
          h(TextInput, { value: query, onChange: setQuery, placeholder: t('tpl.search'), ariaLabel: t('tpl.search') }),
          list.length === 0
            ? h(EmptyState, { text: t('tpl.empty') })
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                list.map(item =>
                  h(
                    'button',
                    {
                      key: item.id,
                      type: 'button',
                      'aria-current': !creating && item.id === selectedId ? 'true' : undefined,
                      onClick: () => {
                        setCreating(false);
                        setSelectedId(item.id);
                      },
                      style: {
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        width: '100%',
                        boxSizing: 'border-box',
                        textAlign: 'left',
                        padding: '9px 12px',
                        borderRadius: 10,
                        border: `1px solid ${!creating && item.id === selectedId ? C.brand : C.border}`,
                        background: !creating && item.id === selectedId ? C.hover : C.layer,
                        fontFamily: 'inherit',
                        color: C.text,
                        cursor: 'pointer',
                      },
                    },
                    h('span', { title: item.name, style: { fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.name),
                    h('span', { title: `${item.category || t('tpl.unknown')} · ${item.subject}`, style: { fontSize: 11.5, color: C.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${item.category || t('tpl.unknown')} · ${item.subject}${item.status && item.status !== 'published' ? ` · ${t(`team.review.${item.status}`)}` : ''}`),
                  ),
                ),
              ),
        ),
        h(
          'div',
          { style: { flex: '1 1 460px', minWidth: 0 } },
          creating
            ? h(TemplateEditor, { key: 'new', t, template: null, actions, isAdmin, teamMode, onSaved: saved => { setCreating(false); if (saved && saved.id) setSelectedId(saved.id); }, onCancel: () => setCreating(false) })
            : selected
              ? h(TemplateEditor, { key: selected.id, t, template: selected, actions, isAdmin, teamMode, onSaved: () => {}, onDeleted: () => setSelectedId(null) })
              : h(Card, null, h(EmptyState, { text: t('tpl.selectHint') })),
        ),
      );
    }

    function TemplateEditor({ t, template, actions, isAdmin, teamMode, onSaved, onDeleted, onCancel }) {
      const [name, setName] = useState(template ? template.name : '');
      const [category, setCategory] = useState(template ? template.category || '' : '');
      const [subject, setSubject] = useState(template ? template.subject : '');
      const [body, setBody] = useState(template ? template.body : '');
      const [error, setError] = useState('');
      const [saving, setSaving] = useState(false);
      const [confirming, setConfirming] = useState(false);
      const bodyRef = useRef(null);

      const insertPlaceholder = key => {
        const token = `{{${key}}}`;
        const area = bodyRef.current;
        if (!area) {
          setBody(prev => `${prev}${token}`);
          return;
        }
        const start = typeof area.selectionStart === 'number' ? area.selectionStart : body.length;
        const end = typeof area.selectionEnd === 'number' ? area.selectionEnd : body.length;
        const next = `${body.slice(0, start)}${token}${body.slice(end)}`;
        setBody(next);
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => {
            try {
              area.focus();
              const position = start + token.length;
              area.setSelectionRange(position, position);
            } catch (err) {
              // selection restore is best-effort
            }
          });
        }
      };

      const save = async () => {
        if (saving) return;
        if (!name.trim() || !subject.trim() || !body.trim()) {
          setError(t('tpl.required'));
          return;
        }
        setError('');
        setSaving(true);
        try {
          const saved = await actions.mutate('template.save', {
            id: template ? template.id : undefined,
            name,
            category,
            subject,
            body,
          });
          actions.notify(teamMode && saved && saved.status === 'pending' ? t('team.reviewPendingHint') : t('tpl.saved'));
          onSaved(saved);
        } catch (err) {
          setError(extractMessage(t, err));
        } finally {
          setSaving(false);
        }
      };

      const remove = async () => {
        if (!template || saving) return;
        setSaving(true);
        try {
          await actions.mutate('template.delete', { id: template.id });
          actions.notify(t('tpl.deleted'));
          if (onDeleted) onDeleted();
        } catch (err) {
          setError(extractMessage(t, err));
        } finally {
          setSaving(false);
          setConfirming(false);
        }
      };

      const review = async action => {
        if (!template || saving) return;
        setSaving(true);
        try {
          await actions.mutate('team.reviewTemplate', { id: template.id, action });
          actions.notify(t(action === 'approve' ? 'team.review.approved' : 'team.review.rejectedMsg'));
        } catch (err) {
          setError(extractMessage(t, err));
        } finally {
          setSaving(false);
        }
      };

      const copy = async text => {
        try {
          await copyText(text);
          actions.notify(t('common.copied'));
        } catch (err) {
          actions.notify(t('common.copyFailed'), 'error');
        }
      };

      return h(
        Card,
        {
          title: template ? `${template.id} · ${t('tpl.title')}` : t('tpl.new'),
          actions: h(
            'div',
            { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
            template && template.status ? h(ReviewChip, { t, status: template.status }) : null,
            teamMode && isAdmin && template && template.status === 'pending'
              ? h(PanelButton, { small: true, disabled: saving || actions.busy, onClick: () => review('approve') }, t('team.review.approve'))
              : null,
            teamMode && isAdmin && template && template.status === 'pending'
              ? h(PanelButton, { small: true, disabled: saving || actions.busy, onClick: () => review('reject') }, t('team.review.reject'))
              : null,
            template ? h(PanelButton, { small: true, onClick: () => copy(subject) }, t('tpl.copySubject')) : null,
            template ? h(PanelButton, { small: true, onClick: () => copy(body) }, t('tpl.copyBody')) : null,
          ),
        },
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 } },
          h(Field, { label: t('tpl.name') }, h(TextInput, { value: name, onChange: setName })),
          h(Field, { label: t('tpl.category') }, h(TextInput, { value: category, onChange: setCategory })),
        ),
        h(Field, { label: t('tpl.subject') }, h(TextInput, { value: subject, onChange: setSubject })),
        h(
          Field,
          { label: t('tpl.variables') },
          h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
            PLACEHOLDERS.map(key => h(PanelButton, { key, small: true, onClick: () => insertPlaceholder(key) }, `{{${key}}}`)),
          ),
        ),
        h(Field, { label: t('tpl.body') }, h(TextArea, { value: body, onChange: setBody, minHeight: 280, inputRef: bodyRef })),
        error ? h('div', { role: 'alert', style: { fontSize: 12, color: C.error } }, error) : null,
        template && template.reviewNote ? h('div', { style: { fontSize: 11.5, color: C.text3 } }, `${t('team.reviewNote')}: ${template.reviewNote}`) : null,
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h(PanelButton, { primary: true, disabled: saving || actions.busy, onClick: save }, saving ? t('common.loading') : t('tpl.save')),
          onCancel ? h(PanelButton, { disabled: saving, onClick: onCancel }, t('common.cancel')) : null,
          template
            ? confirming
              ? h(
                  React.Fragment,
                  null,
                  h(PanelButton, { danger: true, disabled: saving, onClick: remove }, t('common.confirmDelete')),
                  h(PanelButton, { onClick: () => setConfirming(false) }, t('common.cancel')),
                )
              : h(PanelButton, { danger: true, disabled: saving, onClick: () => setConfirming(true) }, t('common.delete'))
            : null,
        ),
      );
    }

    // ---------- knowledge ----------

    function KnowledgePage({ t, data, actions }) {
      const [query, setQuery] = useState('');
      const [selectedId, setSelectedId] = useState(data.knowledge[0] ? data.knowledge[0].id : null);
      const [creating, setCreating] = useState(false);
      const isAdmin = Boolean(data.me && data.me.role === 'admin');
      const teamMode = Boolean(data.meta && data.meta.mode === 'team');

      useEffect(() => {
        if (!creating && !data.knowledge.some(item => item.id === selectedId)) {
          setSelectedId(data.knowledge[0] ? data.knowledge[0].id : null);
        }
      }, [data.knowledge, selectedId, creating]);

      const list = useMemo(() => {
        const q = query.trim().toLowerCase();
        return data.knowledge.filter(item => !q || [item.title, item.category, item.content, ...(item.keywords || [])].join('\n').toLowerCase().includes(q));
      }, [data.knowledge, query]);

      const selected = creating ? null : data.knowledge.find(item => item.id === selectedId) || null;

      return h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start' } },
        h(
          'div',
          { style: { flex: '0 1 330px', maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('h2', { style: { margin: 0, fontSize: 16, fontWeight: 700, flex: '1 1 auto' } }, t('kb.title')),
            h('span', { style: { fontSize: 12, color: C.text3 } }, t('kb.count', { count: list.length })),
            h(PanelButton, { primary: true, small: true, onClick: () => setCreating(true) }, t('kb.new')),
          ),
          h(TextInput, { value: query, onChange: setQuery, placeholder: t('kb.search'), ariaLabel: t('kb.search') }),
          list.length === 0
            ? h(EmptyState, { text: t('kb.empty') })
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                list.map(item =>
                  h(
                    'button',
                    {
                      key: item.id,
                      type: 'button',
                      'aria-current': !creating && item.id === selectedId ? 'true' : undefined,
                      onClick: () => {
                        setCreating(false);
                        setSelectedId(item.id);
                      },
                      style: {
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        width: '100%',
                        boxSizing: 'border-box',
                        textAlign: 'left',
                        padding: '9px 12px',
                        borderRadius: 10,
                        border: `1px solid ${!creating && item.id === selectedId ? C.brand : C.border}`,
                        background: !creating && item.id === selectedId ? C.hover : C.layer,
                        fontFamily: 'inherit',
                        color: C.text,
                        cursor: 'pointer',
                      },
                    },
                    h('span', { title: item.title, style: { fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.title),
                    h('span', { title: `${item.category || t('kb.unknown')} · ${(item.keywords || []).join(', ')}`, style: { fontSize: 11.5, color: C.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${item.category || t('kb.unknown')} · ${(item.keywords || []).join(', ')}${item.status && item.status !== 'published' ? ` · ${t(`team.review.${item.status}`)}` : ''}`),
                  ),
                ),
              ),
        ),
        h(
          'div',
          { style: { flex: '1 1 460px', minWidth: 0 } },
          creating
            ? h(KnowledgeEditor, { key: 'new', t, entry: null, actions, isAdmin, teamMode, onSaved: saved => { setCreating(false); if (saved && saved.id) setSelectedId(saved.id); }, onCancel: () => setCreating(false) })
            : selected
              ? h(KnowledgeEditor, { key: selected.id, t, entry: selected, actions, isAdmin, teamMode, onSaved: () => {}, onDeleted: () => setSelectedId(null) })
              : h(Card, null, h(EmptyState, { text: t('kb.selectHint') })),
        ),
      );
    }

    function KnowledgeEditor({ t, entry, actions, isAdmin, teamMode, onSaved, onDeleted, onCancel }) {
      const [title, setTitle] = useState(entry ? entry.title : '');
      const [category, setCategory] = useState(entry ? entry.category || '' : '');
      const [keywords, setKeywords] = useState(entry ? (entry.keywords || []).join(', ') : '');
      const [content, setContent] = useState(entry ? entry.content : '');
      const [error, setError] = useState('');
      const [saving, setSaving] = useState(false);
      const [confirming, setConfirming] = useState(false);

      const save = async () => {
        if (saving) return;
        if (!title.trim() || !content.trim()) {
          setError(t('kb.required'));
          return;
        }
        setError('');
        setSaving(true);
        try {
          const saved = await actions.mutate('knowledge.save', {
            id: entry ? entry.id : undefined,
            title,
            category,
            keywords,
            content,
          });
          actions.notify(teamMode && saved && saved.status === 'pending' ? t('team.reviewPendingHint') : t('kb.saved'));
          onSaved(saved);
        } catch (err) {
          setError(extractMessage(t, err));
        } finally {
          setSaving(false);
        }
      };

      const remove = async () => {
        if (!entry || saving) return;
        setSaving(true);
        try {
          await actions.mutate('knowledge.delete', { id: entry.id });
          actions.notify(t('kb.deleted'));
          if (onDeleted) onDeleted();
        } catch (err) {
          setError(extractMessage(t, err));
        } finally {
          setSaving(false);
          setConfirming(false);
        }
      };

      const review = async action => {
        if (!entry || saving) return;
        setSaving(true);
        try {
          await actions.mutate('team.reviewKnowledge', { id: entry.id, action });
          actions.notify(t(action === 'approve' ? 'team.review.approved' : 'team.review.rejectedMsg'));
        } catch (err) {
          setError(extractMessage(t, err));
        } finally {
          setSaving(false);
        }
      };

      return h(
        Card,
        {
          title: entry ? `${entry.id} · ${t('kb.title')}` : t('kb.new'),
          actions: entry
            ? h(
                'div',
                { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                entry.status ? h(ReviewChip, { t, status: entry.status }) : null,
                teamMode && isAdmin && entry.status === 'pending'
                  ? h(PanelButton, { small: true, disabled: saving || actions.busy, onClick: () => review('approve') }, t('team.review.approve'))
                  : null,
                teamMode && isAdmin && entry.status === 'pending'
                  ? h(PanelButton, { small: true, disabled: saving || actions.busy, onClick: () => review('reject') }, t('team.review.reject'))
                  : null,
              )
            : null,
        },
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 } },
          h(Field, { label: t('kb.entryTitle') }, h(TextInput, { value: title, onChange: setTitle })),
          h(Field, { label: t('kb.category') }, h(TextInput, { value: category, onChange: setCategory })),
        ),
        h(Field, { label: t('kb.keywords') }, h(TextInput, { value: keywords, onChange: setKeywords })),
        h(Field, { label: t('kb.content') }, h(TextArea, { value: content, onChange: setContent, minHeight: 280 })),
        error ? h('div', { role: 'alert', style: { fontSize: 12, color: C.error } }, error) : null,
        entry && entry.reviewNote ? h('div', { style: { fontSize: 11.5, color: C.text3 } }, `${t('team.reviewNote')}: ${entry.reviewNote}`) : null,
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h(PanelButton, { primary: true, disabled: saving || actions.busy, onClick: save }, saving ? t('common.loading') : t('kb.save')),
          onCancel ? h(PanelButton, { disabled: saving, onClick: onCancel }, t('common.cancel')) : null,
          entry
            ? confirming
              ? h(
                  React.Fragment,
                  null,
                  h(PanelButton, { danger: true, disabled: saving, onClick: remove }, t('common.confirmDelete')),
                  h(PanelButton, { onClick: () => setConfirming(false) }, t('common.cancel')),
                )
              : h(PanelButton, { danger: true, disabled: saving, onClick: () => setConfirming(true) }, t('common.delete'))
            : null,
        ),
      );
    }

    // ---------- settings ----------

    function TeamPanel({ t, data, actions }) {
      const meta = data.meta || {};
      const config = meta.teamConfig || { mode: 'local', serverUrl: '' };
      const session = meta.session || null;
      const inTeamMode = config.mode === 'team';
      const me = data.me || (session && session.member) || null;
      const isAdmin = Boolean(me && me.role === 'admin');
      const team = data.team || (session && session.team) || null;
      const members = Array.isArray(data.members) ? data.members : [];
      const invites = Array.isArray(data.invites) ? data.invites : [];
      const [serverUrl, setServerUrl] = useState(config.serverUrl || (session && session.serverUrl) || '');
      const [authTab, setAuthTab] = useState('login');
      const [loginForm, setLoginForm] = useState({ login: '', password: '' });
      const [bootForm, setBootForm] = useState({ token: '', teamName: '', name: '', login: '', password: '' });
      const [joinForm, setJoinForm] = useState({ code: '', name: '', login: '', password: '' });
      const [memberForm, setMemberForm] = useState({ name: '', login: '', password: '', role: 'agent' });
      const [inviteForm, setInviteForm] = useState({ role: 'agent', hours: '72' });
      const [createdInvite, setCreatedInvite] = useState(null);
      const [resetFor, setResetFor] = useState(null);
      const [resetPassword, setResetPassword] = useState('');
      const [teamName, setTeamName] = useState(team ? team.name || '' : '');
      const [activity, setActivity] = useState(null);
      const [activityLoading, setActivityLoading] = useState(false);
      const [confirmImport, setConfirmImport] = useState(false);

      useEffect(() => {
        setServerUrl(config.serverUrl || '');
      }, [config.serverUrl]);
      useEffect(() => {
        setTeamName(team ? team.name || '' : '');
      }, [team ? team.name : '']);

      const doAction = async (action, payload) => {
        try {
          return await actions.mutate(action, payload);
        } catch (error) {
          return null;
        }
      };

      const configuredServer = () => (serverUrl.trim() || config.serverUrl || (session && session.serverUrl) || '');

      const saveServer = async () => {
        const result = await doAction('team.configure', { mode: config.mode, serverUrl: serverUrl.trim() });
        if (result) actions.notify(t('team.saveServerOk'));
      };
      const switchMode = async () => {
        const nextMode = inTeamMode ? 'local' : 'team';
        const result = await doAction('team.configure', { mode: nextMode, serverUrl: configuredServer() });
        if (result) actions.notify(t('team.modeChanged'));
      };
      const login = async () => {
        const result = await doAction('team.login', { serverUrl: configuredServer(), login: loginForm.login.trim(), password: loginForm.password });
        if (result) setLoginForm({ login: loginForm.login, password: '' });
      };
      const bootstrap = async () => {
        const result = await doAction('team.bootstrap', {
          serverUrl: configuredServer(),
          token: bootForm.token.trim(),
          teamName: bootForm.teamName.trim(),
          name: bootForm.name.trim(),
          login: bootForm.login.trim(),
          password: bootForm.password,
        });
        if (result) setBootForm({ token: '', teamName: '', name: '', login: '', password: '' });
      };
      const acceptInvite = async () => {
        const result = await doAction('team.acceptInvite', {
          serverUrl: configuredServer(),
          code: joinForm.code.trim(),
          name: joinForm.name.trim(),
          login: joinForm.login.trim(),
          password: joinForm.password,
        });
        if (result) setJoinForm({ code: '', name: '', login: '', password: '' });
      };
      const logout = async () => {
        const result = await doAction('team.logout', {});
        if (result) actions.notify(t('team.loggedOut'));
      };
      const createMember = async () => {
        const result = await doAction('team.member.create', {
          name: memberForm.name.trim(),
          login: memberForm.login.trim(),
          password: memberForm.password,
          role: memberForm.role,
        });
        if (result) {
          setMemberForm({ name: '', login: '', password: '', role: 'agent' });
          actions.notify(t('team.member.added'));
        }
      };
      const updateMember = async (memberId, payload) => {
        const result = await doAction('team.member.update', { memberId, ...payload });
        if (result) actions.notify(t('team.member.updated'));
      };
      const disableMember = async memberId => {
        const result = await doAction('team.member.disable', { memberId });
        if (result) actions.notify(t('team.member.updated'));
      };
      const resetMemberPassword = async memberId => {
        const result = await doAction('team.member.resetPassword', { memberId, password: resetPassword });
        if (result) {
          setResetFor(null);
          setResetPassword('');
          actions.notify(t('team.member.updated'));
        }
      };
      const createInvite = async () => {
        const result = await doAction('team.invite.create', { role: inviteForm.role, expiresInHours: Number(inviteForm.hours) || 72 });
        if (result && result.invite) {
          setCreatedInvite(result.invite);
          actions.notify(t('team.invite.created'));
        }
      };
      const deleteInvite = async id => {
        const result = await doAction('team.invite.delete', { id });
        if (result) actions.notify(t('team.member.updated'));
      };
      const copyInviteCode = async code => {
        try {
          await copyText(code);
          actions.notify(t('team.invite.copied'));
        } catch (error) {
          actions.notify(t('common.copyFailed'), 'error');
        }
      };
      const renameTeam = async () => {
        const result = await doAction('team.rename', { name: teamName.trim() });
        if (result) actions.notify(t('team.modeChanged'));
      };
      const loadActivity = async () => {
        setActivityLoading(true);
        try {
          const json = await postAction('team.activity', { limit: 30 });
          const result = json && json.result ? json.result : null;
          setActivity(Array.isArray(result && result.activity) ? result.activity : []);
        } catch (error) {
          actions.notify(t('toast.error', { message: extractMessage(t, error) }), 'error');
        } finally {
          setActivityLoading(false);
        }
      };
      const importLocal = async () => {
        const result = await doAction('team.importLocal', {});
        if (result) actions.notify(t('team.imported'));
      };
      const forceImportLocal = async () => {
        const result = await doAction('team.importLocal', { force: true });
        setConfirmImport(false);
        if (result) actions.notify(t('team.imported'));
      };

      const roleOptions = [
        { value: 'agent', label: t('team.role.agent') },
        { value: 'admin', label: t('team.role.admin') },
      ];

      const authForms = {
        login: h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 } },
            h(Field, { label: t('team.loginName') }, h(TextInput, { value: loginForm.login, onChange: value => setLoginForm(prev => ({ ...prev, login: value })) })),
            h(Field, { label: t('team.password') }, h(TextInput, { type: 'password', value: loginForm.password, onChange: value => setLoginForm(prev => ({ ...prev, password: value })) })),
          ),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end' } }, h(PanelButton, { primary: true, small: true, disabled: actions.busy, onClick: login }, t('team.doLogin'))),
        ),
        bootstrap: h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          h('p', { style: { margin: 0, fontSize: 11.5, color: C.text3, lineHeight: 1.6 } }, t('team.bootstrapHint')),
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 } },
            h(Field, { label: t('team.bootstrapToken') }, h(TextInput, { value: bootForm.token, onChange: value => setBootForm(prev => ({ ...prev, token: value })) })),
            h(Field, { label: t('team.teamName') }, h(TextInput, { value: bootForm.teamName, onChange: value => setBootForm(prev => ({ ...prev, teamName: value })) })),
            h(Field, { label: t('team.adminName') }, h(TextInput, { value: bootForm.name, onChange: value => setBootForm(prev => ({ ...prev, name: value })) })),
            h(Field, { label: t('team.loginName') }, h(TextInput, { value: bootForm.login, onChange: value => setBootForm(prev => ({ ...prev, login: value })) })),
            h(Field, { label: t('team.password') }, h(TextInput, { type: 'password', value: bootForm.password, onChange: value => setBootForm(prev => ({ ...prev, password: value })) })),
          ),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end' } }, h(PanelButton, { primary: true, small: true, disabled: actions.busy, onClick: bootstrap }, t('team.doBootstrap'))),
        ),
        invite: h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 } },
            h(Field, { label: t('team.inviteCode') }, h(TextInput, { value: joinForm.code, onChange: value => setJoinForm(prev => ({ ...prev, code: value })) })),
            h(Field, { label: t('team.yourName') }, h(TextInput, { value: joinForm.name, onChange: value => setJoinForm(prev => ({ ...prev, name: value })) })),
            h(Field, { label: t('team.loginName') }, h(TextInput, { value: joinForm.login, onChange: value => setJoinForm(prev => ({ ...prev, login: value })) })),
            h(Field, { label: t('team.password') }, h(TextInput, { type: 'password', value: joinForm.password, onChange: value => setJoinForm(prev => ({ ...prev, password: value })) })),
          ),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end' } }, h(PanelButton, { primary: true, small: true, disabled: actions.busy, onClick: acceptInvite }, t('team.doAcceptInvite'))),
        ),
      };

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 860 } },
        h(
          Card,
          {
            title: t('team.title'),
            actions: h(Chip, { color: inTeamMode ? C.brand : C.text3, border: inTeamMode ? C.brand : C.border }, inTeamMode ? t('team.mode.team') : t('team.mode.local')),
          },
          h('p', { style: { margin: 0, fontSize: 12, color: C.text2, lineHeight: 1.7 } }, t('team.modeDesc')),
          meta.teamError ? h('div', { role: 'alert', style: { fontSize: 12, color: C.error } }, t('team.connectionError', { message: meta.teamError })) : null,
          h(
            'div',
            { style: { display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' } },
            h('div', { style: { flex: '1 1 240px', minWidth: 0 } }, h(Field, { label: t('team.serverUrl'), hint: t('team.serverUrlHint') }, h(TextInput, { value: serverUrl, onChange: setServerUrl, placeholder: 'http://192.168.1.20:7788' }))),
            h(PanelButton, { small: true, disabled: actions.busy, onClick: saveServer }, t('team.saveServer')),
            h(PanelButton, { small: true, disabled: actions.busy, onClick: switchMode }, inTeamMode ? t('team.switchToLocal') : t('team.switchToTeam')),
          ),
          session
            ? h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.borderSoft}`, background: C.bg } },
                h('span', { style: { fontSize: 12.5, fontWeight: 600, color: C.text } }, t('team.loggedInAs', { name: (session.member && session.member.name) || (me && me.name) || '—', role: t(`team.role.${(session.member && session.member.role) === 'admin' ? 'admin' : 'agent'}`) })),
                team && team.name ? h('span', { style: { fontSize: 12, color: C.text2 } }, `· ${team.name}`) : null,
                h('span', { style: { flex: '1 1 auto' } }),
                h(PanelButton, { small: true, disabled: actions.busy, onClick: logout }, t('team.logout')),
              )
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px', borderRadius: 10, border: `1px solid ${C.borderSoft}`, background: C.bg } },
                h('span', { style: { fontSize: 12.5, fontWeight: 600, color: C.text } }, t('team.notLoggedIn')),
                h(
                  'div',
                  { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                  ['login', 'bootstrap', 'invite'].map(id =>
                    h(
                      'button',
                      {
                        key: id,
                        type: 'button',
                        onClick: () => setAuthTab(id),
                        'aria-pressed': authTab === id,
                        style: {
                          padding: '5px 10px',
                          borderRadius: 999,
                          border: `1px solid ${authTab === id ? C.brand : C.border}`,
                          background: authTab === id ? C.hover : 'transparent',
                          color: authTab === id ? C.text : C.text2,
                          fontFamily: 'inherit',
                          fontSize: 12,
                          cursor: 'pointer',
                        },
                      },
                      t(`team.auth.${id}`),
                    ),
                  ),
                ),
                authForms[authTab],
              ),
        ),
        inTeamMode && !session
          ? h(Card, { title: t('team.import') }, h('p', { style: { margin: 0, fontSize: 12, color: C.text2, lineHeight: 1.7 } }, t('team.importHint')))
          : null,
        session
          ? h(
              Card,
              { title: t('team.teamInfo') },
              h(
                'div',
                { style: { display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' } },
                h('div', { style: { flex: '1 1 220px', minWidth: 0 } }, h(Field, { label: t('team.renameTeam') }, h(TextInput, { value: teamName, onChange: setTeamName, disabled: !isAdmin }))),
                isAdmin ? h(PanelButton, { small: true, disabled: actions.busy || !teamName.trim(), onClick: renameTeam }, t('team.saveTeamName')) : null,
              ),
              h(
                'div',
                { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                h(PanelButton, { small: true, disabled: actions.busy || !inTeamMode, onClick: importLocal }, t('team.import')),
                confirmImport
                  ? h(PanelButton, { small: true, danger: true, disabled: actions.busy || !inTeamMode, onClick: forceImportLocal }, t('team.importForceConfirm'))
                  : h(PanelButton, { small: true, disabled: actions.busy || !inTeamMode, onClick: () => setConfirmImport(true) }, t('team.importForce')),
                confirmImport ? h(PanelButton, { small: true, onClick: () => setConfirmImport(false) }, t('common.cancel')) : null,
                h('span', { style: { fontSize: 11.5, color: C.text3, lineHeight: 1.6 } }, confirmImport ? t('team.importForceHint') : t('team.importHint')),
              ),
            )
          : null,
        session
          ? h(
              Card,
              { title: `${t('team.members')} (${members.length})` },
              isAdmin
                ? h(
                    'div',
                    { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' } },
                    h(Field, { label: t('team.member.name') }, h(TextInput, { value: memberForm.name, onChange: value => setMemberForm(prev => ({ ...prev, name: value })) })),
                    h(Field, { label: t('team.member.login') }, h(TextInput, { value: memberForm.login, onChange: value => setMemberForm(prev => ({ ...prev, login: value })) })),
                    h(Field, { label: t('team.member.addPassword') }, h(TextInput, { type: 'password', value: memberForm.password, onChange: value => setMemberForm(prev => ({ ...prev, password: value })) })),
                    h(Field, { label: t('team.member.role') }, h(SelectInput, { value: memberForm.role, onChange: value => setMemberForm(prev => ({ ...prev, role: value })), options: roleOptions })),
                    h(PanelButton, { primary: true, small: true, disabled: actions.busy || !memberForm.name.trim() || !memberForm.login.trim() || !memberForm.password, onClick: createMember }, t('team.member.add')),
                  )
                : h('p', { style: { margin: 0, fontSize: 11.5, color: C.text3 } }, t('team.members.readonly')),
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                members.map(member =>
                  h(
                    'div',
                    { key: member.id, style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.borderSoft}`, background: C.bg } },
                    h(
                      'div',
                      { style: { flex: '1 1 160px', minWidth: 0 } },
                      h('div', { style: { fontSize: 12.5, fontWeight: 600, color: C.text } }, member.name || member.login || member.id),
                      h('div', { style: { fontSize: 11.5, color: C.text3 } }, `${member.login || ''} · ${t(`team.role.${member.role === 'admin' ? 'admin' : 'agent'}`)}`),
                    ),
                    h(Chip, { color: member.status === 'disabled' ? C.error : C.text3, border: member.status === 'disabled' ? C.error : C.border }, member.status === 'disabled' ? t('team.member.statusDisabled') : t('team.member.statusActive')),
                    isAdmin
                      ? h(SelectInput, { value: member.role, disabled: actions.busy, options: roleOptions, ariaLabel: t('team.member.role'), onChange: value => updateMember(member.id, { role: value }), style: { height: 26, fontSize: 12, padding: '0 6px' } })
                      : null,
                    isAdmin
                      ? member.status === 'disabled'
                        ? h(PanelButton, { small: true, disabled: actions.busy, onClick: () => updateMember(member.id, { status: 'active' }) }, t('team.member.enable'))
                        : h(PanelButton, { small: true, disabled: actions.busy, onClick: () => disableMember(member.id) }, t('team.member.disable'))
                      : null,
                    isAdmin ? h(PanelButton, { small: true, disabled: actions.busy, onClick: () => { setResetFor(member.id); setResetPassword(''); } }, t('team.member.reset')) : null,
                    isAdmin && resetFor === member.id
                      ? h(
                          'div',
                          { style: { display: 'flex', gap: 6, flexWrap: 'wrap', width: '100%' } },
                          h(TextInput, { type: 'password', value: resetPassword, onChange: setResetPassword, placeholder: t('team.member.newPassword'), ariaLabel: t('team.member.newPassword') }),
                          h(PanelButton, { primary: true, small: true, disabled: actions.busy || !resetPassword, onClick: () => resetMemberPassword(member.id) }, t('team.member.doReset')),
                        )
                      : null,
                  ),
                ),
              ),
            )
          : null,
        session && isAdmin
          ? h(
              Card,
              { title: t('team.invites') },
              h(
                'div',
                { style: { display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' } },
                h(Field, { label: t('team.invite.role') }, h(SelectInput, { value: inviteForm.role, onChange: value => setInviteForm(prev => ({ ...prev, role: value })), options: roleOptions })),
                h(Field, { label: t('team.invite.hours') }, h(TextInput, { type: 'number', value: inviteForm.hours, onChange: value => setInviteForm(prev => ({ ...prev, hours: value })) })),
                h(PanelButton, { primary: true, small: true, disabled: actions.busy, onClick: createInvite }, t('team.invite.create')),
              ),
              createdInvite
                ? h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.brand}`, background: C.bg } },
                    h('span', { style: { fontSize: 12, color: C.text2 } }, t('team.invite.code')),
                    h('code', { style: { fontSize: 13, letterSpacing: 1, color: C.text, wordBreak: 'break-all' } }, createdInvite.code),
                    h(PanelButton, { small: true, onClick: () => copyInviteCode(createdInvite.code) }, t('common.copied')),
                  )
                : null,
              invites.length === 0
                ? h(EmptyState, { text: t('team.invite.empty') })
                : h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                    invites.map(invite =>
                      h(
                        'div',
                        { key: invite.id, style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.borderSoft}`, background: C.bg } },
                        h('span', { style: { fontSize: 12, fontWeight: 600 } }, t(`team.role.${invite.role === 'admin' ? 'admin' : 'agent'}`)),
                        h('span', { style: { fontSize: 11.5, color: C.text2 } }, invite.usedBy ? `${invite.usedByName || invite.usedBy}` : t('team.invite.expires', { time: fmtTime(invite.expiresAt) })),
                        h('span', { style: { flex: '1 1 auto' } }),
                        h(PanelButton, { small: true, danger: true, disabled: actions.busy, onClick: () => deleteInvite(invite.id) }, t('team.invite.delete')),
                      ),
                    ),
                  ),
            )
          : null,
        session
          ? h(
              Card,
              {
                title: t('team.activity'),
                actions: h(PanelButton, { small: true, disabled: activityLoading, onClick: loadActivity }, activityLoading ? t('common.loading') : t('team.activity.load')),
              },
              activity === null
                ? null
                : activity.length === 0
                  ? h(EmptyState, { text: t('team.activity.empty') })
                  : h(
                      'div',
                      { style: { display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflow: 'auto' } },
                      activity.map(item =>
                        h(
                          'div',
                          { key: item.id, style: { display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 12, color: C.text2, lineHeight: 1.6 } },
                          h('span', { style: { color: C.text3, flex: '0 0 auto', fontSize: 11 } }, fmtTime(item.at)),
                          h('span', { style: { color: C.text, fontWeight: 600, flex: '0 0 auto' } }, item.actorName || '—'),
                          h('span', { style: { minWidth: 0, wordBreak: 'break-word' } }, item.summary || ''),
                        ),
                      ),
                    ),
            )
          : null,
      );
    }

    function SettingsPage({ t, data, actions }) {
      const source = data.settings || {};
      const [form, setForm] = useState({
        storeName: source.storeName || '',
        sellerName: source.sellerName || '',
        supportEmail: source.supportEmail || '',
        signature: source.signature || '',
        handlingDays: String(source.handlingDays ?? 2),
        returnDays: String(source.returnDays ?? 30),
        defaultLanguage: source.defaultLanguage || 'en',
      });
      const [saving, setSaving] = useState(false);
      useEffect(() => {
        const next = data.settings || {};
        setForm({
          storeName: next.storeName || '',
          sellerName: next.sellerName || '',
          supportEmail: next.supportEmail || '',
          signature: next.signature || '',
          handlingDays: String(next.handlingDays ?? 2),
          returnDays: String(next.returnDays ?? 30),
          defaultLanguage: next.defaultLanguage || 'en',
        });
      }, [actions.refreshVersion]);
      const set = (key, value) => setForm(prev => ({ ...prev, [key]: value }));

      const save = async () => {
        if (saving) return;
        const handling = Number(form.handlingDays);
        const returnDays = Number(form.returnDays);
        if (form.handlingDays.trim() === '' || !Number.isInteger(handling) || handling < 0 || handling > 30) {
          actions.notify(t('set.invalidHandling'), 'error');
          return;
        }
        if (form.returnDays.trim() === '' || !Number.isInteger(returnDays) || returnDays < 0 || returnDays > 120) {
          actions.notify(t('set.invalidReturn'), 'error');
          return;
        }
        setSaving(true);
        try {
          await actions.mutate('settings.save', {
            ...form,
            handlingDays: handling,
            returnDays,
          });
          actions.notify(t('set.saved'));
        } catch (error) {
          // reported by mutate
        } finally {
          setSaving(false);
        }
      };

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 860 } },
        h(
          Card,
          { title: t('set.title') },
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 } },
            h(Field, { label: t('set.storeName') }, h(TextInput, { value: form.storeName, onChange: value => set('storeName', value) })),
            h(Field, { label: t('set.sellerName') }, h(TextInput, { value: form.sellerName, onChange: value => set('sellerName', value) })),
            h(Field, { label: t('set.supportEmail') }, h(TextInput, { value: form.supportEmail, onChange: value => set('supportEmail', value) })),
            h(Field, { label: t('set.signature') }, h(TextArea, { value: form.signature, onChange: value => set('signature', value), minHeight: 64 })),
            h(Field, { label: t('set.handlingDays') }, h(TextInput, { type: 'number', value: form.handlingDays, onChange: value => set('handlingDays', value) })),
            h(
              Field,
              { label: t('set.returnDays') },
              h(TextInput, { type: 'number', value: form.returnDays, onChange: value => set('returnDays', value) }),
            ),
            h(
              Field,
              { label: t('set.defaultLanguage'), hint: t('set.langHint') },
              h(SelectInput, {
                value: form.defaultLanguage,
                disabled: true,
                options: [{ value: 'en', label: t('set.langEn') }],
              }),
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'flex-end' } },
            h(PanelButton, { primary: true, disabled: saving || actions.busy, onClick: save }, saving ? t('common.loading') : t('set.save')),
          ),
        ),
        h(TeamPanel, { t, data, actions }),
        h(
          Card,
          { title: t('set.dataDir') },
          h(
            'code',
            { style: { fontSize: 12, color: C.text2, wordBreak: 'break-all', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' } },
            (data.meta && data.meta.dataDir) || '—',
          ),
        ),
        h(
          Card,
          { title: t('set.noteTitle') },
          h('p', { style: { margin: 0, fontSize: 12.5, color: C.text2, lineHeight: 1.7 } }, t('set.note')),
          h('p', { style: { margin: 0, fontSize: 12, color: C.text3, lineHeight: 1.6 } }, t('set.demo')),
          h('h4', { style: { margin: '4px 0 0', fontSize: 12.5, fontWeight: 600 } }, t('set.workflowTitle')),
          h('p', { style: { margin: 0, fontSize: 12.5, color: C.text2, lineHeight: 1.7 } }, t('set.workflow1')),
          h('p', { style: { margin: 0, fontSize: 12.5, color: C.text2, lineHeight: 1.7 } }, t('set.workflow2')),
          h('p', { style: { margin: 0, fontSize: 12.5, color: C.text2, lineHeight: 1.7 } }, t('set.workflow3')),
        ),
      );
    }

    // ---------- main app ----------

    function KaidunApp({ t, onReturn }) {
      const [data, setData] = useState(null);
      const [loadError, setLoadError] = useState(null);
      const [tab, setTab] = useState('dashboard');
      const [selectedCaseId, setSelectedCaseId] = useState(null);
      const [selectedOrderId, setSelectedOrderId] = useState(null);
      const [busy, setBusy] = useState(false);
      const [toast, setToast] = useState(null);
      const [drafts, setDrafts] = useState({});
      const [refreshVersion, setRefreshVersion] = useState(0);
      const toastTimer = useRef(null);
      const busyCount = useRef(0);
      const pollBusy = useRef(false);

      const notify = (text, kind) => {
        setToast({ text, kind: kind || 'success' });
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 2600);
      };

      useEffect(() => {
        return () => {
          if (toastTimer.current) clearTimeout(toastTimer.current);
        };
      }, []);

      const load = async () => {
        try {
          const next = await fetchState();
          setData(next);
          setLoadError(null);
          setRefreshVersion(value => value + 1);
          return true;
        } catch (error) {
          const message = extractMessage(t, error);
          if (data) notify(t('app.refreshFailed', { message }), 'error');
          else setLoadError(message);
          return false;
        }
      };

      useEffect(() => {
        load();
      }, []);

      useEffect(() => {
        const metaNow = data && data.meta ? data.meta : null;
        if (!metaNow || metaNow.mode !== 'team' || !metaNow.session) return undefined;
        const timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          if (pollBusy.current) return;
          pollBusy.current = true;
          fetchState()
            .then(next => {
              setData(next);
              setRefreshVersion(value => value + 1);
            })
            .catch(() => {})
            .finally(() => {
              pollBusy.current = false;
            });
        }, 15000);
        return () => clearInterval(timer);
      }, [data && data.meta ? data.meta.mode : 'local', data && data.meta && data.meta.session ? 'signed' : 'anon']);

      useEffect(() => {
        if (!data || selectedCaseId) return;
        const list = Array.isArray(data.conversations) ? data.conversations : [];
        if (list.length === 0) return;
        const first = list.slice().sort((a, b) => (PRIORITY_WEIGHT[a.priority] ?? 1) - (PRIORITY_WEIGHT[b.priority] ?? 1) || String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
        if (first) setSelectedCaseId(first.id);
      }, [data, selectedCaseId]);

      const beginBusy = () => {
        busyCount.current += 1;
        setBusy(true);
      };
      const endBusy = () => {
        busyCount.current = Math.max(0, busyCount.current - 1);
        if (busyCount.current === 0) setBusy(false);
      };

      const mutate = async (action, payload) => {
        beginBusy();
        try {
          const json = await postAction(action, payload);
          setData(json.data);
          return json.result;
        } catch (error) {
          notify(t('toast.error', { message: extractMessage(t, error) }), 'error');
          throw error;
        } finally {
          endBusy();
        }
      };

      const suggest = async conversationId => {
        beginBusy();
        try {
          const json = await postAction('assistant.suggest', { conversationId });
          return json.data;
        } catch (error) {
          notify(t('toast.error', { message: extractMessage(t, error) }), 'error');
          return null;
        } finally {
          endBusy();
        }
      };

      const actions = {
        busy,
        drafts,
        refreshVersion,
        getDraft: conversationId => drafts[conversationId] || '',
        setDraft: (conversationId, value) =>
          setDrafts(prev => {
            if ((prev[conversationId] || '') === value) return prev;
            return { ...prev, [conversationId]: value };
          }),
        notify,
        mutate,
        suggest,
        setTab,
        selectCase: id => setSelectedCaseId(id),
        selectOrder: id => setSelectedOrderId(id),
        openCase: id => {
          setSelectedCaseId(id);
          setTab('dashboard');
        },
        openOrder: id => {
          setSelectedOrderId(id);
          setTab('orders');
        },
        newCase: async () => {
          try {
            const result = await mutate('conversation.create', { subject: t('cases.untitled'), message: '' });
            if (result && result.id) {
              setSelectedCaseId(result.id);
              setTab('dashboard');
              notify(t('cases.created'));
            }
            return result;
          } catch (err) {
            return null;
          }
        },
      };

      let content = null;
      const meta = (data && data.meta) || {};
      const teamBanner = meta.mode === 'team' && !meta.session
        ? t('team.notLoggedInBanner')
        : meta.teamError
          ? t('team.connectionError', { message: meta.teamError })
          : '';
      if (loadError) {
        content = h(
          Card,
          null,
          h(EmptyState, { text: t('app.loadFailed', { message: loadError }) }),
          h('div', { style: { display: 'flex', justifyContent: 'center' } }, h(PanelButton, { primary: true, onClick: load }, t('app.retry'))),
        );
      } else if (!data) {
        content = h(Card, null, h(EmptyState, { text: t('app.loading') }));
      } else {
        const page = (id, node) =>
          h('div', { key: id, style: { display: tab === id ? 'block' : 'none', minWidth: 0 } }, node);
        content = [
          page('dashboard', h(DashboardPage, { t, data, actions, selectedId: selectedCaseId })),
          page('orders', h(OrdersPage, { t, data, selectedId: selectedOrderId, actions })),
          page('templates', h(TemplatesPage, { t, data, actions })),
          page('knowledge', h(KnowledgePage, { t, data, actions })),
          page('settings', h(SettingsPage, { t, data, actions })),
        ];
      }

      return h(
        'div',
        {
          style: {
            position: 'relative',
            height: '100%',
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            background: C.bg,
            color: C.text,
            fontFamily: 'var(--dsw-font-family)',
          },
        },
        h(
          'header',
          { style: { flex: 'none', borderBottom: `1px solid ${C.borderSoft}`, padding: '14px 20px 0', background: C.bg } },
          h(
            'div',
            { style: { maxWidth: 1280, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 8 } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' } },
              h(
                'div',
                { style: { flex: '1 1 220px', minWidth: 0 } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                  h('h1', { style: { margin: 0, fontSize: 17, fontWeight: 700, lineHeight: '24px' } }, t('app.title')),
                  h(
                    Chip,
                    { color: C.brand, border: C.brand },
                    data && data.meta && data.meta.mode === 'team'
                      ? `${t('app.badgeTeam')}${data.team && data.team.name ? ` · ${data.team.name}` : ''}`
                      : t(data && data.meta && data.meta.demo ? 'app.badge' : 'app.badgeLive'),
                  ),
                ),
                h('p', { style: { margin: '2px 0 0', fontSize: 12.5, color: C.text2 } }, t('app.subtitle')),
              ),
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h(PanelButton, { small: true, onClick: () => load(), disabled: busy }, t('app.refresh')),
                h(PanelButton, { small: true, onClick: onReturn }, t('app.return')),
              ),
            ),
            h(
              'nav',
              { style: { display: 'flex', gap: 2, flexWrap: 'wrap' } },
              NAV.map(item =>
                h(
                  'button',
                  {
                    key: item.id,
                    type: 'button',
                    onClick: () => setTab(item.id),
                    'aria-current': tab === item.id ? 'page' : undefined,
                    style: {
                      padding: '8px 12px',
                      background: 'transparent',
                      border: 'none',
                      borderBottom: `2px solid ${tab === item.id ? C.brand : 'transparent'}`,
                      color: tab === item.id ? C.text : C.text2,
                      fontFamily: 'inherit',
                      fontSize: 12.5,
                      fontWeight: tab === item.id ? 600 : 500,
                      cursor: 'pointer',
                    },
                  },
                  t(item.labelKey),
                ),
              ),
            ),
          ),
        ),
        teamBanner
          ? h(
              'div',
              {
                role: 'alert',
                style: {
                  flex: 'none',
                  padding: '8px 20px',
                  background: C.layer,
                  borderBottom: `1px solid ${C.border}`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                  fontSize: 12.5,
                  color: C.text2,
                },
              },
              h('span', { style: { flex: '1 1 240px', lineHeight: 1.6 } }, teamBanner),
              h(PanelButton, { small: true, onClick: () => setTab('settings') }, t('team.goSettings')),
            )
          : null,
        h(
          'main',
          { style: { flex: '1 1 auto', minHeight: 0, overflow: 'auto', padding: '16px 20px 28px', boxSizing: 'border-box' } },
          h('div', { style: { maxWidth: 1280, margin: '0 auto', minWidth: 0 } }, content),
        ),
        toast
          ? h(
              'div',
              {
                role: toast.kind === 'error' ? 'alert' : 'status',
                'aria-live': toast.kind === 'error' ? 'assertive' : 'polite',
                style: {
                  position: 'absolute',
                  left: '50%',
                  bottom: 20,
                  transform: 'translateX(-50%)',
                  zIndex: 60,
                  padding: '8px 14px',
                  borderRadius: 10,
                  border: `1px solid ${toast.kind === 'error' ? C.error : C.border}`,
                  background: C.layer,
                  color: toast.kind === 'error' ? C.error : C.text,
                  fontSize: 12.5,
                  boxShadow: '0 10px 30px rgba(0, 0, 0, 0.3)',
                  maxWidth: '80vw',
                },
              },
              toast.text,
            )
          : null,
      );
    }

    function KaidunIcon({ size, active }) {
      return h(
        'svg',
        {
          viewBox: '0 0 16 16',
          width: size,
          height: size,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: active ? 1.5 : 1.3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('path', { d: 'M3.2 8.2a4.8 4.8 0 0 1 9.6 0' }),
        h('rect', { x: '1.9', y: '7.6', width: '2.7', height: '4.2', rx: '1.2' }),
        h('rect', { x: '11.4', y: '7.6', width: '2.7', height: '4.2', rx: '1.2' }),
        h('path', { d: 'M12.7 11.6c0 1.6-1.8 2.8-4 2.8-1 0-2-.2-2.7-.6' }),
        h('circle', { cx: '6.2', cy: '13.8', r: '0.9', fill: 'currentColor', stroke: 'none' }),
      );
    }

    return {
      inject: ['slots', 'locale', 'layout'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'kaidun-cs: locale');
        const t = ctx.locale.bind(NS);

        ctx.effect(
          () => () => {
            try {
              if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL_ID) {
                ctx.layout.selectPanel(null);
              }
            } catch (error) {
              console.warn('[kaidun-cs] could not restore the conversation panel', error);
            }
          },
          'kaidun-cs: restore conversation on unload',
        );

        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: PANEL_ID,
              locale: NS,
              inject: () => ({
                onReturn: () => {
                  try {
                    ctx.layout.selectPanel(null);
                  } catch (error) {
                    console.warn('[kaidun-cs] could not return to conversation', error);
                  }
                },
              }),
            },
            KaidunApp,
          ),
        );

        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 7,
              locale: NS,
              label: () => t('entry.label'),
            },
            KaidunIcon,
          ),
        );
      },
    };
  },
});
