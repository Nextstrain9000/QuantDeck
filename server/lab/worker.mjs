import { parentPort, workerData } from 'node:worker_threads'
import { evaluate } from './engine.mjs'
if (parentPort) {
  const controller = new AbortController()
  const stop = () => controller.abort()
  parentPort.once('message', stop)
  let last = 0
  try {
    const summary = await evaluate({
      dir: workerData.dir,
      signal: controller.signal,
      onProgress: (phase, done, total, subject) => {
        if (last + 300 > Date.now() && done !== total) return
        last = Date.now()
        parentPort.postMessage({ phase, done, total, subject })
      },
    })
    parentPort.postMessage({ result: summary.run })
  } catch (e) {
    parentPort.postMessage({
      error: controller.signal.aborted ? '已停止更新，下载进度已保留' : String(e.message).slice(0, 240),
    })
  } finally {
    parentPort.off('message', stop)
    parentPort.close()
  }
}
