import { useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  Cloud,
  Download,
  FileUp,
  KeyRound,
  PlugZap,
  RefreshCw,
  Server,
  Wifi,
} from 'lucide-react'
import { useApp, Button, Panel, Field } from './ui'
import { api, err, type AI } from './data'
import { importedAI } from '../shared/importAI.mjs'
import { labelAI } from './studio'
const protocols: Record<string, string> = {
  chat: 'OpenAI 兼容 · Chat Completions',
  responses: 'OpenAI · Responses',
  messages: 'Anthropic · Messages',
  ollama: '本机 Ollama',
}
const empty = { protocol: 'chat', endpoint: '', key: '', model: '' }
const bound = { protocol: 'server', endpoint: '', key: '', model: '' }
export function Connections() {
  const { ai, db, setAI, saveDevice, toast } = useApp()
  const [a, set] = useState<AI>(ai)
  const [busy, work] = useState(''),
    [status, report] = useState(''),
    [models, list] = useState<string[]>([])
  const [paste, prepare] = useState(''),
    [show, toggle] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const [remember, keep] = useState(false)
  const device = a.protocol === 'device',
    server = a.protocol === 'server' || device
  const saved = (id?: string): AI => ({ ...bound, protocol: 'device', deviceId: id })
  const service = db.serverModel?.includes(' · ') ? db.serverModel.split(' · ')[0] : '已保存的连接'
  const change = (value: AI) => {
    set(value)
    report('')
    list([])
  }
  const active =
    (device
      ? a.selection || db.device?.model
      : server
        ? a.selection || db.serverModel?.split(' · ').at(-1)
        : a.model) || ''
  function updateModel(m: string) {
    set(server ? { ...a, selection: m } : { ...a, model: m })
    report('')
  }
  const validate = (withModel = true) => {
    if (!server) importedAI(JSON.stringify(a))
    if (withModel && !server && !a.model.trim()) throw Error('请先选择模型或手动填写')
  }
  async function load() {
    work('fetch')
    report('')
    try {
      validate(false)
      const { models } = await api<{ models: string[] }>('ai/models', a)
      list(models)
      report('获取到 ' + models.length + ' 个候选模型，实际权限以连接测试为准。')
    } catch (e) {
      report(err(e))
    } finally {
      work('')
    }
  }
  async function test() {
    work('test')
    report('')
    try {
      validate()
      const start = performance.now()
      const res = await api<{ text: string }>('ai', {
        ...a,
        mode: 'quick',
        message: '连接测试。只需回复 OK。',
      })
      if (res.text)
        report('连接成功 · ' + active + ' · ' + ((performance.now() - start) / 1000).toFixed(1) + ' 秒')
    } catch (e) {
      report(err(e))
    } finally {
      work('')
    }
  }
  async function save() {
    try {
      validate()
      let next = a
      if (!server && remember && db.device && a.protocol !== 'ollama') {
        if (
          (db.device.id || db.device.blocked) &&
          !window.confirm('替换已加密保存的本机连接？使用该连接的自动解读会关闭。')
        )
          return
        work('save')
        report('正在等待系统加密存储，请查看系统授权窗口。')
        const fresh = await saveDevice({ ...a, action: 'save' })
        next = { ...saved(fresh.device?.id), stream: a.stream }
        change(next)
        keep(false)
      }
      setAI(next)
      toast('AI 连接已保存')
      report('已应用到投研助手与页面解读。')
    } catch (e) {
      report(err(e))
    } finally {
      work('')
    }
  }
  async function unlock() {
    work('unlock')
    report('正在尝试读取已保存的连接，请查看系统授权窗口。')
    try {
      const fresh = await saveDevice({ action: 'unlock' })
      if (fresh.device?.id) change(saved(fresh.device.id))
      report('本机连接已解锁。点击保存连接即可应用到助手。')
    } catch (e) {
      report(err(e))
    } finally {
      work('')
    }
  }
  async function forget() {
    if (!window.confirm('移除本机加密连接？使用该连接的自动解读会关闭。')) return
    work('delete')
    try {
      await saveDevice({ action: 'forget' })
      const next = db.serverAI ? bound : empty
      if (ai.protocol === 'device') setAI(next)
      change(next)
      report('已移除本机保存的连接。')
    } catch (e) {
      report(err(e))
    } finally {
      work('')
    }
  }
  function apply(value: string) {
    try {
      const profile = importedAI(value)
      change(profile)
      prepare('')
      toggle(false)
      report('配置已读入。请核对目标地址，再获取模型或测试连接。')
    } catch (e) {
      report(err(e))
    }
  }
  return (
    <Panel
      className="connectionPanel"
      title="AI 连接"
      actions={
        <span className="activeService">
          <Wifi size={14} />
          {labelAI(ai, db)}
        </span>
      }
    >
      <form
        className="form connectForm"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) void save()
        }}
      >
        <fieldset disabled={!!busy}>
          <div className="connectionKinds">
            {db.serverAI && (
              <button
                type="button"
                aria-pressed={!device && server}
                onClick={() => change(ai.protocol === 'server' ? ai : bound)}
              >
                <Cloud />
                <span>
                  <b>{service}</b>
                  <small>已配置密钥</small>
                </span>
                {server && !device && <Check />}
              </button>
            )}
            {db.device?.id && (
              <button
                type="button"
                aria-pressed={device}
                onClick={() => change(ai.protocol === 'device' ? ai : saved(db.device?.id))}
              >
                <KeyRound />
                <span>
                  <b>本机连接</b>
                  <small>{db.device.host}</small>
                </span>
                {device && <Check />}
              </button>
            )}
            <button
              type="button"
              aria-pressed={!server}
              onClick={() => change(['server', 'device'].includes(ai.protocol) ? empty : ai)}
            >
              <Server />
              <span>
                <b>自定义接口</b>
                <small>第三方服务或本机模型</small>
              </span>
              {!server && <Check />}
            </button>
          </div>
          {db.device?.blocked && (
            <div className="connectionNote">
              <p>本机连接尚未解锁，原文件已保留。请检查系统授权，或使用临时连接。</p>
              <button type="button" className="more" onClick={unlock}>
                重新解锁
              </button>
            </div>
          )}
          {(device || db.device?.blocked) && (
            <button type="button" className="more" onClick={forget}>
              移除本机连接
            </button>
          )}
          <div className="line">
            <strong>连接配置</strong>
            <button
              type="button"
              className="more"
              aria-expanded={show}
              onClick={() => {
                toggle(!show)
                prepare('')
                report('')
              }}
            >
              <FileUp size={15} />
              导入配置
              <ChevronDown size={14} />
            </button>
          </div>
          {show && (
            <div className="importBox">
              <p>支持 JSON、.env，或分两行粘贴地址和密钥。导入后先预览，确认前不会发送。</p>
              <input
                aria-label="粘贴连接配置"
                type="password"
                autoComplete="off"
                value={paste}
                onPaste={(e) => {
                  e.preventDefault()
                  prepare(e.clipboardData.getData('text'))
                }}
                onChange={(e) => prepare(e.target.value)}
                placeholder="粘贴 Base URL 和 API Key"
              />
              <div className="actions">
                <Button type="button" disabled={!paste} onClick={() => apply(paste)}>
                  读取配置
                </Button>
                <Button type="button" onClick={() => file.current?.click()}>
                  选择文件
                </Button>
              </div>
              <input
                hidden
                ref={file}
                type="file"
                accept=".json,.env,.txt,application/json,text/plain"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f)
                    try {
                      if (f.size > 12288) throw Error('请使用 12 KB 以内的配置文件')
                      apply(await f.text())
                    } catch (error) {
                      report(err(error))
                    }
                }}
              />
            </div>
          )}
          {!server ? (
            <>
              <Field title="接口类型">
                <select
                  value={a.protocol}
                  onChange={(e) =>
                    change({
                      ...empty,
                      protocol: e.target.value,
                      endpoint: e.target.value === 'ollama' ? 'http://127.0.0.1:11434/api/chat' : '',
                    })
                  }
                >
                  {Object.entries(protocols).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field title="API 地址">
                <input
                  type="url"
                  placeholder="https://api.example.com/v1"
                  spellCheck={false}
                  autoComplete="off"
                  value={a.endpoint}
                  onChange={(e) => change({ ...a, endpoint: e.target.value.trim(), key: '', model: '' })}
                />
              </Field>
              <small>支持 /v1 和完整路径。其他基础地址请以 / 结尾。修改地址会清除密钥。</small>
              {a.protocol !== 'ollama' && (
                <Field title="API 密钥">
                  <input
                    type="password"
                    placeholder="API Key"
                    autoComplete="off"
                    value={a.key}
                    onChange={(e) => change({ ...a, key: e.target.value.trim() })}
                  />
                </Field>
              )}
            </>
          ) : (
            <div className="boundInfo">
              <KeyRound size={15} />
              <span>
                已连接 {device ? db.device?.host : service}。可按当前权限读取模型，无需重复输入密钥。
              </span>
            </div>
          )}
          <div className="modelField">
            <div className="line">
              <b>对话模型</b>
              <button
                type="button"
                className="more"
                onClick={load}
                disabled={!!busy || (!server && !a.endpoint)}
              >
                {busy === 'fetch' ? <RefreshCw size={14} className="spin" /> : <Download size={15} />}{' '}
                {busy === 'fetch' ? '获取中…' : '获取模型列表'}
              </button>
            </div>
            {server || !!models.length ? (
              <select aria-label="选择模型" value={active} onChange={(e) => updateModel(e.target.value)}>
                {!active && <option value="">选择模型</option>}
                {[...new Set([active, ...models])].filter(Boolean).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : null}
            {!server && (
              <input
                aria-label="模型名称"
                value={a.model}
                placeholder="也可手动填写模型 ID"
                onChange={(e) => updateModel(e.target.value.trim())}
              />
            )}
          </div>
          {db.device && !server && a.protocol !== 'ollama' && (
            <label className="streamFlag">
              <input type="checkbox" checked={remember} onChange={(e) => keep(e.target.checked)} />
              在这台电脑上记住连接 <small>使用系统加密存储</small>
            </label>
          )}
          <label className="streamFlag">
            <input
              type="checkbox"
              checked={a.stream !== false}
              onChange={(e) => set({ ...a, stream: e.target.checked })}
            />
            流式回复 <small>边生成边显示</small>
          </label>
          {status && (
            <p role="status" className="connectionNote">
              {status}
            </p>
          )}
          <div className="actions">
            <Button className="primary">
              <Check />
              保存连接
            </Button>
            <Button type="button" onClick={test}>
              <PlugZap />
              {busy === 'test' ? '连接中…' : '测试连接'}
            </Button>
          </div>
          <p className="fine">
            {!server &&
              !remember &&
              a.protocol !== 'ollama' &&
              '自定义密钥仅用于当前窗口，刷新后需重新填写。'}
            测试和提问会消耗模型额度。自动解读需在智能提醒中单独开启。
          </p>
        </fieldset>
      </form>
    </Panel>
  )
}
