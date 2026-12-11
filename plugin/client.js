/**
 * 临床试验查阅 — Client half.
 *
 * 只认 NCT 号。单条和批量两种用法，判断引擎二选一：本地模型 / 智能体。
 *   单条：输入 NCT → 取官方登记 → 模型给类别，或让智能体看页面；也可直接开页面。
 *   批量：选一个名单 CSV（如 examples/sample_batch.csv）→ 模型整批评分 + 三档路由 / 智能体分批看。
 *
 * 面板只做展示与转发：取数走 Host 路由，判断走模型或智能体。
 */
window.__ModuleLoader__.load({
  id: '@local/clinical-trial-lookup',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const ID = '@local/clinical-trial-lookup'
    const KIND = 'ct-lookup'
    const NS = 'clinicalTrialLookup'
    const ROUTE = '/ct-lookup'
    const AGENT_BATCH = 20

    let t = (key) => key
    let ctxRef = null

    const COPY = {
      zh: {
        tab: '临床试验查阅',
        guide: '临床试验查阅',
        guideDesc: '按 NCT 查：模型判断、智能体看页面、自己打开页面',
        header: '查阅',
        headerTitle: '打开临床试验查阅面板',
        singleTitle: '单条',
        nctLabel: 'NCT 号',
        placeholder: 'NCT04769414',
        engine: '判断引擎',
        engineModel: '模型',
        engineAgent: '智能体',
        lookup: '查阅',
        openPage: '打开页面',
        modelBusy: '模型加载中…（约 15 秒）',
        agentBusy: '已发送…',
        loadingStudy: '正在取试验信息…',
        studyTitle: '官方登记',
        mesh: 'MeSH',
        summary: '摘要',
        snapshot: '登记版本',
        modelTitle: '模型输出',
        confidence: '置信度',
        top3: '候选',
        sent: '已发到后台查阅会话，当前对话不受影响。',
        sentBg: '已发到后台会话「临床试验查阅」，结果在那里。',
        bgHint: '智能体查阅走后台会话，不会出现在当前对话里。',
        noSession: '当前会话还没准备好。',
        badNct: '只支持 NCT 号，例如 NCT04769414。',
        failed: '失败：',
        batchTitle: '批量',
        pickFile: '选择名单 CSV',
        noFile: '未载入名单',
        loaded: '条已载入',
        runBatch: '批量查阅',
        runBatchNext: '继续发送',
        batchBusy: '处理中…',
        batchSent: '已发',
        judged: '已评分',
        exportCsv: '导出结果 CSV',
        routeAuto: '自动',
        routeReview: '待复核',
        routeAudit: '抽检',
        routeHint: '低于 0.8 自动进复核；高置信度里按 4% 随机抽检。',
        lowConfHint: '置信度低于 0.8，建议人工复核。',
        reviewBtn: '复核',
        autoBtn: '全自动校正',
        autoRunning: '校正中…',
        autoTitle: '智能体校正结果',
        resultsTitle: '结果',
        sourceHuman: '人工',
        sourceAgent: '智能体',
        saveFile: '保存到文件',
        finalLabelCol: '最终',
        agentCol: '智能体',
        differs: '与模型不一致',
        reviewTitle: '复核',
        reviewEmpty: '没有待复核的条目。',
        reviewDone: '全部复核完成。',
        reviewLeft: '剩余',
        finalLabel: '最终类别',
        noteLabel: '备注（可选）',
        saveNext: '保存并下一条',
        skip: '跳过',
        reviewAgent: '让智能体看',
        openBg: '打开后台会话',
        agentSuggestion: '智能体建议',
        adopt: '采纳',
        interventions: '干预',
        outcomes: '主要结局',
        collapse: '收起',
        clear: '清空',
        hint: '智能体查阅走后台会话，不会出现在当前对话里。',
        batchHint: 'CSV 需要 Nct 列；有 brief_title / conditions / Interventions_treatment / primary_outcomes_clean 更好。',
        trunc: '表格只显示前 200 行，导出含全部',
      },
      en: {
        tab: 'Trial lookup',
        guide: 'Trial lookup',
        guideDesc: 'By NCT: model, agent, or open the page yourself',
        header: 'Lookup',
        headerTitle: 'Open the clinical trial lookup panel',
        singleTitle: 'Single',
        nctLabel: 'NCT id',
        placeholder: 'NCT04769414',
        engine: 'Engine',
        engineModel: 'Model',
        engineAgent: 'Agent',
        lookup: 'Look up',
        openPage: 'Open page',
        modelBusy: 'Loading the model… (~15s)',
        agentBusy: 'Sent…',
        loadingStudy: 'Loading the trial…',
        studyTitle: 'Registry record',
        mesh: 'MeSH',
        summary: 'Summary',
        snapshot: 'Record version',
        modelTitle: 'Model output',
        confidence: 'Confidence',
        top3: 'Top 3',
        sent: 'Sent to the agent; see the conversation.',
        noSession: 'This session is not ready.',
        badNct: 'NCT id only, e.g. NCT04769414.',
        failed: 'Failed: ',
        batchTitle: 'Batch',
        pickFile: 'Choose CSV',
        noFile: 'No list loaded',
        loaded: 'rows loaded',
        runBatch: 'Run batch',
        runBatchNext: 'Send next',
        batchBusy: 'Working…',
        batchSent: 'sent',
        judged: 'scored',
        exportCsv: 'Export CSV',
        routeAuto: 'auto',
        routeReview: 'review',
        routeAudit: 'audit',
        routeHint: 'Below 0.8 goes to review; 4% of the high-confidence rows are sampled for audit.',
        lowConfHint: 'Confidence below 0.8 — a human should review this one.',
        reviewBtn: 'Review',
        autoBtn: 'Auto-correct',
        autoRunning: 'Correcting…',
        autoTitle: 'Agent correction results',
        resultsTitle: 'Results',
        sourceHuman: 'Human',
        sourceAgent: 'Agent',
        saveFile: 'Save to file',
        finalLabelCol: 'Final',
        agentCol: 'Agent',
        differs: 'differs from model',
        reviewTitle: 'Review',
        reviewEmpty: 'Nothing left to review.',
        reviewDone: 'Review complete.',
        reviewLeft: 'left',
        finalLabel: 'Final class',
        noteLabel: 'Note (optional)',
        saveNext: 'Save and next',
        skip: 'Skip',
        reviewAgent: 'Ask the agent',
        openBg: 'Open background session',
        agentSuggestion: 'Agent suggestion',
        adopt: 'Adopt',
        interventions: 'Interventions',
        outcomes: 'Primary outcomes',
        collapse: 'Collapse',
        clear: 'Clear',
        hint: 'Agent lookups run in a background session; the current conversation stays clean.',
        batchHint: 'The CSV needs an Nct column; brief_title / conditions / Interventions_treatment / primary_outcomes_clean are used when present.',
        trunc: 'Showing the first 200 rows; export has all',
      },
    }

    const S = {
      wrap: {
        display: 'flex', flexDirection: 'column', gap: '8px', height: '100%', minHeight: 0,
        overflowY: 'auto', boxSizing: 'border-box', padding: '12px 12px 16px',
        color: 'var(--dsw-alias-label-primary)', fontSize: '12.5px', lineHeight: 1.45, fontFamily: 'inherit',
      },
      label: { color: 'var(--dsw-alias-label-secondary)', fontSize: '11.5px' },
      input: {
        width: '100%', boxSizing: 'border-box', border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: '6px', background: 'var(--dsw-alias-bg-layer-1)', color: 'inherit',
        padding: '6px 8px', fontSize: '12.5px', fontFamily: 'inherit', outline: 'none',
      },
      select: {
        border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-2)',
        color: 'inherit', borderRadius: '6px', padding: '4px 6px', fontSize: '12.5px', fontFamily: 'inherit',
      },
      row: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' },
      primary: {
        border: '1px solid var(--dsw-alias-button-primary-fill)', background: 'var(--dsw-alias-button-primary-fill)',
        color: 'var(--dsw-alias-label-primary-foreground)', borderRadius: '6px', padding: '5px 10px',
        fontSize: '12.5px', fontFamily: 'inherit', cursor: 'pointer',
      },
      secondary: {
        border: '1px solid var(--dsw-alias-border-l3)', background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)', borderRadius: '6px', padding: '5px 10px',
        fontSize: '12.5px', fontFamily: 'inherit', cursor: 'pointer',
      },
      busy: { opacity: 0.6, cursor: 'default' },
      card: {
        border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-1)',
        borderRadius: '8px', padding: '8px 10px',
      },
      cardTitle: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11px', marginBottom: '4px' },
      title: { fontWeight: 600, fontSize: '12.5px', marginBottom: '4px' },
      chip: {
        display: 'inline-block', border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-2)', borderRadius: '999px', padding: '0 7px',
        margin: '0 4px 4px 0', fontSize: '11.5px',
      },
      meta: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11px' },
      summary: { color: 'var(--dsw-alias-label-secondary)', fontSize: '11.5px' },
      pred: { fontSize: '15px', fontWeight: 600 },
      barTrack: {
        height: '6px', background: 'var(--dsw-alias-bg-layer-2)', borderRadius: '3px',
        overflow: 'hidden', margin: '4px 0 6px',
      },
      ok: { color: 'var(--dsw-alias-state-success-primary)', fontSize: '11.5px' },
      err: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '11.5px', wordBreak: 'break-word' },
      hint: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11.5px' },
      divider: { borderTop: '1px solid var(--dsw-alias-border-l2)', margin: '4px 0' },
      sectionTitle: { fontWeight: 600, fontSize: '12px' },
      list: { display: 'flex', flexDirection: 'column', gap: '2px', maxHeight: '240px', overflowY: 'auto' },
      item: {
        display: 'flex', gap: '6px', alignItems: 'baseline', borderBottom: '1px solid var(--dsw-alias-border-l1)',
        padding: '2px 0', fontSize: '11.5px',
      },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '11px' },
      glyph: { display: 'block', flex: '0 0 auto' },
    }

    const IconGlyph = ({ size = 14 }) => h('svg', {
      viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': true, style: S.glyph,
    },
    h('circle', { cx: 7, cy: 7, r: 4.4, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 }),
    h('line', { x1: 10.4, y1: 10.4, x2: 14, y2: 14, stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))

    const NCT = /^NCT\d{8}$/i
    const BG_KEY = 'ct-lookup-bg-session'
    const CONF_THRESHOLD = 0.8
    const AUDIT_RATE = 0.04

    const CLASSES = [
      ['C01', '感染性疾病'], ['C04', '肿瘤'], ['C05', '肌肉骨骼疾病'], ['C06', '消化系统疾病'],
      ['C07', '口腔颌面疾病'], ['C08', '呼吸道疾病'], ['C09', '耳鼻喉疾病'], ['C10', '神经系统疾病'],
      ['C11', '眼科疾病'], ['C12', '泌尿生殖疾病'], ['C14', '心血管疾病'], ['C15', '血液和淋巴疾病'],
      ['C16', '先天性、遗传性及新生儿疾病'], ['C17', '皮肤和结缔组织疾病'], ['C18', '营养和代谢疾病'],
      ['C19', '内分泌系统疾病'], ['C20', '免疫系统疾病'], ['C21', '环境源疾病'],
      ['C23', '病理状况、体征和症状'], ['C24', '职业病'], ['C25', '化学诱导疾病'], ['C26', '创伤和损伤'],
      ['MENT', '心理疾病'], ['NONDIS', '非疾病'],
    ]
    const CLASS_NAME = Object.fromEntries(CLASSES)

    /** 稳定的哈希抽样：同一份名单每次抽到同一批，便于复核和复现。 */
    const stableHash = (value) => {
      let hash = 2166136261
      for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i)
        hash = Math.imul(hash, 16777619)
      }
      return (hash >>> 0) / 4294967296
    }

    /**
     * 全自动三档路由：
     *   review —— 模型置信度低于阈值，必须人工复核；
     *   audit  —— 置信度高，但被稳定哈希抽中，做随机抽检；
     *   auto   —— 直接采纳。
     */
    const routeOf = (nct, hit) => {
      if (!hit) return 'pending'
      if (typeof hit.confidence === 'number' && hit.confidence < CONF_THRESHOLD) return 'review'
      return stableHash(nct) < AUDIT_RATE ? 'audit' : 'auto'
    }
    const isNct = (value) => NCT.test(value.trim())
    const studyUrl = (nct) => `https://clinicaltrials.gov/study/${nct.toUpperCase()}`
    const pct = (value) => (typeof value === 'number' ? `${(value * 100).toFixed(1)}%` : '—')

    const parseCsv = (text) => {
      let source = text
      if (source.charCodeAt(0) === 0xfeff) source = source.slice(1)
      const firstBreak = source.indexOf('\n')
      const headerLine = firstBreak === -1 ? source : source.slice(0, firstBreak)
      let delimiter = ','
      if (headerLine.includes('\t') && !headerLine.includes(',')) delimiter = '\t'
      else if (headerLine.includes(';') && !headerLine.includes(',')) delimiter = ';'

      const rows = []
      let row = []
      let field = ''
      let quoted = false
      for (let i = 0; i < source.length; i += 1) {
        const ch = source[i]
        if (quoted) {
          if (ch === '"') {
            if (source[i + 1] === '"') { field += '"'; i += 1 } else quoted = false
          } else field += ch
          continue
        }
        if (ch === '"') quoted = true
        else if (ch === delimiter) { row.push(field); field = '' }
        else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = '' }
        else if (ch !== '\r') field += ch
      }
      if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row) }
      return rows.filter((entry) => entry.some((cell) => String(cell).trim().length > 0))
    }

    const ALIASES = {
      nct: ['nct', 'nctid', 'nctnumber', 'nct编号'],
      title: ['title', 'brieftitle', '标题'],
      conditions: ['conditions', 'condition', '条件'],
      interventions: ['interventions', 'intervention', 'interventionstreatment', '干预'],
      outcomes: ['outcomes', 'primaryoutcomesclean', 'primaryoutcome', '主要结局'],
    }
    const norm = (value) => String(value ?? '').toLowerCase().replace(/[\s_\-（）()【】[\]]/g, '')

    const pickColumn = (headers, aliases) => {
      const normalized = headers.map(norm)
      for (const alias of aliases) {
        const exact = normalized.indexOf(alias)
        if (exact !== -1) return exact
      }
      for (const alias of aliases) {
        if (alias.length < 2) continue
        const loose = normalized.findIndex((header) => header.includes(alias))
        if (loose !== -1) return loose
      }
      return -1
    }

    const decodeCsvBytes = (buffer) => {
      const bytes = new Uint8Array(buffer)
      let text = new TextDecoder('utf-8').decode(bytes)
      if (text.includes('\uFFFD')) {
        try { text = new TextDecoder('gbk').decode(bytes) } catch { /* keep utf-8 */ }
      }
      return text
    }

    const Panel = ({ sessionId }) => {
      const [nct, setNct] = useState('')
      const [engine, setEngine] = useState('model')
      const [study, setStudy] = useState(null)
      const [model, setModel] = useState(null)
      const [status, setStatus] = useState(null)
      const [loadingStudy, setLoadingStudy] = useState(false)
      const [predicting, setPredicting] = useState(false)
      const [sending, setSending] = useState(false)

      const [batch, setBatch] = useState({ fileName: '', rows: [], results: {}, sent: 0 })
      const [batchBusy, setBatchBusy] = useState(false)
      const [batchStatus, setBatchStatus] = useState(null)
      const [reviewMode, setReviewMode] = useState(false)
      const [decisions, setDecisions] = useState(() => {
        try {
          const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('ct-lookup-decisions') : null
          return raw ? JSON.parse(raw) : {}
        } catch {
          return {}
        }
      })
      const [reviewStudy, setReviewStudy] = useState(null)
      const [reviewDraft, setReviewDraft] = useState('')
      const [reviewNote, setReviewNote] = useState('')
      const [reviewBusy, setReviewBusy] = useState(false)
      const [bgId, setBgId] = useState(() => {
        try { return (typeof localStorage !== 'undefined' && localStorage.getItem(BG_KEY)) || '' } catch { return '' }
      })
      const [agentAnswer, setAgentAnswer] = useState(null)
      const [agentResults, setAgentResults] = useState(() => {
        try {
          const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('ct-lookup-agent-results') : null
          return raw ? JSON.parse(raw) : {}
        } catch {
          return {}
        }
      })
      const [savedPath, setSavedPath] = useState('')
      const [auto, setAuto] = useState({ running: false, done: 0, total: 0, message: '' })
      const answerDirRef = useRef('')
      const fileRef = useRef(null)
      const bgRef = useRef(null)

      const ensureAnswerDir = useCallback(async () => {
        if (answerDirRef.current) return answerDirRef.current
        try {
          const response = await fetch(`${ROUTE}/answer-dir`)
          const payload = await response.json()
          if (payload && payload.ok && payload.data?.dir) answerDirRef.current = payload.data.dir
        } catch {
          /* 拿不到就不要求写文件 */
        }
        return answerDirRef.current
      }, [])

      /** 一次判定的提示词：证据全部内联，禁止联网，只允许写文件。 */
      const buildJudgePrompt = useCallback((id, data, dir, modelHint) => {
        const lines = data ? [
          `条件：${data.conditions.join(' | ') || '—'}`,
          `MeSH：${data.meshes.map((item) => item.term).join('; ') || '无'}`,
          `干预：${data.interventions.join('; ') || '—'}`,
          `主要结局：${data.outcomes.join('; ') || '—'}`,
          `分期/入组/状态：${(data.phases ?? []).join('/') || '—'} / n=${data.enrollment ?? '—'} / ${data.status}`,
          `摘要：${(data.summary || '').slice(0, 400) || '—'}`,
        ].join('\n') : ''
        const hint = modelHint ? `\n模型初判：${modelHint}。你可以同意或不同意，但必须自己判断。` : ''
        const file = dir
          ? `\n最后把同一行 JSON 写入 ${dir}/${id}.json（只允许用写文件工具，不要联网）。`
          : ''
        return `你是临床试验分类助手。不要联网检索、不要调用 web 工具，只根据下面给出的官方登记信息判断，必须给出结论。

${lines}${hint}

判断这个试验的主要研究疾病属于 24 个疾病大类中的哪一类。只输出一行 JSON，不要解释：
{"label":"类别代码","confidence":"high|medium|low","reason":"不超过30字"}${file}`
      }, [])

      /** 取得（必要时创建）后台会话的 id。 */
      const ensureBackgroundId = useCallback(async () => {
        const sessions = ctxRef?.sessions
        if (!sessions || typeof sessions.create !== 'function') throw new Error(t('noSession'))
        const id = bgRef.current || (typeof localStorage !== 'undefined' ? localStorage.getItem(BG_KEY) : null)
        if (id) return id
        const created = await sessions.create({})
        bgRef.current = created
        setBgId(created)
        try {
          if (typeof localStorage !== 'undefined') localStorage.setItem(BG_KEY, created)
        } catch {
          /* 存不了就只在本次生效 */
        }
        try { await sessions.refresh() } catch { /* 列表刷新失败不影响发送 */ }
        try {
          await sessions.using(created, { source: 'controllerOperation' }, async (ref) => {
            const binding = await ref.ready
            await binding.session.rename('临床试验查阅（后台）')
          })
        } catch {
          /* 改名失败不影响发送 */
        }
        return created
      }, [])

      /** 把请求发到一个专用后台会话：当前对话里不会出现任何消息。 */
      const sendToBackground = useCallback(async (text) => {
        const sessions = ctxRef?.sessions
        if (!sessions) throw new Error(t('noSession'))
        const deliver = (id) => sessions.using(id, { source: 'controllerOperation' }, async (ref) => {
          const binding = await ref.ready
          return binding.session.prompt([{ type: 'text', text }], 'queue')
        })
        const id = await ensureBackgroundId()
        try {
          return await deliver(id)
        } catch {
          /* 会话被删了就重建一次 */
          bgRef.current = ''
          try { localStorage.removeItem(BG_KEY) } catch { /* ignore */ }
          const fresh = await ensureBackgroundId()
          return deliver(fresh)
        }
      }, [ensureBackgroundId])

      const fetchStudyData = useCallback(async (value) => {
        try {
          const response = await fetch(`${ROUTE}/study?nct=${encodeURIComponent(value)}`)
          const payload = await response.json()
          return payload && payload.ok ? payload.data : null
        } catch {
          return null
        }
      }, [])

      const pollFile = useCallback(async (name, timeoutMs) => {
        const started = Date.now()
        while (Date.now() - started < timeoutMs) {
          try {
            const response = await fetch(`${ROUTE}/file?name=${encodeURIComponent(name)}`)
            const payload = await response.json()
            if (payload && payload.ok && payload.data) return payload.data
          } catch {
            /* 继续等 */
          }
          await new Promise((resolve) => setTimeout(resolve, 2000))
        }
        return null
      }, [])

      /** 把后台会话切到低推理强度，换取速度；失败就沿用默认。 */
      const tuneBackground = useCallback(async (id) => {
        try {
          const remote = ctxRef?.remote?.session
          const current = ctxRef?.sessions?.binding(sessionId)?.session
          const selection = current?.projections?.faceOf('modelSelection')?.getSnapshot()
          const provider = selection && selection.provider
          const model = selection && selection.model
          if (!remote || typeof remote.selectModel !== 'function' || !provider || !model) return false
          await remote.selectModel({ sessionId: id, provider, model, reasoningEffort: 'low' })
          return true
        } catch {
          return false
        }
      }, [sessionId])

      const buildChunkPrompt = useCallback((cases, fileName, dir) => {
        const blocks = cases.map((item, index) => {
          const evidence = item.evidence || {}
          const conditions = (evidence.conditions ?? []).join(' | ') || '—'
          const mesh = (evidence.meshes ?? []).map((entry) => entry.term).join('; ') || '无'
          const interventions = (evidence.interventions ?? []).join('; ') || '—'
          const outcomes = (evidence.outcomes ?? []).join('; ') || '—'
          const summary = (evidence.summary ?? '').slice(0, 180) || '—'
          return `[${index + 1}] ${item.nct} | 条件: ${conditions} | MeSH: ${mesh} | 干预: ${interventions} | 结局: ${outcomes} | 摘要: ${summary}`
        }).join('\n')
        return `你是临床试验分类助手。不要联网、不要调用 web 工具，只根据下面给出的登记信息判断。逐个判断每个试验的主要研究疾病属于 24 个疾病大类中的哪一类。

只输出一个 JSON 数组，不要解释、不要代码块：
[{"nct":"NCT...","label":"类别代码","confidence":"high|medium|low","reason":"不超过30字"}]

并把同一数组写入 ${dir}/${fileName}（只允许用写文件工具）。

${blocks}`
      }, [])

      /** 一键：模型跑全量 → 自动分批交给智能体校正 → 结果汇总。 */
      const runAuto = useCallback(async () => {
        if (auto.running || batch.rows.length === 0) return
        setAuto({ running: true, done: 0, total: 0, message: '模型跑全量…' })
        let results = batch.results
        if (Object.keys(results).length === 0) {
          try {
            const response = await fetch(`${ROUTE}/predict-batch`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                items: batch.rows.map((row) => ({
                  title: row.title, conditions: row.conditions, interventions: row.interventions, outcomes: row.outcomes,
                })),
              }),
            })
            const payload = await response.json()
            if (!payload.ok) throw new Error(payload.error || `HTTP ${response.status}`)
            results = {}
            ;(payload.data.predictions ?? []).forEach((item, position) => {
              const row = batch.rows[position]
              if (row) results[row.nct] = item
            })
            setBatch((prev) => ({ ...prev, results }))
          } catch (cause) {
            setAuto({ running: false, done: 0, total: 0, message: `模型失败：${cause?.message ?? cause}` })
            return
          }
        }
        const list = batch.rows.filter((row) => {
          const hit = results[row.nct]
          if (!hit || decisions[row.nct]) return false
          const route = routeOf(row.nct, hit)
          return route === 'review' || route === 'audit'
        })
        if (list.length === 0) {
          setAuto({ running: false, done: 0, total: 0, message: '没有需要校正的条目' })
          return
        }
        setAuto({ running: true, done: 0, total: list.length, message: '准备后台会话…' })
        const dir = await ensureAnswerDir()
        try {
          const bg = await ensureBackgroundId()
          const tuned = await tuneBackground(bg)
          const merged = { ...agentResults }
          const chunkSize = 25
          for (let start = 0; start < list.length; start += chunkSize) {
            const chunk = list.slice(start, start + chunkSize)
            setAuto({
              running: true,
              done: start,
              total: list.length,
              message: `第 ${Math.floor(start / chunkSize) + 1} 批（${chunk.length} 条）${tuned ? ' · 低推理档' : ''}`,
            })
            const withEvidence = await Promise.all(chunk.map(async (row) => ({ nct: row.nct, evidence: await fetchStudyData(row.nct) })))
            const fileName = `auto_${Date.now()}_${start}.json`
            await sendToBackground(buildChunkPrompt(withEvidence, fileName, dir))
            const data = await pollFile(fileName, 300000)
            if (Array.isArray(data)) {
              for (const item of data) {
                if (item && item.nct) {
                  merged[item.nct] = { label: item.label, confidence: item.confidence, reason: item.reason }
                }
              }
            }
            setAgentResults({ ...merged })
            setAuto({ running: true, done: Math.min(start + chunkSize, list.length), total: list.length, message: '继续下一批…' })
          }
          setAuto({ running: false, done: list.length, total: list.length, message: '校正完成' })
        } catch (cause) {
          setAuto({ running: false, done: 0, total: list.length, message: `${t('failed')}${cause?.message ?? cause}` })
        }
      }, [auto.running, batch.rows, batch.results, decisions, agentResults, ensureAnswerDir, ensureBackgroundId, tuneBackground, fetchStudyData, pollFile, sendToBackground, buildChunkPrompt])

      const openBackground = useCallback(() => {
        const id = bgId || bgRef.current
        if (!id) return
        try {
          ctxRef?.uiWorkspace?.openSession(id)
        } catch {
          /* 导航失败时退回侧栏手动找 */
        }
      }, [bgId])

      // 面板打开时预热后台会话，避免第一次点「让智能体看」再等冷启动。
      useEffect(() => {
        const id = bgRef.current || bgId
        if (!id || !ctxRef?.sessions?.using) return
        try {
          ctxRef.sessions.using(id, { source: 'controllerOperation' }, async (ref) => { await ref.ready }).catch(() => {})
        } catch {
          /* 会话已被删除等情况忽略 */
        }
      }, [])

      const loadStudy = useCallback(async (value) => {
        setLoadingStudy(true)
        try {
          const response = await fetch(`${ROUTE}/study?nct=${encodeURIComponent(value)}`)
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const payload = await response.json()
          if (!payload.ok) throw new Error(payload.error || 'unknown')
          setStudy(payload.data)
          return payload.data
        } catch (cause) {
          setStudy(null)
          setStatus({ kind: 'err', text: `${t('failed')}${cause?.message ?? cause}` })
          return null
        } finally {
          setLoadingStudy(false)
        }
      }, [])

      const runModel = useCallback(async () => {
        const value = nct.trim()
        if (!isNct(value)) {
          setStatus({ kind: 'err', text: t('badNct') })
          return
        }
        setPredicting(true)
        setStatus(null)
        setModel(null)
        try {
          const data = study ?? (await loadStudy(value.toUpperCase()))
          if (!data) return
          const response = await fetch(`${ROUTE}/predict`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              title: data.title,
              conditions: data.conditions.join(' | '),
              interventions: data.interventions.join(' | '),
              outcomes: data.outcomes.join(' | '),
            }),
          })
          const payload = await response.json()
          if (!payload.ok) throw new Error(payload.error || `HTTP ${response.status}`)
          setModel(payload.data)
        } catch (cause) {
          setStatus({ kind: 'err', text: `${t('failed')}${cause?.message ?? cause}` })
        } finally {
          setPredicting(false)
        }
      }, [nct, study, loadStudy])

      const askAgent = useCallback(async () => {
        const value = nct.trim()
        if (!isNct(value)) {
          setStatus({ kind: 'err', text: t('badNct') })
          return
        }
        setSending(true)
        setStatus(null)
        try {
          const id = value.toUpperCase()
          const data = study ?? (await loadStudy(id))
          const dir = await ensureAnswerDir()
          const text = buildJudgePrompt(id, data, dir)
          const result = await sendToBackground(text)
          if (result && result.ok === false) throw new Error(result.error?.message ?? 'prompt rejected')
          setStatus({ kind: 'ok', text: t('sentBg') })
        } catch (cause) {
          setStatus({ kind: 'err', text: `${t('failed')}${cause?.message ?? String(cause)}` })
        } finally {
          setSending(false)
        }
      }, [nct, study, sessionId, loadStudy])

      const openPage = useCallback(() => {
        const value = nct.trim()
        if (!isNct(value)) {
          setStatus({ kind: 'err', text: t('badNct') })
          return
        }
        try {
          window.open(studyUrl(value), '_blank', 'noopener,noreferrer')
        } catch {
          /* link in the card is the fallback */
        }
      }, [nct])

      const onKeyDown = (event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          if (predicting || sending) return
          if (engine === 'agent') askAgent()
          else runModel()
        }
      }

      const onFile = useCallback(async (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setBatchStatus(null)
        try {
          if (/\.xlsx?$/i.test(file.name)) throw new Error('先另存为 CSV')
          const table = parseCsv(decodeCsvBytes(await file.arrayBuffer()))
          if (table.length < 2) throw new Error('CSV 至少要有表头和一行数据')
          const headers = table[0].map((cell) => String(cell).trim())
          const index = {}
          for (const [field, aliases] of Object.entries(ALIASES)) index[field] = pickColumn(headers, aliases)
          if (index.nct < 0) throw new Error('找不到 Nct 列')
          const seen = new Set()
          const rows = []
          for (let i = 1; i < table.length; i += 1) {
            const cells = table[i]
            const read = (field) => (index[field] >= 0 ? String(cells[index[field]] ?? '').trim() : '')
            const id = read('nct').toUpperCase()
            if (!NCT.test(id) || seen.has(id)) continue
            seen.add(id)
            rows.push({
              nct: id,
              title: read('title'),
              conditions: read('conditions'),
              interventions: read('interventions'),
              outcomes: read('outcomes'),
            })
          }
          if (rows.length === 0) throw new Error('没有有效的 NCT 行')
          setBatch({ fileName: file.name, rows, results: {}, sent: 0 })
        } catch (cause) {
          setBatchStatus({ kind: 'err', text: `${t('failed')}${cause?.message ?? cause}` })
        }
      }, [])

      const runModelBatch = useCallback(async () => {
        if (batch.rows.length === 0) return
        setBatchBusy(true)
        setBatchStatus(null)
        try {
          const response = await fetch(`${ROUTE}/predict-batch`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              items: batch.rows.map((row) => ({
                title: row.title, conditions: row.conditions, interventions: row.interventions, outcomes: row.outcomes,
              })),
            }),
          })
          const payload = await response.json()
          if (!payload.ok) throw new Error(payload.error || `HTTP ${response.status}`)
          const results = {}
          ;(payload.data.predictions ?? []).forEach((item, position) => {
            const row = batch.rows[position]
            if (row) results[row.nct] = item
          })
          setBatch((prev) => ({ ...prev, results }))
          setBatchStatus({ kind: 'ok', text: `${t('judged')} ${Object.keys(results).length} / ${batch.rows.length}` })
          return results
        } catch (cause) {
          setBatchStatus({ kind: 'err', text: `${t('failed')}${cause?.message ?? cause}` })
          return null
        } finally {
          setBatchBusy(false)
        }
      }, [batch.rows])

      const runAgentBatch = useCallback(async () => {
        if (batch.rows.length === 0) return
        const next = batch.rows.slice(batch.sent, batch.sent + AGENT_BATCH)
        if (next.length === 0) {
          setBatchStatus({ kind: 'ok', text: '全部已发完' })
          return
        }
        setBatchBusy(true)
        setBatchStatus(null)
        try {
          const list = next.map((row) => `- ${row.nct}${row.conditions ? `（${row.conditions}）` : ''}`).join('\n')
          const text = `请逐个查阅 ClinicalTrials.gov 上这些试验，判断每个试验的主要研究疾病属于 24 个疾病大类中的哪一类。先给 NCT，再给类别中文名+代码，每条一行，附一句依据和把握度（高/中/低）：\n${list}`
          const result = await sendToBackground(text)
          if (result && result.ok === false) throw new Error(result.error?.message ?? 'prompt rejected')
          setBatch({ ...batch, sent: batch.sent + next.length })
          setBatchStatus({ kind: 'ok', text: `${t('batchSent')} ${batch.sent + next.length} / ${batch.rows.length}（后台会话）` })
        } catch (cause) {
          setBatchStatus({ kind: 'err', text: `${t('failed')}${cause?.message ?? cause}` })
        } finally {
          setBatchBusy(false)
        }
      }, [batch, sessionId])

      const buildCsv = useCallback(() => {
        if (batch.rows.length === 0) return ''
        const header = ['nct_id', 'model_label', 'model_name', 'confidence', 'route', 'final_label', 'top3', 'conditions', 'human_label', 'human_note', 'reviewed_at', 'agent_label', 'agent_confidence', 'agent_reason']
        const lines = batch.rows.map((row) => {
          const hit = batch.results[row.nct]
          const human = decisions[row.nct]?.label ?? ''
          const agent = agentResults[row.nct]?.label ?? ''
          const final = human || agent || hit?.label || ''
          const values = [
            row.nct,
            hit?.label ?? '',
            hit?.name ?? '',
            typeof hit?.confidence === 'number' ? hit.confidence.toFixed(6) : '',
            routeOf(row.nct, hit),
            final,
            (hit?.top3 ?? []).map((item) => `${item.code}:${item.prob.toFixed(4)}`).join(';'),
            row.conditions,
            human,
            decisions[row.nct]?.note ?? '',
            decisions[row.nct]?.at ?? '',
            agent,
            agentResults[row.nct]?.confidence ?? '',
            agentResults[row.nct]?.reason ?? '',
          ]
          return values.map((value) => (/[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : value)).join(',')
        })
        return `\uFEFF${[header.join(','), ...lines].join('\n')}\n`
      }, [batch.rows, batch.results, decisions, agentResults])

      const exportCsv = useCallback(() => {
        const csv = buildCsv()
        if (!csv) return
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `ct_lookup_${Date.now()}.csv`
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 4000)
      }, [buildCsv])

      /** 直接把结果写成磁盘文件，路径显示在面板上，不依赖浏览器下载。 */
      const saveResults = useCallback(async () => {
        const csv = buildCsv()
        if (!csv) return
        setSavedPath('保存中…')
        try {
          const response = await fetch(`${ROUTE}/save-results`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ csv }),
          })
          const payload = await response.json()
          if (!payload.ok) throw new Error(payload.error || `HTTP ${response.status}`)
          setSavedPath(payload.data.path)
        } catch (cause) {
          setSavedPath(`${t('failed')}${cause?.message ?? cause}`)
        }
      }, [buildCsv])

      const studyCard = study ? h('div', { style: S.card },
        h('div', { style: S.cardTitle }, t('studyTitle')),
        h('div', { style: S.title }, study.title || study.nctId),
        h('div', { style: { marginBottom: '4px' } },
          study.conditions.map((item) => h('span', { key: item, style: S.chip }, item))),
        study.meshes.length > 0 ? h('div', { style: { marginBottom: '4px' } },
          h('span', { style: S.meta }, `${t('mesh')}: `),
          study.meshes.map((item) => h('span', { key: item.id || item.term, style: S.chip }, item.term))) : null,
        study.interventions.length > 0 ? h('div', { style: { ...S.meta, marginBottom: '2px' } },
          `${t('interventions')}: ${study.interventions.slice(0, 6).join('; ')}`) : null,
        study.outcomes.length > 0 ? h('div', { style: { ...S.meta, marginBottom: '2px' } },
          `${t('outcomes')}: ${study.outcomes.slice(0, 3).join('; ')}`) : null,
        study.summary ? h('div', { style: S.summary }, study.summary.slice(0, 220), study.summary.length > 220 ? '…' : '') : null,
        h('div', { style: { ...S.meta, marginTop: '4px' } },
          `${study.nctId} · ${study.status} · ${(study.phases ?? []).join('/') || '—'} · n=${study.enrollment ?? '—'} · ${t('snapshot')} ${study.snapshot_date || '—'}`)) : null

      const modelCard = model ? h('div', { style: S.card },
        h('div', { style: S.cardTitle }, t('modelTitle')),
        h('div', { style: S.pred }, `${model.label}${model.name ? ' ' + model.name : ''}`),
        h('div', { style: { ...S.meta, marginBottom: '2px' } }, `${t('confidence')} ${pct(model.confidence)}`),
        h('div', { style: S.barTrack },
          h('div', {
            style: {
              width: `${Math.max(2, Math.round((model.confidence ?? 0) * 100))}%`,
              height: '100%',
              background: model.confidence < 0.8
                ? 'var(--dsw-alias-state-warn-primary)'
                : 'var(--dsw-alias-state-success-primary)',
            },
          })),
        h('div', { style: S.meta }, `${t('top3')}: ` + (model.top3 ?? []).map((item) => `${item.code} ${pct(item.prob)}`).join(' · ')),
        typeof model.confidence === 'number' && model.confidence < CONF_THRESHOLD
          ? h('div', { style: { color: 'var(--dsw-alias-state-warn-primary)', fontSize: '11.5px', marginTop: '4px' } }, t('lowConfHint'))
          : null) : null

      const judged = Object.keys(batch.results).length
      const batchRows = useMemo(() => batch.rows.slice(0, 200), [batch.rows])
      const routeCounts = useMemo(() => {
        const counts = { auto: 0, review: 0, audit: 0, pending: 0 }
        for (const row of batch.rows) counts[routeOf(row.nct, batch.results[row.nct])] += 1
        return counts
      }, [batch.rows, batch.results])

      const routeBadge = (route) => {
        const color = route === 'review'
          ? 'var(--dsw-alias-state-warn-primary)'
          : route === 'audit'
            ? 'var(--dsw-alias-brand-primary)'
            : 'var(--dsw-alias-label-tertiary)'
        const label = route === 'review' ? t('routeReview') : route === 'audit' ? t('routeAudit') : route === 'auto' ? t('routeAuto') : '—'
        return h('span', { style: { ...S.meta, color, minWidth: '44px' } }, label)
      }

      const [skipped, setSkipped] = useState({})
      const pending = useMemo(() => {
        const list = batch.rows.filter((row) => {
          const hit = batch.results[row.nct]
          if (!hit || decisions[row.nct] || skipped[row.nct]) return false
          const route = routeOf(row.nct, hit)
          return route === 'review' || route === 'audit'
        })
        return list.sort((a, b) => (batch.results[a.nct].confidence ?? 1) - (batch.results[b.nct].confidence ?? 1))
      }, [batch.rows, batch.results, decisions, skipped])

      const currentReview = reviewMode && pending.length > 0 ? pending[0] : null
      const currentReviewKey = currentReview ? currentReview.nct : null

      useEffect(() => {
        if (!currentReviewKey) {
          setReviewStudy(null)
          return undefined
        }
        let alive = true
        setReviewBusy(true)
        fetch(`${ROUTE}/study?nct=${encodeURIComponent(currentReviewKey)}`)
          .then((response) => response.json())
          .then((payload) => {
            if (alive && payload && payload.ok) setReviewStudy(payload.data)
          })
          .catch(() => { /* 卡片仍显示模型信息 */ })
          .finally(() => {
            if (alive) setReviewBusy(false)
          })
        return () => {
          alive = false
        }
      }, [currentReviewKey])

      // 智能体把结论写成 JSON 文件，这里轮询取回；取到就停止。
      useEffect(() => {
        setAgentAnswer(null)
        if (!currentReviewKey) return undefined
        let alive = true
        let stopped = false
        const check = async () => {
          try {
            const response = await fetch(`${ROUTE}/answer?nct=${encodeURIComponent(currentReviewKey)}`)
            const payload = await response.json()
            if (alive && payload && payload.ok && payload.data) {
              setAgentAnswer(payload.data)
              stopped = true
            }
          } catch {
            /* 继续轮询 */
          }
        }
        check()
        const timer = setInterval(() => {
          if (stopped) clearInterval(timer)
          else check()
        }, 2000)
        return () => {
          alive = false
          clearInterval(timer)
        }
      }, [currentReviewKey])

      const saveReview = useCallback(() => {
        if (!currentReviewKey || reviewDraft === '') return
        setDecisions((prev) => ({
          ...prev,
          [currentReviewKey]: { label: reviewDraft, note: reviewNote, at: new Date().toISOString() },
        }))
        setReviewDraft('')
        setReviewNote('')
      }, [currentReviewKey, reviewDraft, reviewNote])

      // 复核进度存本机，刷新或切页不丢；导出 CSV 才是最终留档。
      useEffect(() => {
        try {
          if (typeof localStorage !== 'undefined') localStorage.setItem('ct-lookup-decisions', JSON.stringify(decisions))
        } catch {
          /* 配额或隐私模式失败时忽略 */
        }
      }, [decisions])

      // 智能体校正结果也存本机，刷新后仍能在面板里看到。
      useEffect(() => {
        try {
          if (typeof localStorage !== 'undefined') localStorage.setItem('ct-lookup-agent-results', JSON.stringify(agentResults))
        } catch {
          /* 忽略 */
        }
      }, [agentResults])

      const batchCard = h('div', null,
        h('div', { style: S.row },
          h('span', { style: S.sectionTitle }, t('batchTitle')),
          h('span', { style: { flex: '1 1 auto' } }),
          h('button', { type: 'button', style: S.secondary, onClick: () => fileRef.current?.click() }, t('pickFile')),
          h('input', {
            ref: fileRef, type: 'file', accept: '.csv,text/csv', style: { display: 'none' }, onChange: onFile,
          })),
        h('div', { style: S.meta },
          batch.fileName ? `${batch.fileName} · ${batch.rows.length} ${t('loaded')}` : t('noFile')),
        batch.rows.length > 0 ? h('div', { style: S.row },
          h('button', {
            type: 'button',
            style: auto.running ? { ...S.primary, ...S.busy } : S.primary,
            disabled: auto.running || batchBusy,
            onClick: runAuto,
          }, auto.running ? t('autoRunning') : t('autoBtn')),
          h('button', {
            type: 'button',
            style: batchBusy ? { ...S.secondary, ...S.busy } : S.secondary,
            disabled: batchBusy || auto.running,
            onClick: engine === 'agent' ? runAgentBatch : runModelBatch,
          }, batchBusy
            ? t('batchBusy')
            : (engine === 'agent' && batch.sent > 0 ? t('runBatchNext') : t('runBatch'))),
          h('button', { type: 'button', style: S.secondary, onClick: exportCsv, disabled: batch.rows.length === 0 }, t('exportCsv')),
          h('button', { type: 'button', style: S.secondary, onClick: saveResults, disabled: batch.rows.length === 0 }, t('saveFile')),
          judged > 0 ? h('button', {
            type: 'button',
            style: S.secondary,
            onClick: () => {
              setReviewMode(true)
              setReviewDraft('')
              setReviewNote('')
            },
          }, `${t('reviewBtn')}（${pending.length}）`) : null) : null,
        batch.rows.length > 0 ? h('div', { style: S.meta },
          `${t('judged')} ${judged} / ${batch.rows.length} · ${t('batchSent')} ${batch.sent} / ${batch.rows.length}`) : null,
        auto.running || auto.total > 0 ? h('div', { style: { ...S.meta, color: 'var(--dsw-alias-brand-primary)' } },
          `${auto.done} / ${auto.total} · ${auto.message}`) : null,
        Object.keys(decisions).length + Object.keys(agentResults).length > 0 ? h('div', { style: { marginTop: '4px' } },
          h('div', { style: S.cardTitle },
            `${t('resultsTitle')} · ${t('sourceHuman')} ${Object.keys(decisions).length} · ${t('sourceAgent')} ${Object.keys(agentResults).length}`),
          h('div', { style: S.list },
            batch.rows.filter((row) => decisions[row.nct] || agentResults[row.nct]).slice(0, 200).map((row) => {
              const hit = batch.results[row.nct]
              const human = decisions[row.nct]?.label
              const agent = agentResults[row.nct]?.label
              const final = human || agent || hit?.label || '—'
              const source = human ? t('sourceHuman') : t('sourceAgent')
              const differs = hit && final && final !== hit.label
              return h('div', { key: row.nct, style: S.item },
                h('span', { style: S.mono }, row.nct),
                h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, hit ? `${hit.label}` : '—'),
                h('span', {
                  style: {
                    color: differs ? 'var(--dsw-alias-state-warn-primary)' : 'var(--dsw-alias-label-primary)',
                    fontWeight: differs ? 600 : 400,
                  },
                }, `→ ${final}${differs ? ' *' : ''}`),
                h('span', { style: S.meta }, source))
            })),
          savedPath ? h('div', { style: { ...S.meta, marginTop: '4px', wordBreak: 'break-all' } }, savedPath) : null) : null,
        judged > 0 ? h('div', { style: S.row },
          h('span', { style: { ...S.meta, color: 'var(--dsw-alias-label-tertiary)' } }, `${t('routeAuto')} ${routeCounts.auto}`),
          h('span', { style: { ...S.meta, color: 'var(--dsw-alias-state-warn-primary)' } }, `${t('routeReview')} ${routeCounts.review}`),
          h('span', { style: { ...S.meta, color: 'var(--dsw-alias-brand-primary)' } }, `${t('routeAudit')} ${routeCounts.audit}`)) : null,
        judged > 0 ? h('div', { style: S.hint }, t('routeHint')) : null,
        batchStatus ? h('div', { style: batchStatus.kind === 'ok' ? S.ok : S.err }, batchStatus.text) : null,
        batch.rows.length > 0 ? h('div', { style: S.list },
          batchRows.map((row) => {
            const hit = batch.results[row.nct]
            return h('div', { key: row.nct, style: S.item },
              h('span', { style: S.mono }, row.nct),
              h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, hit ? `${hit.label} ${pct(hit.confidence)}` : '—'),
              routeBadge(routeOf(row.nct, hit)),
              h('span', {
                style: { color: 'var(--dsw-alias-label-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              }, row.conditions || row.title || ''))
          })) : null,
        batch.rows.length > 200 ? h('div', { style: S.meta }, t('trunc')) : null)

      const reviewCard = reviewMode ? h('div', { style: S.card },
        h('div', { style: S.row },
          h('span', { style: S.sectionTitle }, t('reviewTitle')),
          h('span', { style: S.meta }, `${t('reviewLeft')} ${pending.length}`),
          h('span', { style: { flex: '1 1 auto' } }),
          h('button', {
            type: 'button', style: S.secondary,
            onClick: () => setReviewMode(false),
          }, t('collapse'))),
        !currentReview
          ? h('div', { style: S.ok }, t('reviewDone'))
          : h('div', null,
            h('div', { style: S.row },
              h('span', { style: S.mono }, currentReview.nct),
              h('span', { style: S.meta },
                `模型 ${batch.results[currentReview.nct].label} ${pct(batch.results[currentReview.nct].confidence)}`)),
            reviewBusy ? h('div', { style: S.meta }, t('loadingStudy')) : null,
            reviewStudy && reviewStudy.nctId === currentReview.nct ? h('div', null,
              h('div', { style: { ...S.meta, marginTop: '4px' } },
                `${reviewStudy.title} · ${reviewStudy.status} · ${(reviewStudy.phases ?? []).join('/') || '—'} · n=${reviewStudy.enrollment ?? '—'}`),
              h('div', { style: { margin: '4px 0' } },
                reviewStudy.conditions.map((item) => h('span', { key: item, style: S.chip }, item))),
              reviewStudy.meshes.length > 0 ? h('div', { style: { marginBottom: '4px' } },
                reviewStudy.meshes.map((item) => h('span', { key: item.id || item.term, style: S.chip }, item.term))) : null,
              reviewStudy.interventions.length > 0 ? h('div', { style: { ...S.meta, marginBottom: '2px' } },
                `${t('interventions')}: ${reviewStudy.interventions.slice(0, 6).join('; ')}`) : null,
              reviewStudy.outcomes.length > 0 ? h('div', { style: { ...S.meta, marginBottom: '2px' } },
                `${t('outcomes')}: ${reviewStudy.outcomes.slice(0, 3).join('; ')}`) : null,
              reviewStudy.summary ? h('div', { style: S.summary }, reviewStudy.summary.slice(0, 260)) : null) : null,
            agentAnswer && agentAnswer.label ? h('div', { style: { ...S.card, padding: '6px 8px', marginTop: '6px' } },
              h('div', { style: S.cardTitle }, t('agentSuggestion')),
              h('div', null,
                `${agentAnswer.label} ${CLASS_NAME[agentAnswer.label] ?? ''}${agentAnswer.confidence ? ` · ${agentAnswer.confidence}` : ''}`),
              agentAnswer.reason ? h('div', { style: S.summary }, String(agentAnswer.reason).slice(0, 200)) : null,
              CLASS_NAME[agentAnswer.label] ? h('button', {
                type: 'button',
                style: { ...S.secondary, marginTop: '4px' },
                onClick: () => setReviewDraft(agentAnswer.label),
              }, t('adopt')) : null) : null,
            h('div', { style: { ...S.row, marginTop: '6px' } },
              h('span', { style: S.meta }, t('finalLabel')),
              h('select', {
                style: S.select,
                value: reviewDraft,
                onChange: (event) => setReviewDraft(event.target.value),
              }, h('option', { value: '' }, '—'),
              CLASSES.map(([code, name]) => h('option', { key: code, value: code }, `${code} ${name}`)))),
            h('input', {
              style: { ...S.input, marginTop: '4px' },
              value: reviewNote,
              placeholder: t('noteLabel'),
              onChange: (event) => setReviewNote(event.target.value),
            }),
            h('div', { style: { ...S.row, marginTop: '6px' } },
              h('button', {
                type: 'button',
                style: reviewDraft === '' ? { ...S.primary, ...S.busy } : S.primary,
                disabled: reviewDraft === '',
                onClick: saveReview,
              }, t('saveNext')),
              h('button', {
                type: 'button', style: S.secondary,
                onClick: () => {
                  setSkipped((prev) => ({ ...prev, [currentReview.nct]: true }))
                  setReviewDraft('')
                  setReviewNote('')
                },
              }, t('skip')),
              h('button', {
                type: 'button', style: S.secondary,
                onClick: () => {
                  try { window.open(studyUrl(currentReview.nct), '_blank', 'noopener,noreferrer') } catch { /* 弹窗被拦 */ }
                },
              }, t('openPage')),
              h('button', {
                type: 'button', style: S.secondary,
                onClick: async () => {
                  const hit = batch.results[currentReview.nct]
                  const dir = await ensureAnswerDir()
                  const text = buildJudgePrompt(currentReview.nct, reviewStudy, dir, `${hit.label}（置信度 ${pct(hit.confidence)}）`)
                  try { await sendToBackground(text) } catch { /* 后台会话不可用 */ }
                },
              }, t('reviewAgent')),
              bgId ? h('button', { type: 'button', style: S.secondary, onClick: openBackground }, t('openBg')) : null))) : null

      return h('div', { style: S.wrap },
        h('div', { style: S.row }, h('span', { style: S.sectionTitle }, t('singleTitle'))),
        h('div', { style: S.label }, t('nctLabel')),
        h('input', {
          style: S.input,
          value: nct,
          placeholder: t('placeholder'),
          spellCheck: false,
          autoComplete: 'off',
          onChange: (event) => setNct(event.target.value),
          onKeyDown,
        }),
        h('div', { style: S.row },
          h('span', { style: S.meta }, t('engine')),
          h('label', { style: { ...S.meta, cursor: 'pointer' } },
            h('input', {
              type: 'radio', name: 'ct-engine', checked: engine === 'model',
              onChange: () => setEngine('model'),
            }), ` ${t('engineModel')}`),
          h('label', { style: { ...S.meta, cursor: 'pointer' } },
            h('input', {
              type: 'radio', name: 'ct-engine', checked: engine === 'agent',
              onChange: () => setEngine('agent'),
            }), ` ${t('engineAgent')}`)),
        h('div', { style: S.row },
          h('button', {
            type: 'button',
            style: (predicting || sending) ? { ...S.primary, ...S.busy } : S.primary,
            disabled: predicting || sending,
            onClick: engine === 'agent' ? askAgent : runModel,
          }, predicting ? t('modelBusy') : (sending ? t('agentBusy') : t('lookup'))),
          h('button', { type: 'button', style: S.secondary, onClick: openPage }, t('openPage')),
          bgId ? h('button', { type: 'button', style: S.secondary, onClick: openBackground }, t('openBg')) : null),
        engine === 'agent' ? h('div', { style: S.hint }, t('bgHint')) : null,
        loadingStudy ? h('div', { style: S.meta }, t('loadingStudy')) : null,
        status ? h('div', { style: status.kind === 'ok' ? S.ok : S.err }, status.text) : null,
        studyCard,
        modelCard,
        reviewCard,
        h('div', { style: S.divider }),
        batchCard,
        h('div', { style: S.hint }, t('hint')),
        h('div', { style: S.hint }, t('batchHint')))
    }

    const HeaderButton = () => h('button', {
      type: 'button',
      title: t('headerTitle'),
      onClick: (event) => {
        event.preventDefault()
        event.stopPropagation()
        try {
          ctxRef?.sidebarRight?.openTab(KIND)
        } catch {
          /* guide card remains the fallback */
        }
      },
      style: {
        display: 'inline-flex', alignItems: 'center', gap: '4px',
        border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)', borderRadius: '6px', padding: '2px 7px',
        height: '24px', fontFamily: 'inherit', fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap',
      },
    }, h(IconGlyph, { size: 13 }), h('span', null, t('header')))

    function apply(ctx) {
      ctxRef = ctx
      ctx.effect(() => ctx.locale.register(NS, { zh: COPY.zh, en: COPY.en }), 'clinical-trial-lookup: copy')
      t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: ID,
        kind: KIND,
        priority: 'builtin',
        keepMounted: true,
        title: () => t('tab'),
        guide: [{ id: 'lookup', order: 30, title: () => t('guide'), description: () => t('guideDesc'), icon: IconGlyph }],
      }), 'clinical-trial-lookup: tab type')
      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: ID,
        locale: NS,
        inject: (sessionId) => ({ sessionId }),
      }, Panel)), 'clinical-trial-lookup: panel')
      ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
        name: 'conversation.session.header.actions',
        id: 'clinical-trial-lookup',
        locale: NS,
      }, HeaderButton)), 'clinical-trial-lookup: header button')
    }

    return {
      inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs', 'sessions', 'uiWorkspace'],
      apply,
    }
  },
})
