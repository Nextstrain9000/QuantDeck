import { parentPort, workerData } from 'node:worker_threads'
import { compareArchived } from './changes.mjs'

if (parentPort) {
  try {
    parentPort.postMessage({ result: compareArchived(workerData.from, workerData.run, workerData.dir) })
  } catch (e) {
    parentPort.postMessage({
      error: e.code ? '归档暂不可读，请检查研究资料' : String(e.message).slice(0, 160),
    })
  }
}
