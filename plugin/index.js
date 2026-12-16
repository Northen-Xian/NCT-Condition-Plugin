/**
 * 临床试验查阅 — Host half.
 *
 *   GET  /ct-lookup/study?nct=NCT01234567   取页面级证据（条件/干预/结局/MeSH/摘要）
 *   POST /ct-lookup/predict                 调本地 v2 模型给类别 + 置信度 + top3
 *
 * 浏览器不能跨域读 ClinicalTrials.gov，也不能起 Python；都由 Host 代劳。
 */
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const HERE = path.dirname(fileURLToPath(import.meta.url))
const PREDICT_SCRIPT = path.join(HERE, 'python', 'predict.py')
const PREDICT_BATCH_SCRIPT = path.join(HERE, 'python', 'predict_batch.py')
const MAX_BATCH_ITEMS = 5000
const MAX_AGENT_ITEMS = 2000
const AGENT_CHUNK = 15          // 每个 subagent 判 15 条（更轻，降低单个卡死/失败的概率）
const AGENT_CONCURRENCY = 4     // 同时最多 4 个 subagent（DSH 上限 8）
const SUBAGENT_PROVIDER = 'spawn'
const USER_AGENT = 'dsh-clinical-trial-lookup/0.4 (+local review panel)'

const AGENT_CLASS_HINT = [
  ['C01', '感染性疾病'], ['C04', '肿瘤'], ['C05', '肌肉骨骼疾病'], ['C06', '消化系统疾病'],
  ['C07', '口腔颌面疾病'], ['C08', '呼吸道疾病'], ['C09', '耳鼻喉疾病'], ['C10', '神经系统疾病'],
  ['C11', '眼科疾病'], ['C12', '泌尿生殖疾病'], ['C14', '心血管疾病'], ['C15', '血液和淋巴疾病'],
  ['C16', '先天性、遗传性及新生儿疾病与异常'], ['C17', '皮肤和结缔组织疾病'],
  ['C18', '营养和代谢疾病'], ['C19', '内分泌系统疾病'], ['C20', '免疫系统疾病'],
  ['C21', '环境源疾病'], ['C23', '病理状况、体征和症状'], ['C24', '职业病'],
  ['C25', '化学诱导疾病'], ['C26', '创伤和损伤'], ['MENT', '心理疾病（精神与行为障碍）'],
  ['NONDIS', '非疾病'],
].map(([code, name]) => `${code} ${name}`).join('、')

const PURPOSE_ZH = {
  TREATMENT: '治疗', PREVENTION: '预防', DIAGNOSTIC: '诊断', SUPPORTIVE_CARE: '支持治疗',
  SCREENING: '筛查', BASIC_SCIENCE: '基础科学', HEALTH_SERVICES_RESEARCH: '卫生服务研究',
  DEVICE_FEASIBILITY: '器械可行性', ETC: '其他', ECT: '其他',
}

/** subagent 的结构化输出契约：判断 + 依据，缺一不可。 */
const AGENT_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nct: { type: 'string' },
          label: { type: 'string' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          focus: { type: 'string' },
          reasoning: { type: 'string' },
          evidence: { type: 'array', items: { type: 'string' } },
          doubt: { type: 'string' },
        },
        required: ['nct', 'label', 'focus', 'reasoning', 'evidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
}

const purposeText = (value) => {
  const key = String(value ?? '').toUpperCase()
  return key ? (PURPOSE_ZH[key] ?? key) : '—'
}

const populationText = (study) => {
  const parts = []
  if (study.sex) parts.push(study.sex === 'ALL' ? '性别不限' : study.sex)
  const age = [study.minimumAge, study.maximumAge].filter(Boolean).join('–')
  if (age) parts.push(age)
  if (typeof study.healthyVolunteers === 'boolean') {
    parts.push(study.healthyVolunteers ? '收健康志愿者' : '不收健康志愿者')
  }
  return parts.join(' · ') || '—'
}

/** 给 subagent 的一批题：口径按分类医生的意见，输出带依据。 */
const buildAgentPrompt = (cases) => {
  const blocks = cases.map((item, index) => {
    const s = item.study
    return `[${index + 1}] ${item.nct} | 标题: ${String(s.title || '—').slice(0, 90)}`
      + ` | 条件: ${(s.conditions ?? []).join(' | ') || '—'}`
      + ` | MeSH: ${(s.meshes ?? []).map((m) => m.term).join('; ') || '无'}`
      + ` | 目的: ${purposeText(s.primaryPurpose)}`
      + ` | 对象: ${populationText(s)}`
      + ` | 干预: ${(s.interventions ?? []).join('; ') || '—'}`
      + ` | 结局: ${(s.outcomes ?? []).join('; ') || '—'}`
      + ` | 摘要: ${String(s.summary || '—').slice(0, 180)}`
  }).join('\n')
  return `你是临床试验分类助手。只根据下面给出的登记信息判断，不要联网、不要读取或罗列任何本地文件。

判断方法，按顺序：
1. **先看标题和主要结局，判断这条试验真正要研究的是什么（研究重点）**，而不是它顺带涉及哪个病。
   例：「肿瘤患者的生活质量」重点在生活质量 → NONDIS 非疾病；「某药治疗胰腺癌」重点在疾病治疗 → C04 肿瘤。
2. 判断不了时，再看「目的」「对象」「干预」综合判断。
3. 研究重点本身不是疾病（生活质量、行为/教育、正常人体生理、健康人）→ NONDIS。
   如果这条试验是器械/操作/卫生服务/流程评价这类，本身就不属于这 24 类疾病体系 → OTHER，并说明为什么。
4. 实在判断不了 → OTHER，并在 doubt 里写清楚缺什么信息。

24 个类别：${AGENT_CLASS_HINT}

每条输出一个对象：
- label：类别代码 或 OTHER
- focus：这条试验的研究重点（≤30 字）
- reasoning：判断思路，2–3 句话：研究重点是什么 → 为什么落到这一类 / 为什么归 OTHER（60–120 字，不要重复罗列字段）
- evidence：2–3 条依据，每条必须引用上面的具体字段（≤40 字/条）；不许空泛
- doubt：有疑虑就写缺什么/为什么不属于；没有就留空字符串
- confidence：high | medium | low

只输出 JSON，不要解释、不要代码块：
{"items":[{"nct":"NCT...","label":"C04","confidence":"high","focus":"...","reasoning":"...","evidence":["...","..."],"doubt":""}]}

${blocks}`
}
const STUDY_FIELDS = [
  'NCTId', 'BriefTitle', 'OfficialTitle', 'OverallStatus', 'Condition', 'InterventionName',
  'PrimaryOutcomeMeasure', 'Phase', 'EnrollmentCount', 'BriefSummary', 'DerivedSection',
  // 医生建议：判断「研究重点」要靠研究目的 + 研究对象，之前这两个字段没抓。
  'StudyType', 'DesignPrimaryPurpose', 'Sex', 'MinimumAge', 'MaximumAge',
  'HealthyVolunteers', 'EligibilityCriteria',
].join(',')
const NCT_PATTERN = /^NCT\d{8}$/

const DEFAULTS = {
  apiBase: 'https://clinicaltrials.gov/api/v2/studies/',
  fetchTimeoutMs: 20000,
  pythonExe: 'python',
  modelDir: '',
  runDir: '',
  predictTimeoutMs: 300000,
}

const INTERVENTION_LABELS = {
  DRUG: 'Drug', BIOLOGICAL: 'Biological', DEVICE: 'Device', PROCEDURE: 'Procedure',
  BEHAVIORAL: 'Behavioral', DIETARY_SUPPLEMENT: 'Dietary Supplement', OTHER: 'Other',
  COMBINATION_PRODUCT: 'Combination Product', DIAGNOSTIC_TEST: 'Diagnostic Test',
  GENETIC: 'Genetic', RADIATION: 'Radiation', DIETARY: 'Dietary',
}

const simplify = (raw, nct) => {
  const protocol = raw?.protocolSection ?? {}
  const browse = raw?.derivedSection?.conditionBrowseModule ?? {}
  return {
    nctId: protocol.identificationModule?.nctId ?? nct,
    title: protocol.identificationModule?.briefTitle ?? '',
    officialTitle: protocol.identificationModule?.officialTitle ?? '',
    status: protocol.statusModule?.overallStatus ?? '',
    conditions: protocol.conditionsModule?.conditions ?? [],
    interventions: (protocol.armsInterventionsModule?.interventions ?? [])
      .filter((item) => typeof item?.name === 'string' && item.name.length > 0)
      // 训练文本里的干预是 "Drug: 名称"，这里把 API 的类型前缀补回去。
      .map((item) => `${INTERVENTION_LABELS[String(item.type ?? '').toUpperCase()] ?? 'Other'}: ${item.name}`),
    outcomes: (protocol.outcomesModule?.primaryOutcomes ?? [])
      .map((item) => item?.measure)
      .filter((name) => typeof name === 'string' && name.length > 0),
    phases: protocol.designModule?.phases ?? [],
    enrollment: protocol.designModule?.enrollmentInfo?.count ?? null,
    studyType: protocol.designModule?.studyType ?? '',
    primaryPurpose: protocol.designModule?.designInfo?.primaryPurpose ?? '',
    sex: protocol.eligibilityModule?.sex ?? '',
    minimumAge: protocol.eligibilityModule?.minimumAge ?? '',
    maximumAge: protocol.eligibilityModule?.maximumAge ?? '',
    healthyVolunteers: protocol.eligibilityModule?.healthyVolunteers ?? null,
    eligibility: String(protocol.eligibilityModule?.eligibilityCriteria ?? '').slice(0, 900),
    summary: protocol.descriptionModule?.briefSummary ?? '',
    meshes: (browse.meshes ?? [])
      .filter((item) => typeof item?.term === 'string')
      .map((item) => ({ id: item.id ?? '', term: item.term })),
    ancestors: (browse.ancestors ?? [])
      .map((item) => item?.term)
      .filter((term) => typeof term === 'string' && term.length > 0),
    snapshot_date: raw?.derivedSection?.miscInfoModule?.versionHolder ?? '',
  }
}

export const __internals = { simplify }

export const inject = ['webServer', 'connection']

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Partial<typeof DEFAULTS>} [config]
 */
export function apply(ctx, config) {
  const cfg = { ...DEFAULTS, ...(config ?? {}) }
  const cache = new Map()
  const spawnedChildren = new Set()   // 本次运行由本插件起的 subagent 会话 id
  const disposers = []
  let chain = Promise.resolve()

  const log = (level, message) => {
    try {
      ctx.logger?.[level]?.(`[clinical-trial-lookup] ${message}`)
    } catch {
      /* never break a request for a log line */
    }
  }

  const sendJson = (res, code, payload) => {
    const body = Buffer.from(JSON.stringify(payload), 'utf8')
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(body.length),
      'Cache-Control': 'no-store',
    })
    res.end(body)
  }

  const rejected = (req, res) => {
    const connection = ctx.connection
    if (!connection || typeof connection.requestRejection !== 'function') return false
    try {
      const rejection = connection.requestRejection(req)
      if (rejection === undefined || rejection === null || rejection === false) return false
      res.statusCode = typeof rejection === 'number' ? rejection : 403
      res.end()
      return true
    } catch (cause) {
      log('warn', `trust check failed: ${cause?.message ?? cause}`)
      res.statusCode = 403
      res.end()
      return true
    }
  }

  const readBody = (req, limit = 1024 * 1024) => new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })

  const fetchStudy = async (nct, attempts = 3) => {
    const url = `${cfg.apiBase}${nct}?fields=${STUDY_FIELDS}`
    let lastError
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const response = await fetch(url, {
          headers: { accept: 'application/json', 'user-agent': USER_AGENT },
          signal: AbortSignal.timeout(cfg.fetchTimeoutMs),
        })
        if (!response.ok) throw new Error(`ClinicalTrials.gov 返回 HTTP ${response.status}`)
        return simplify(await response.json(), nct)
      } catch (error) {
        lastError = error
        if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
      }
    }
    throw lastError
  }

  const runPython = async (script, payload, timeout) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ct-lookup-'))
    const inputFile = path.join(dir, 'input.json')
    const outputFile = path.join(dir, 'output.json')
    try {
      await writeFile(inputFile, JSON.stringify(payload), 'utf8')
      await execFileAsync(
        cfg.pythonExe,
        ['-X', 'utf8', script, '--in', inputFile, '--out', outputFile,
          '--model-dir', cfg.modelDir, '--run-dir', cfg.runDir],
        {
          timeout,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
          env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
        },
      )
      return JSON.parse(await readFile(outputFile, 'utf8'))
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  }

  const predict = (payload) => runPython(PREDICT_SCRIPT, {
    title: String(payload.title ?? ''),
    conditions: String(payload.conditions ?? ''),
    interventions: String(payload.interventions ?? ''),
    outcomes: String(payload.outcomes ?? ''),
  }, cfg.predictTimeoutMs)

  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/study',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      if (req.method !== 'GET') {
        res.writeHead(405, { Allow: 'GET' })
        res.end()
        return
      }
      let nct = ''
      try {
        nct = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('nct')?.trim().toUpperCase() ?? ''
      } catch {
        nct = ''
      }
      if (!NCT_PATTERN.test(nct)) {
        sendJson(res, 400, { ok: false, error: '无效的 NCT 编号' })
        return
      }
      const cached = cache.get(nct)
      if (cached && Date.now() - cached.at < 60 * 60 * 1000) {
        sendJson(res, 200, { ok: true, data: cached.data, cached: true })
        return
      }
      try {
        const data = await fetchStudy(nct)
        if (cache.size > 300) cache.clear()
        cache.set(nct, { at: Date.now(), data })
        sendJson(res, 200, { ok: true, data })
      } catch (error) {
        log('warn', `study ${nct} failed: ${error?.message ?? error}`)
        sendJson(res, 502, { ok: false, error: `取不到 ${nct}：${error?.message ?? String(error)}` })
      }
    },
  }))

  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/predict',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' })
        res.end()
        return
      }
      let payload
      try {
        payload = JSON.parse(await readBody(req))
      } catch (error) {
        sendJson(res, 400, { ok: false, error: `请求体不是合法 JSON：${error?.message ?? error}` })
        return
      }
      if (!payload || (!payload.conditions && !payload.title)) {
        sendJson(res, 400, { ok: false, error: '至少要有 title 或 conditions' })
        return
      }
      // 同时间只跑一个推理进程，避免两次加载模型抢内存。
      const run = chain.then(() => predict({
        title: String(payload.title ?? ''),
        conditions: String(payload.conditions ?? ''),
        interventions: String(payload.interventions ?? ''),
        outcomes: String(payload.outcomes ?? ''),
      }))
      chain = run.then(() => undefined, () => undefined)
      try {
        sendJson(res, 200, { ok: true, data: await run })
      } catch (error) {
        log('warn', `predict failed: ${error?.message ?? error}`)
        const raw = String(error?.stderr ?? error?.message ?? error)
        const last = raw.split('\n').map((line) => line.trim()).filter(Boolean).slice(-1)[0] ?? raw
        sendJson(res, 500, {
          ok: false,
          error: error?.code === 'ENOENT' ? `找不到 Python：${cfg.pythonExe}` : last.slice(0, 400),
        })
      }
    },
  }))

  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/predict-batch',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' })
        res.end()
        return
      }
      let payload
      try {
        payload = JSON.parse(await readBody(req, 8 * 1024 * 1024))
      } catch (error) {
        sendJson(res, 400, { ok: false, error: `请求体不是合法 JSON：${error?.message ?? error}` })
        return
      }
      const items = Array.isArray(payload?.items) ? payload.items : []
      if (items.length === 0) {
        sendJson(res, 400, { ok: false, error: 'items 为空' })
        return
      }
      if (items.length > MAX_BATCH_ITEMS) {
        sendJson(res, 400, { ok: false, error: `一次最多 ${MAX_BATCH_ITEMS} 条` })
        return
      }
      const normalized = items.map((item) => ({
        title: String(item?.title ?? ''),
        conditions: String(item?.conditions ?? ''),
        interventions: String(item?.interventions ?? ''),
        outcomes: String(item?.outcomes ?? ''),
      }))
      const run = chain.then(() => runPython(PREDICT_BATCH_SCRIPT, { items: normalized }, cfg.predictTimeoutMs))
      chain = run.then(() => undefined, () => undefined)
      try {
        sendJson(res, 200, { ok: true, data: await run })
      } catch (error) {
        log('warn', `predict-batch failed: ${error?.message ?? error}`)
        const raw = String(error?.stderr ?? error?.message ?? error)
        const last = raw.split('\n').map((line) => line.trim()).filter(Boolean).slice(-1)[0] ?? raw
        sendJson(res, 500, {
          ok: false,
          error: error?.code === 'ENOENT' ? `找不到 Python：${cfg.pythonExe}` : last.slice(0, 400),
        })
      }
    },
  }))

  const answerDir = path.join(HERE, 'answers')
  // 关闭 DSH 后不留旧记录：启动时清掉上次后台会话留下的答案缓存。
  mkdir(answerDir, { recursive: true })
    .then(() => readdir(answerDir))
    .then((names) => Promise.all(
      names.filter((name) => name.endsWith('.json'))
        .map((name) => rm(path.join(answerDir, name), { force: true }).catch(() => {})),
    ))
    .catch(() => {})

  const serviceOf = (name) => {
    try {
      if (typeof ctx.get === 'function') {
        const service = ctx.get(name)
        if (service !== undefined) return service
      }
    } catch {
      /* 服务未注入时走下面的兜底 */
    }
    try { return ctx[name] } catch { return undefined }
  }

  // 自检：当前 DSH 能不能用多个 subagent 判批量
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/agent-status',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      const agents = serviceOf('agents')
      const subagents = serviceOf('subagents')
      let providerOk = false
      try { providerOk = Boolean(subagents?.getProvider?.(SUBAGENT_PROVIDER)) } catch { /* ignore */ }
      sendJson(res, 200, {
        ok: true,
        data: {
          agents: typeof agents?.get === 'function',
          subagents: typeof subagents?.startActivation === 'function',
          provider: SUBAGENT_PROVIDER,
          providerOk,
          chunk: AGENT_CHUNK,
          concurrency: AGENT_CONCURRENCY,
        },
      })
    },
  }))

  // ---- 批量「模型 + 智能体」：后台任务 + 客户端轮询 ----
  // 单个 HTTP 请求挂太久会撞上 Node 的 requestTimeout（默认 300s），浏览器只看到
  // "Failed to fetch"。所以这里立刻返回 jobId，真正的分派在后台跑，客户端短轮询进度。
  const agentJobs = new Map()
  const pruneAgentJobs = () => {
    const now = Date.now()
    for (const [id, job] of agentJobs) {
      if (job.finishedAt && now - job.finishedAt > 30 * 60 * 1000) agentJobs.delete(id)
    }
  }

  const runAgentJob = async (job, params) => {
    const { items, parent, subagents } = params
    // 不指定 provider/model：跟随 DSH 默认的子智能体路由（模型在 DSH 里更新即可生效），只固定 low 推理强度。
    const agentOptions = { reasoningEffort: 'low' }
    try {
      job.stage = 'fetch'
      const withStudy = []
      for (const item of items) {
        const nct = String(item?.nct ?? '').trim().toUpperCase()
        if (!NCT_PATTERN.test(nct)) continue
        try {
          withStudy.push({ nct, study: await fetchStudy(nct) })
        } catch (error) {
          log('warn', `agent-batch 取 ${nct} 失败：${error?.message ?? error}`)
          withStudy.push({
            nct,
            study: {
              title: String(item?.title ?? ''),
              conditions: [], meshes: [], interventions: [], outcomes: [], summary: '',
            },
          })
        }
      }
      if (withStudy.length === 0) {
        job.status = 'failed'
        job.errors.push('没有有效的 NCT')
        job.finishedAt = Date.now()
        return
      }

      const chunks = []
      for (let i = 0; i < withStudy.length; i += AGENT_CHUNK) {
        chunks.push(withStudy.slice(i, i + AGENT_CHUNK))
      }
      job.total = withStudy.length
      job.batches = chunks.length
      job.stage = 'judging'

      const collected = []
      const errors = []
      let cursor = 0
      let chunksDone = 0
      const worker = async () => {
        for (;;) {
          const index = cursor
          cursor += 1
          if (index >= chunks.length) return
          try {
            const activation = await subagents.startActivation({
              provider: SUBAGENT_PROVIDER,
              label: `ct-lookup-${index + 1}`,
              delivery: 'caller',
              signal: new AbortController().signal,
              parent,
              agentOptions,
              prompt: [{ type: 'text', text: buildAgentPrompt(chunks[index]) }],
              outputSchema: AGENT_OUTPUT_SCHEMA,
            })
            if (activation?.childId) spawnedChildren.add(activation.childId)
            try {
              const result = await activation.result
              const parsed = result?.structured
              if (parsed && Array.isArray(parsed.items)) collected.push(...parsed.items)
              else errors.push(`批次 ${index + 1}：${result?.diagnostic ?? `未返回结构化结果（${result?.stopReason ?? 'unknown'}）`}`)
            } finally {
              try { await activation.dispose() } catch { /* ignore */ }
            }
          } catch (error) {
            errors.push(`批次 ${index + 1}：${error?.message ?? error}`)
          }
          chunksDone += 1
          job.chunksDone = chunksDone
          job.done = collected.length
          job.items = collected
          job.errors = errors
        }
      }
      await Promise.all(Array.from({ length: Math.min(AGENT_CONCURRENCY, chunks.length) }, worker))
      job.items = collected
      job.errors = errors
      job.done = collected.length
      job.status = 'done'
      job.finishedAt = Date.now()
    } catch (error) {
      job.status = 'failed'
      job.errors.push(String(error?.message ?? error).slice(0, 400))
      job.finishedAt = Date.now()
      log('warn', `agent-batch job failed: ${error?.message ?? error}`)
    }
  }

  // 启动后台任务：立即返回 jobId
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/agent-batch',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' })
        res.end()
        return
      }
      let payload
      try {
        payload = JSON.parse(await readBody(req, 8 * 1024 * 1024))
      } catch (error) {
        sendJson(res, 400, { ok: false, error: `请求体不是合法 JSON：${error?.message ?? error}` })
        return
      }
      const items = Array.isArray(payload?.items) ? payload.items : []
      if (items.length === 0) {
        sendJson(res, 400, { ok: false, error: 'items 为空' })
        return
      }
      if (items.length > MAX_AGENT_ITEMS) {
        sendJson(res, 400, { ok: false, error: `一次最多 ${MAX_AGENT_ITEMS} 条` })
        return
      }

      const subagents = serviceOf('subagents')
      const agents = serviceOf('agents')
      if (typeof subagents?.startActivation !== 'function') {
        sendJson(res, 503, { ok: false, error: '当前 DSH 没有 subagents 服务，无法并行调用智能体' })
        return
      }
      let provider
      try { provider = subagents.getProvider?.(SUBAGENT_PROVIDER) } catch { provider = undefined }
      if (provider === undefined) {
        sendJson(res, 503, { ok: false, error: `找不到 subagent provider「${SUBAGENT_PROVIDER}」` })
        return
      }
      let parent
      try { parent = agents?.get?.(String(payload?.sessionId ?? '')) } catch { parent = undefined }
      if (parent === undefined) {
        sendJson(res, 400, { ok: false, error: '找不到当前会话的 Agent：请在这个会话里打开面板后再试' })
        return
      }

      pruneAgentJobs()
      const job = {
        id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        status: 'running', stage: 'starting', total: items.length, batches: 0,
        chunksDone: 0, done: 0, items: [], errors: [], startedAt: Date.now(), finishedAt: 0,
      }
      agentJobs.set(job.id, job)
      runAgentJob(job, { items, parent, subagents })
      sendJson(res, 200, { ok: true, data: { jobId: job.id, total: items.length } })
    },
  }))

  // 轮询任务进度 / 结果
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/agent-job',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      let id = ''
      try { id = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('id')?.trim() ?? '' } catch { id = '' }
      const job = agentJobs.get(id)
      if (job === undefined) {
        sendJson(res, 404, { ok: false, error: '智能体任务不存在或已过期' })
        return
      }
      sendJson(res, 200, {
        ok: true,
        data: {
          id: job.id,
          status: job.status,
          stage: job.stage,
          total: job.total,
          done: job.done,
          batches: job.batches,
          chunksDone: job.chunksDone,
          items: job.status === 'done' ? job.items : [],
          errors: job.errors,
          elapsed_ms: Date.now() - job.startedAt,
        },
      })
    },
  }))

  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/clear-sessions',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' })
        res.end()
        return
      }
      let payload = {}
      try { payload = JSON.parse(await readBody(req, 1024 * 1024)) } catch { payload = {} }
      const sessionId = String(payload?.sessionId ?? '')
      const bgSessionId = String(payload?.bgSessionId ?? '')
      const subagents = serviceOf('subagents')
      const registry = serviceOf('workspaceRegistry')
      const controller = serviceOf('workspaceController')
      const archive = async (id) => {
        if (!id) return false
        try {
          if (typeof registry?.archiveSession === 'function') {
            await registry.archiveSession(id)
            return true
          }
        } catch (error) {
          log('warn', `archive ${id} via registry failed: ${error?.message ?? error}`)
        }
        try {
          if (typeof controller?.archiveSession === 'function') {
            await controller.archiveSession({ sessionId: id })
            return true
          }
        } catch (error) {
          log('warn', `archive ${id} via controller failed: ${error?.message ?? error}`)
        }
        return false
      }

      const targets = new Set(spawnedChildren)
      const errors = []
      try {
        if (sessionId && typeof subagents?.listDescendants === 'function') {
          const entries = await subagents.listDescendants(sessionId)
          for (const entry of entries ?? []) {
            if (entry?.kind !== 'child') continue
            // 清空当前会话下的全部子智能体会话（含插件起的和手动/测试起的）
            targets.add(entry.id)
          }
        }
      } catch (error) {
        errors.push(`列出子会话失败：${error?.message ?? error}`)
      }
      if (bgSessionId) targets.add(bgSessionId)

      let archived = 0
      for (const id of targets) {
        if (await archive(id)) archived += 1
        else errors.push(`归档 ${id} 失败`)
      }
      spawnedChildren.clear()
      sendJson(res, 200, { ok: true, data: { archived, errors } })
    },
  }))

  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/answer-dir',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      sendJson(res, 200, { ok: true, data: { dir: answerDir } })
    },
  }))

  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/answer',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      let nct = ''
      try {
        nct = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('nct')?.trim().toUpperCase() ?? ''
      } catch {
        nct = ''
      }
      if (!NCT_PATTERN.test(nct)) {
        sendJson(res, 400, { ok: false, error: '无效的 NCT 编号' })
        return
      }
      try {
        const raw = await readFile(path.join(answerDir, `${nct}.json`), 'utf8')
        const parsed = JSON.parse(raw)
        sendJson(res, 200, { ok: true, data: parsed })
      } catch {
        sendJson(res, 200, { ok: true, data: null })
      }
    },
  }))

  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/file',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      let name = ''
      try {
        name = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('name')?.trim() ?? ''
      } catch {
        name = ''
      }
      if (!/^[A-Za-z0-9._-]{1,80}$/.test(name)) {
        sendJson(res, 400, { ok: false, error: '非法文件名' })
        return
      }
      try {
        const raw = await readFile(path.join(answerDir, name), 'utf8')
        sendJson(res, 200, { ok: true, data: JSON.parse(raw) })
      } catch {
        sendJson(res, 200, { ok: true, data: null })
      }
    },
  }))

  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/ct-lookup/clear-answers',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' })
        res.end()
        return
      }
      try {
        const entries = await readdir(answerDir)
        let removed = 0
        for (const entry of entries) {
          if (!entry.endsWith('.json')) continue
          try {
            await rm(path.join(answerDir, entry), { force: true })
            removed += 1
          } catch {
            /* 单个文件失败不影响其余 */
          }
        }
        sendJson(res, 200, { ok: true, data: { removed } })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: `清理失败：${error?.message ?? error}` })
      }
    },
  }))

  ctx.effect(() => () => {
    for (const dispose of disposers) {
      try {
        dispose?.()
      } catch {
        /* already gone */
      }
    }
    cache.clear()
  }, 'clinical-trial-lookup: routes')
}
