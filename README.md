# QuantDeck · 股票与基金研究

在同一组标的中找出值得进一步研究的候选。打开后即可看分数、历史回报和风险，点击分数能逐项核算。全程无需填写本金。当前版本不连接个人证券账户、不下单。

![股票优选](docs/overview.png)

[基金榜单](docs/funds.png) · [手机界面](docs/mobile.png) · [评分与数据说明](docs/reference.md) · [跨设备部署](docs/deployment.md) · [验证记录](docs/verification.md)

## 第一次用

1. 进入「股票优选」或「基金优选」，选择范围和区间。第一次扫描会分批显示结果，等待进度条消失再比较。留意有效样本数和数据截止日期。
2. 选择模型。关注低正市盈率可选「价值」，关注下跌风险可选「稳健」。点击回报、夏普比率等表头可以单独排序。点击分数能查看各项贡献。
3. 进一步设定回报、回撤、夏普比率或市盈率门槛。点「订阅前五」跟踪这组条件下按模型得分排在前五的标的。可在「智能提醒」查看、暂停或删除订阅。
4. 点击标的名称查看日 K 线或净值。选择对比图标，最多比较四只标的的共同日期表现。点击星标加入自选。可将筛选结果导出为 CSV。
5. 在「基金查询」输入六位代码，核对开放申购、限额、基金经理和费率。也可一次筛查 1 至 10 个代码。渠道可能有自己的交易限制，实际状态请在基金公司和购买平台复核。
6. 「AI 解读」默认给出本地统计摘要。若需要自由问答，到「系统设置」选择协议、完整 API 端点和模型，并测试连接。榜单分数由本地公式计算，无需模型密钥。

## 支持的设备

| 设备 | 使用方式 |
| --- | --- |
| macOS · Apple Silicon | 打开 QuantDeck.app，内置本机服务。当前为本地签名，未经 Apple 公证。 |
| Windows x64 | 完整解压 Windows ZIP 后运行目录里的 QuantDeck.exe，保留同目录文件。当前包未签名。 |
| iPhone、iPad、Android | 访问自己部署的 HTTPS 服务，可添加到主屏幕。尚未提供原生手机包。 |
| 其他电脑 | 从源码启动浏览器版，或访问同一 HTTPS 服务。 |

两个桌面应用各自保存本机数据。希望所有设备共用自选、订阅和提醒时，请在各端浏览器打开同一服务。手机需要能访问该主机，GitHub 仓库本身不提供运行环境。

## 从源码运行

安装 Node.js 22.16 或以上，建议使用 24 LTS。首次联网安装依赖。

```sh
git clone https://github.com/Nextstrain9000/QuantDeck.git
cd QuantDeck
npm ci
npm run check
npm start
```

在本机打开 [QuantDeck](http://127.0.0.1:4173/)。也可以从文件管理器使用 `启动 QuantDeck.command` 或 `Start QuantDeck.cmd`。这两个脚本打开浏览器版，关闭终端会停止该服务。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 本机热更新开发 |
| `npm test` | 离线单元测试与接口适配测试 |
| `npm run smoke` | 联网检查行情、基金和订阅源 |
| `npm run check` | 运行测试、TypeScript 检查并构建网页资源 |
| `npm run desktop -- darwin arm64` | 构建后打包 Mac 版，在 Mac 上执行本地签名 |
| `npm run desktop -- win32 x64` | 构建后打包 Windows 版 |

打包前执行 `npm run check`。打包器下载 Electron，输出到 `release/`。项目源码采用 React、TypeScript、Vite、Express 和 Electron。界面在 `src/`，行情采集与订阅在 `server/`，排名与风险计算在 `shared/`，桌面入口在 `desktop/`。

## 维护与边界

- 开始修改前使用 `git pull --ff-only` 和 `git switch -c feature/your-change`。提交前运行 `npm run check` 并查看 `git diff --cached`。推送当前分支可用 `git push -u origin HEAD`。
- `.env`、工作区数据、依赖和构建产物均排除在 Git 之外。请勿将真实密钥写入示例或截图。
- 公开行情可能延迟、缺失或变更，样本与估值口径有局限。评分仅表示同一范围内的历史相对表现，无法预测收益或判断个人适当性。使用数据前请核对来源及其授权条件。
