import { Worker } from 'node:worker_threads'
import { labDir, validDigest } from './archive.mjs'

// Decode large archives and replay hundreds of alternative rankings off the request thread.
// Share an in-flight calculation. Never retain a successful result over a new read of the archives.
const pending = new Map()
export function compareTask(from, run, dir = labDir()) {
  if (!(from === 'month' || from === 'reference' || validDigest(from)) || !validDigest(run))
    throw Error('所选研究版本无效')
  const key = JSON.stringify([from, run, dir])
  if (pending.has(key)) return pending.get(key)
  if (pending.size >= 2) throw Error('有其他版本正在核对，请稍后再试')
  const task = new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./change-worker.mjs', import.meta.url), {
      workerData: { dir, from, run },
    })
    const fail = () => reject(Error('研究对照中断，请重新核对'))
    worker.once('message', (data) => (data.result ? resolve(data.result) : reject(Error(data.error))))
    worker.once('error', fail)
    worker.once('exit', fail)
  }).finally(() => pending.delete(key))
  pending.set(key, task)
  return task
}
