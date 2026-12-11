/**
 * 临床试验查阅 — Host half.
 *
 *   GET  /ct-lookup/study?nct=NCT01234567   取页面级证据（条件/干预/结局/MeSH/摘要）
 *   POST /ct-lookup/predict                 调本地 v2 模型给类别 + 置信度 + top3
 *
 * 浏览器不能跨域读 ClinicalTrials.gov，也不能起 Python；都由 Host 代劳。
 */
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const HERE = path.dirname(fileURLToPath(import.meta.url))
const PREDICT_SCRIPT = path.join(HERE, 'python', 'predict.py')
const PREDICT_BATCH_SCRIPT = path.join(HERE, 'python', 'predict_batch.py')
const MAX_BATCH_ITEMS = 5000
const USER_AGENT = 'dsh-clinical-trial-lookup/0.4 (+local review panel)'
const STUDY_FIELDS = [
  'NCTId', 'BriefTitle', 'OfficialTitle', 'OverallStatus', 'Condition', 'InterventionName',
  'PrimaryOutcomeMeasure', 'Phase', 'EnrollmentCount', 'BriefSummary', 'DerivedSection',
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
  const resultsDir = path.join(HERE, 'results')
  mkdir(answerDir, { recursive: true }).catch(() => {})
  mkdir(resultsDir, { recursive: true }).catch(() => {})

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
    path: '/ct-lookup/save-results',
    handler: async (req, res) => {
      if (rejected(req, res)) return
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' })
        res.end()
        return
      }
      let payload
      try {
        payload = JSON.parse(await readBody(req, 32 * 1024 * 1024))
      } catch (error) {
        sendJson(res, 400, { ok: false, error: `请求体不是合法 JSON：${error?.message ?? error}` })
        return
      }
      const csv = typeof payload?.csv === 'string' ? payload.csv : ''
      if (csv.length === 0) {
        sendJson(res, 400, { ok: false, error: 'csv 为空' })
        return
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const file = path.join(resultsDir, `results_${stamp}.csv`)
      try {
        await writeFile(file, csv, 'utf8')
        sendJson(res, 200, { ok: true, data: { path: file } })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: `写文件失败：${error?.message ?? error}` })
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
