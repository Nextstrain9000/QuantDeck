# 使用同一个工作区

## 桌面应用与工作区

在 Mac 上打开 QuantDeck.app。在 Windows 上完整解压发布包后启动 QuantDeck.exe。桌面应用启动内置服务，固定使用 127.0.0.1:43179。Windows 按 Alt 可显示菜单栏。在「文件」中选择「打开研究数据目录」即可查看当前工作区。`.env` 可以放在这个目录，保存后完全退出并重新打开应用。Mac 上只关闭窗口时程序可能继续运行，完全退出请用 Command + Q。

桌面版、源码服务和 Docker 默认分别存储数据。若希望手机与电脑看到相同的自选、榜单订阅和提醒，推荐让这些设备都用浏览器访问同一个常驻服务。对比列表、主题和手动连接设置由各端本地保存。手机端排行榜需要联网，当前版本没有 APK、IPA 或独立于后端的手机行情服务。

## 从源码运行的本机服务

默认监听 127.0.0.1:4173。保持默认设置时只有本机可以直连。改端口或启用口令时，将 `.env.example` 复制成 `.env`，填写所需字段后重启。已有 .env 时请编辑现有文件，保留原来的设置。

```ini
HOST=127.0.0.1
PORT=4173
ACCESS_PASSWORD=
```

工作区 JSON 保存在 `data/research.json`，首次修改时写入。若只有旧版 `data/quantdeck.json`，只导入自选、订阅源和行情提醒，旧文件保持原样。榜单缓存在 `data/rank-v2/`。备份前停止服务，将 data 目录复制到受保护的位置，再启动服务。恢复时先另存当前数据，然后在服务停止状态下放回备份。凭据在 .env 中单独保管。不要让多个实例同时写同一目录。

## 手机和其他电脑

手机上的 127.0.0.1 指向手机自己。要让多个设备共享数据，让它们打开同一台主机的 HTTPS 地址。服务端没有多用户隔离，所有知道访问口令的人都能读写同一份研究工作区。建议使用仅本人设备可访问的私有网络和 HTTPS 反向代理。

1. 在主机的 .env 中设置随机的 `ACCESS_PASSWORD`，建议用密码管理器生成至少 24 位的独立口令。保持 `HOST=127.0.0.1`，重启服务。
2. 使用自己控制的 HTTPS 反向代理转发到同一主机的 `127.0.0.1:4173`。保留原 Host，关闭 /api/ 缓存，配置访问控制。不要把未加密的 4173 端口映射到公网。
3. 例如在已经有可信域名和证书的 Caddy 主机上，按实际域名配置站点。下面的域名仅为示例。

```text
quant.example.com {
    reverse_proxy 127.0.0.1:4173
}
```

4. 在手机或其他电脑打开实际 HTTPS 地址，输入同一口令。应用在该标签页的 sessionStorage 中保留口令，切勿在共用设备保存凭据。
5. iPhone 用 Safari 的分享菜单选择「添加到主屏幕」。Android 用 Chrome 菜单选择「安装应用」或「添加到主屏幕」。Windows 和 macOS 可用 Chrome、Edge 的安装入口。安装入口因系统和浏览器而异，参考 [MDN 的 PWA 安装说明](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)。

只有应用静态资源会进入浏览器缓存。登录、行情、筛选、订阅和提醒需要可用的后端。单独把 dist 上传至 GitHub Pages 无法运行接口和定时任务。

## 可选 Docker 方式

准备 .env，填入至少 16 位强口令。Docker Compose 只在主机回环地址发布 4173 端口。先停止同端口运行的本机服务。

```sh
docker compose up -d --build
docker compose logs --tail=100 quantdeck
docker compose stop
```

容器将数据写入命名卷 quantdeck_data，与普通运行的 data 目录分开。更新前备份该卷。不要对含个人数据的部署执行删除卷操作。容器内 127.0.0.1 指向容器自身，如需访问宿主机上的模型，可通过环境变量配置受信任且容器内可达的 AI_ENDPOINT。

## AI 连接

在系统设置选择「自定义接口」。输入 OpenAI 兼容的基础地址（如 `https://api.example.com/v1`）或完整推理地址，填写密钥，点「获取模型列表」。选择可用模型，测试连接，最后保存。也可导入 JSON、.env 或分两行粘贴地址和密钥。导入只回填表单，发送请求前请核对域名。修改地址会清空当前密钥和模型。以下是占位配置。

```json
{"protocol":"chat","baseURL":"https://api.example.com/v1","apiKey":"","model":""}
```

- 支持 Chat Completions、Responses、Anthropic Messages 和 Ollama。其他自定义基础路径请以斜杠结尾，否则按完整请求地址处理。普通自定义服务限公网 HTTPS 443 端口和 IPv4，不接受含密钥或查询参数的地址，不跟随重定向。Ollama 本机例外为运行后端那台电脑的 `http://127.0.0.1:11434/api/chat`。
- 根据协议请求对应的 `/models` 或 `/api/tags`。服务返回的目录可能只涵盖部分授权，或混有不支持对话的模型。接口不提供目录时，可在自定义连接下手填。部分服务不接受流式请求，可以关闭「流式回复」。
- 浏览器保存地址、协议、模型与流式偏好，手动输入的密钥仅在本页内存中。桌面端可选「在这台电脑上记住连接」，通过 [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) 加密后以 `ai-connection.bin` 存在用户数据目录。程序不向前端返回已保存的密钥。切换操作系统账户或丢失系统密钥后需要重新导入。替换或移除本机连接会关闭使用它的自动解读。
- 服务维护者仍可选用本机或部署主机的 `.env`，设置 `AI_ENDPOINT`、`AI_MODEL`、`AI_KEY`、`AI_PROTOCOL`，重启后在界面中按服务名选择。协议分别为 chat、responses、messages 或 ollama。固定配置只允许在预设地址调用，不将密钥转发到页面填写的地址。

模型目录请求会把认证信息发送给指定提供商，测试连接或问答可能收费。只有开启「自动解读新提醒」后，后台才会在产生新事件时排队调用模型。在系统设置临时改选对话模型不会重写后台固定配置。消息、证券代码和相关研究数据会经你运行的后端发送给指定服务商。授权访问共享服务的人也可能使用默认模型，请限制访问并保护个人密钥。请勿输入账户口令。

### OpenCode

参阅 [OpenCode 接口说明](https://opencode.ai/docs/console/harnesses/) 选择对应的计费方式。以下示例使用 Go 订阅，模型可用性请核对 [Go 模型列表](https://opencode.ai/inference/go/v1/models)。按量付费服务的基础地址为 `https://opencode.ai/inference/openai/v1`。两者需要分别选择，QuantDeck 不会在失败后自动切换。

```ini
AI_PROTOCOL=chat
AI_ENDPOINT=https://opencode.ai/inference/go/openai/v1
AI_MODEL=deepseek-v4.1-flash
AI_KEY=
```

填入个人密钥，保存并重启。助手会自动补齐 OpenCode 的 Chat Completions 或 Responses 路径。同一对话复用随机会话标识，清空对话或刷新后重新生成。每次提醒解读使用单独标识。

在 Mac 桌面版通过「文件 → 打开研究数据目录」找到隐藏的 `.env`。按 Command + Shift + 句号显示隐藏文件。更换密钥时只更新 `AI_KEY`，完全退出应用再打开，在「系统设置」选中对应服务后测试连接。旧密钥可在 [OpenCode Console](https://opencode.ai/console) 撤销。请勿将配置文件上传至 GitHub。

同一台电脑的源码服务可只在项目的 `.env` 写入 `AI_CONFIG_FILE="桌面版 .env 的绝对路径"`，重启后读取同一份 AI 设置。这个模式只读取上述四项，不能同时填写单独的 AI 参数。两个服务仍分别管理自选和提醒。请使用仅本人可读写的文件，勿在共享目录或安装包中保存密钥。

## 通知

运行中的服务每分钟检查一次价格提醒和已订阅榜单的刷新状态，榜单缓存约 6 小时。智能监测每 15 分钟检查一次，收盘简报按北京时间检查。详见[触发条件](assistant.md)。设备睡眠、断网和应用完全退出会中断检查。浏览器系统通知依赖权限、打开的页面和系统调度。即使关闭页面，运行中的后端也会保留站内记录。若需在后台送到自己的消息服务，在 .env 设置 `ALERT_WEBHOOK` 为你控制的完整 HTTPS 接收地址。可选的 `ALERT_WEBHOOK_TOKEN` 会作为 Bearer 凭证发送。新事件触发后会发送原始提醒 JSON，模型解释另存于工作区。

```json
{"id":"事件唯一编号","time":1790000000000,"title":"事件标题","body":"行情阈值或新进前五的标的"}
```

每次事件尝试一次，8 秒超时，不跟随跳转。投递失败可从通知记录查看。接收方可能获得证券名称、筛选条件、分数和价格。未配置时不会对外投递。

## 检查问题

- 明明启动却看不到数据时，先查看终端，执行 `npm run smoke` 单独验证外部服务。网络代理、数据源维护或限流都可能导致个别服务失败。
- 反向代理返回 403 时，检查 Host 是否保留，确认使用同源 /api 路径。未设置访问口令时默认拒绝非本机域名。
- 前端更新后仍显示旧页面时，确认已重新构建。刷新浏览器，必要时清除该站点的缓存并重新登录。
- 终端显示端口被占用时，先确认是否已有可用实例，再决定更换 PORT 或关闭旧实例。
