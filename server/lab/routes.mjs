import { compareTask } from './change-task.mjs'
import { labBrief } from '../../shared/lab/brief.mjs'
import { Worker } from 'node:worker_threads'
import { z } from 'zod'
import { norm } from '../../shared/symbol.mjs'
import { labInfo, loadPacket, securityView, clearPacketCache } from './views.mjs'
import { forwardReport, lockForward } from './forward.mjs'
import { labDir } from './archive.mjs'
import { validDate } from './market.mjs'
let task = null,
  status = { busy: false }
function start() {
  if (task) return status
  const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { dir: labDir() } })
  task = worker
  status = { busy: true, phase: '准备核对交易日', done: 0, total: 1, started: Date.now() }
  const finish = (event) => {
    if (task !== worker) return
    if (event.result) clearPacketCache()
    status = { busy: false, ...event, finished: Date.now() }
    task = null
  }
  worker.on('message', (event) => {
    if (task !== worker) return
    if (event.result || event.error) finish(event)
    else status = { ...status, ...event }
  })
  worker.on('error', () => finish({ error: '更新线程出错，已保留最近的完整研究。' }))
  worker.on('exit', () => finish({ error: '更新未完成，可继续上一次下载。' }))
  return status
}
const requestRun = (req) =>
  z
    .string()
    .regex(/^(?:reference|[a-f0-9]{64})$/)
    .optional()
    .parse(req.query.run)
export function mountLab(app) {
  app.get('/api/lab/changes', async (req, res) => {
    const digest = z.string().regex(/^[a-f0-9]{64}$/)
    const { from, run } = z
      .object({ from: z.union([z.literal('reference'), z.literal('month'), digest]), run: digest })
      .strict()
      .parse(req.query)
    res.json(await compareTask(from, run))
  })
  app.get('/api/lab/brief', (req, res) => {
    const info = labInfo(requestRun(req))
    res.json(labBrief(info, loadPacket(info.run).cases[info.asOf]))
  })
  app.get('/api/lab/forward', (_, res) => res.json(forwardReport(labDir(), loadPacket())))
  app.post('/api/lab/forward', (req, res) => {
    const { run } = z
      .object({ run: z.string().regex(/^[a-f0-9]{64}$/) })
      .strict()
      .parse(req.body)
    if (task) return res.status(409).json({ error: '研究更新中，请完成后再登记' })
    const latest = loadPacket()
    lockForward(labDir(), latest, run)
    res.json(forwardReport(labDir(), latest))
  })
  app.get('/api/lab/status', (_, res) => res.json(status))
  app.get('/api/lab', (req, res) => res.json(labInfo(requestRun(req))))
  app.get('/api/lab/slice/:date', (req, res) => {
    const date = req.params.date
    const { cases, summary } = loadPacket(requestRun(req))
    if (!validDate(date) || !cases[date]) return res.status(404).json({ error: '未找到该期信号' })
    res.json({ ...cases[date], run: summary.run })
  })
  app.get('/api/lab/security/:symbol', (req, res) =>
    res.json(securityView(norm(req.params.symbol), requestRun(req))),
  )
  app.post('/api/lab/update', (_, res) => res.status(202).json(start()))
  app.post('/api/lab/cancel', (_, res) => {
    if (task) {
      status = { ...status, phase: '停止并保存进度' }
      task.postMessage('stop')
    }
    res.json(status)
  })
}
