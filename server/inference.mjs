// Forward public answer text and summaries only. Some compatible gateways
// wrap reasoning in split <think> tags instead of using a separate field.
function publicText(emit, reasoning) {
  let buffer = '',
    hidden = ''
  return (piece = '', last = false) => {
    buffer += piece
    while (buffer) {
      if (hidden) {
        const closing = '</' + hidden + '>'
        const index = buffer.toLowerCase().indexOf(closing)
        if (index < 0) {
          buffer = buffer.slice(1 - closing.length)
          return
        }
        hidden = ''
        buffer = buffer.slice(index + closing.length)
        continue
      }
      const start = buffer.indexOf('<')
      if (start < 0) {
        emit(buffer)
        buffer = ''
        return
      }
      if (start > 0) {
        emit(buffer.slice(0, start))
        buffer = buffer.slice(start)
      }
      const tag = buffer.match(/^<(think|thinking|analysis)>/i)
      if (tag) {
        hidden = tag[1].toLowerCase()
        buffer = buffer.slice(tag[0].length)
        reasoning()
        continue
      }
      if (
        !last &&
        ['<think>', '<thinking>', '<analysis>'].some((v) => v.startsWith(buffer.toLowerCase()))
      )
        return
      emit('<')
      buffer = buffer.slice(1)
    }
  }
}
function contentText(data) {
  if (typeof data === 'string') return data
  if (!Array.isArray(data)) return ''
  return data
    .filter((x) => x && ['text', 'output_text', undefined].includes(x.type))
    .map((x) => (typeof x.text === 'string' ? x.text : ''))
    .join('')
}
function rawAnswer(d) {
  const answer =
    d?.choices?.[0]?.message?.content ??
    d?.message?.content ??
    d?.output_text ??
    d?.content ??
    d?.output?.filter((o) => o.type === 'message' || !o.type).flatMap((o) => o.content ?? [])
  return contentText(answer)
}

export async function readInference(source, contentType, send) {
  const decoder = new TextDecoder()
  let stream = /event-stream|ndjson|jsonl/i.test(contentType)
  let pending = '',
    text = '',
    size = 0,
    end = false,
    reasoning = false,
    clipped = false
  const working = () => {
    if (!reasoning) {
      reasoning = true
      send({ stage: '模型正在分析资料' })
    }
  }
  const output = publicText((value) => {
    if (value) {
      text += value
      send({ delta: value })
    }
  }, working)
  function line(raw) {
    if (!raw || raw.startsWith(':') || /^(event|id|retry):/.test(raw)) return
    const json = raw.replace(/^data:\s*/, '').trim()
    if (!json) return
    if (json === '[DONE]') {
      end = true
      return
    }
    const obj = JSON.parse(json)
    if (obj.error || ['error', 'response.failed'].includes(obj.type))
      throw Error('模型中断了本次解读，请稍后重试')
    const choice = obj.choices?.[0],
      delta = choice?.delta || obj.message || obj.delta
    if (
      choice?.finish_reason ||
      obj.done ||
      ['message_stop', 'response.completed', 'response.incomplete'].includes(obj.type)
    )
      end = true
    if (
      choice?.finish_reason === 'length' ||
      obj.type === 'response.incomplete' ||
      delta?.stop_reason === 'max_tokens' ||
      obj.done_reason === 'length'
    )
      clipped = true
    if (
      delta?.reasoning_content ||
      delta?.reasoning ||
      delta?.thinking ||
      obj.type?.startsWith('response.reasoning')
    )
      working()
    if (obj.type === 'response.reasoning_summary_text.delta' && typeof obj.delta === 'string')
      send({ summary: obj.delta })
    const part =
      obj.type === 'response.output_text.delta'
        ? obj.delta
        : delta?.type === 'text_delta'
          ? delta.text
          : (delta?.content ?? choice?.message?.content)
    if (part) output(contentText(part))
    if (!text && obj.type === 'response.completed' && obj.response) output(rawAnswer(obj.response))
  }
  for await (const chunk of source) {
    size += chunk.byteLength
    if (size > 4_000_000) throw Error('模型响应过长，请缩小研究范围')
    pending += decoder.decode(chunk, { stream: true })
    if (!stream && /^\s*(data:|event:|:)/.test(pending)) stream = true
    if (stream) {
      const rows = pending.split('\n')
      pending = rows.pop()
      for (const row of rows) line(row.trim())
      if (end) break
    }
  }
  pending += decoder.decode()
  if (!stream) {
    const data = JSON.parse(pending)
    if (data.error) throw Error('模型服务返回错误，请核对模型和接口类型')
    for (const item of Array.isArray(data.output) ? data.output : []) {
      if (item.type === 'reasoning' && Array.isArray(item.summary))
        for (const part of item.summary)
          if (part.type === 'summary_text' && typeof part.text === 'string') send({ summary: part.text })
    }
    output(rawAnswer(data))
    clipped =
      data.status === 'incomplete' ||
      data.choices?.[0]?.finish_reason === 'length' ||
      data.stop_reason === 'max_tokens'
    end = true
  } else if (!end) line(pending.trim())
  output('', true)
  if (!text.trim()) throw Error('模型没有返回正文。请检查模型和接口类型，或关闭流式回复')
  if (!end) throw Error('连接在回复完成前中断，以上内容可能不完整')
  if (clipped) output('\n\n（回复达到长度限制，可继续追问。）', true)
  return text
}
export function extract(d) {
  let answer = ''
  publicText(
    (s) => (answer += s),
    () => {},
  )(rawAnswer(d), true)
  if (!answer.trim()) throw Error('模型未返回文本，请确认端点协议')
  return answer
}
