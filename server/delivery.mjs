// Only an operator-specified HTTPS receiver can receive notifications.
// Failures do not prevent local recording or automatic paper execution.
export async function deliver(event) {
  if (!process.env.ALERT_WEBHOOK) return
  const url = new URL(process.env.ALERT_WEBHOOK)
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('Webhook 需要 HTTPS')
  const headers = { 'Content-Type': 'application/json' }
  if (process.env.ALERT_WEBHOOK_TOKEN)
    headers.Authorization = 'Bearer ' + process.env.ALERT_WEBHOOK_TOKEN
  const { id, time, title, body } = event
  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
    headers,
    body: JSON.stringify({ id, time, title, body }),
  })
  await res.body?.cancel()
  if (!res.ok) throw Error('通知接收服务返回异常')
}
