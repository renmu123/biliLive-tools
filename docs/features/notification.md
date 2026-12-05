# 通知

支持多种通知方式，在录制开始、上传完成、任务失败等事件发生时及时通知你。

::: warning 安全提示
使用通知功能时，请妥善保存所有信息，请勿分享给他人。本软件不会发送任何信息到任何服务器。
:::

## 支持的通知方式

- 邮箱（SMTP）
- Server酱
- Telegram Bot
- ntfy
- push-all-in-cloud
- 自定义HTTP

## 邮箱通知

使用 SMTP 服务发送邮件通知。

### 配置步骤

1. 打开"设置" -> "通知"
2. 选择"邮箱"
3. 填写配置信息

### 配置项

| 配置项      | 说明                 | 示例              |
| ----------- | -------------------- | ----------------- |
| SMTP服务器  | 邮件服务商的SMTP地址 | `smtp.qq.com`     |
| SMTP端口    | 通常为465或587       | `465`             |
| 发件人邮箱  | 你的邮箱地址         | `your@qq.com`     |
| 授权码/密码 | 邮箱授权码或密码     | `abcd1234efgh`    |
| 收件人邮箱  | 接收通知的邮箱       | `receiver@qq.com` |
| 使用SSL     | 是否使用SSL加密      | `是`              |

### 常见邮箱配置

#### QQ邮箱

- SMTP服务器：`smtp.qq.com`
- 端口：`465`
- SSL：`是`
- 密码：使用授权码（在QQ邮箱设置中生成）

#### 163邮箱

- SMTP服务器：`smtp.163.com`
- 端口：`465`
- SSL：`是`
- 密码：使用授权码

#### Gmail

- SMTP服务器：`smtp.gmail.com`
- 端口：`587`
- SSL：`是`
- 密码：使用应用专用密码

#### Outlook

- SMTP服务器：`smtp.office365.com`
- 端口：`587`
- SSL：`是`

::: tip 提示
每个邮件服务商的参数各不相同，使用前请参照各服务商的教程。
:::

### 故障排除

**无法发送邮件**

1. 检查SMTP服务器和端口是否正确
2. 确认使用的是授权码而不是登录密码
3. 检查是否启用了SMTP服务
4. 确认网络连接正常

## Server酱

Server酱支持免费推送信息到手机微信，免费账户有限制。已支持 Server酱 Turbo、Server酱³ 与 Server酱 Max（`scx-`）。

### 配置步骤

1. 访问 [Server酱官网](https://sct.ftqq.com/) 或 [Server酱 Max 文档](https://doc.max.ft07.com/)
2. 登录并获取 SendKey（支持 `SCT`、`sctp`、`scx-` 前缀）
3. 在软件中填入 SendKey

### 配置项

| 配置项  | 说明                                                                |
| ------- | ------------------------------------------------------------------- |
| SendKey | Server酱的密钥（自动识别 Turbo / Server酱³ / Server酱 Max SendKey） |

### 使用限制

免费版限制：

- 每日推送次数限制
- 推送内容长度限制

付费版可以解除限制，详见[官网](https://sct.ftqq.com/)。

### 故障排除

**无法接收通知**

1. 检查 SendKey 是否正确
2. 检查是否超过每日推送次数
3. 检查微信是否关注了公众号

## Telegram Bot

通过 Telegram Bot 发送通知到你的 Telegram。

### 配置步骤

1. **创建Bot**
   - 在 Telegram 中找到 `@BotFather`
   - 发送 `/newbot` 创建新Bot
   - 按提示设置Bot名称
   - 获取 Bot Token

2. **获取Chat ID**
   - 在 Telegram 中找到 `@userinfobot`
   - 发送任意消息
   - 获取你的 Chat ID

3. **配置软件**
   - 打开"设置" -> "通知"
   - 选择"Telegram Bot"
   - 填入 Bot Token 和 Chat ID

### 配置项

| 配置项    | 说明               | 示例                |
| --------- | ------------------ | ------------------- |
| Bot Token | Bot的访问令牌      | `123456:ABC-DEF...` |
| Chat ID   | 你的Telegram用户ID | `123456789`         |

### 使用群组

也可以将通知发送到群组：

1. 创建群组并添加Bot
2. 获取群组的Chat ID（通常以`-`开头）
3. 在软件中填入群组Chat ID

### 故障排除

**无法发送消息**

1. 检查 Bot Token 是否正确
2. 检查 Chat ID 是否正确
3. 确认已在 Telegram 中启动了Bot（发送 `/start`）
4. 确认网络可以访问 Telegram

::: tip 提示
国内网络可能需要代理才能访问 Telegram。
:::

## ntfy

[ntfy](https://ntfy.sh/) 是一个开源的推送服务，支持多平台。

### 配置步骤

1. 访问 [ntfy.sh](https://ntfy.sh/)
2. 创建一个 Topic（主题）
3. 在手机上安装 ntfy 应用
4. 订阅你的 Topic
5. 在软件中配置

### 配置项

| 配置项     | 说明             | 示例                        |
| ---------- | ---------------- | --------------------------- |
| 服务器地址 | ntfy服务器地址   | `https://ntfy.sh`           |
| Topic      | 推送主题         | `my-bililive-notifications` |
| Token      | 访问令牌（可选） | `tk_xxx`                    |

### 自建服务器

也可以自建 ntfy 服务器，参考 [官方文档](https://docs.ntfy.sh/)。

### 故障排除

**无法接收通知**

1. 检查 Topic 是否正确
2. 确认手机应用已订阅该 Topic
3. 检查服务器地址是否正确
4. 检查网络连接

## push-all-in-cloud

[push-all-in-cloud](https://github.com/CaoMeiYouRen/push-all-in-cloud) 是一个支持多种推送方式的统一推送服务。

### 功能特点

- 支持多种推送平台
- 统一管理推送配置
- 减少在客户端暴露密钥的风险
- 支持自定义推送模板

### 支持的平台

- Server酱
- Bark
- Pushplus
- WxPusher
- 钉钉
- 企业微信
- 飞书
- 等等...

### 配置步骤

1. 部署 push-all-in-cloud 服务
2. 在服务中配置推送平台
3. 获取 API 地址和密钥
4. 在软件中填入配置

### 配置项

| 配置项  | 说明                       |
| ------- | -------------------------- |
| API地址 | push-all-in-cloud的API地址 |
| 密钥    | 访问密钥                   |

### 上下文变量

使用 push-all-in-cloud 时，软件会额外发送一个 `context` 对象，方便服务端做进一步模板渲染或路由。

常见变量包括：

- `title` / `desc` / `desp`
- `event` / `eventLabel`
- `roomId` / `platform` / `username` / `liveTitle` / `liveId` / `roomUrl`
- `taskName` / `taskType` / `taskStatus` / `taskId`
- `startedAt` / `endedAt` / `durationMs`
- `filePath` / `filename`
- `mediaTitle` / `aid`
- `error` / `output`

::: tip 提示
如果你使用的是支持模板变量的自建 push-all-in-cloud 服务，可以直接读取这些变量生成更精细的通知，例如区分不同主播、房间号、任务类型等。
:::

### 故障排除

**无法推送**

1. 检查 push-all-in-cloud 服务是否正常
2. 检查 API 地址是否正确
3. 检查密钥是否正确
4. 检查在服务中配置的推送平台是否正常

## 自定义HTTP

自定义HTTP适合将通知接入自己的 Webhook、自动化服务或中转网关。

### 配置项

| 配置项   | 说明                                            |
| -------- | ----------------------------------------------- |
| 请求URL  | 支持模板变量，GET 请求会自动对变量进行 URL 编码 |
| 请求方法 | 支持 `GET`、`POST`、`PUT`                       |
| 请求体   | 支持模板变量                                    |
| 请求头   | 每行一个 `key: value`，支持模板变量             |

### 支持的模板变量

#### 基础变量

- <code v-pre>{{title}}</code>
- <code v-pre>{{desc}}</code>
- <code v-pre>{{desp}}</code>
- <code v-pre>{{event}}</code>
- <code v-pre>{{eventLabel}}</code>

#### 直播相关

- <code v-pre>{{roomId}}</code>
- <code v-pre>{{platform}}</code>
- <code v-pre>{{username}}</code>
- <code v-pre>{{liveTitle}}</code>
- <code v-pre>{{liveId}}</code>
- <code v-pre>{{roomUrl}}</code>

#### 任务相关

- <code v-pre>{{taskName}}</code>
- <code v-pre>{{taskType}}</code>
- <code v-pre>{{taskStatus}}</code>
- <code v-pre>{{taskId}}</code>
- <code v-pre>{{startedAt}}</code>
- <code v-pre>{{endedAt}}</code>
- <code v-pre>{{durationMs}}</code>
- <code v-pre>{{error}}</code>
- <code v-pre>{{output}}</code>

#### 文件/稿件相关

- <code v-pre>{{filePath}}</code>
- <code v-pre>{{filename}}</code>
- <code v-pre>{{mediaTitle}}</code>
- <code v-pre>{{aid}}</code>

::: tip 提示
为了便于与其他系统对接，以上变量同时支持驼峰和下划线两种写法，例如 <code v-pre>{{roomId}}</code> 与 <code v-pre>{{room_id}}</code> 都可以使用。
:::

### 示例

#### 1. 发送到自建 push-all-in-cloud

- 请求方法：`POST`
- 请求URL：`https://example.com/push`
- 请求体：

```json
{ "title": "[{{platform}}] {{title}}", "message": "{{desc}}" }
```

- 请求头：

```text
Authorization: Bearer your-token
Content-Type: application/json
```

#### 2. 发送到自定义 Webhook

- 请求方法：`POST`
- 请求URL：`https://example.com/webhook`
- 请求体：

```json
{
  "event": "{{event}}",
  "eventLabel": "{{eventLabel}}",
  "roomId": "{{roomId}}",
  "username": "{{username}}",
  "taskType": "{{taskType}}",
  "title": "{{title}}",
  "desc": "{{desc}}"
}
```

## 通知事件

可以为不同的事件配置是否发送通知。

## 测试通知

配置完成后，建议先发送测试通知：

1. 配置好通知方式
2. 点击"测试"按钮
3. 检查是否收到通知

## 通知频率限制

为避免骚扰，建议：

1. 不要通知所有事件
2. 只通知重要事件

## 隐私与安全

### 本地存储

所有通知配置都存储在本地，不会上传到任何服务器。

### 信息保护

请妥善保管：

- SMTP密码/授权码
- Bot Token
- API密钥
- 等敏感信息

不要分享给他人，不要截图发到公开场合。

支持 SSL/TLS 的通知方式会加密传输，保护信息安全。

## 故障排除

### 通用问题

**所有通知都无法发送**

1. 检查通知开关是否启用
2. 检查事件是否勾选
3. 查看日志获取详细错误

**通知延迟**

- 网络延迟
- 服务商限流
- 正常现象，无需担心

**通知丢失**

1. 检查是否超过服务商限制
2. 检查垃圾邮件箱（邮件通知）
3. 检查应用权限（手机应用）

### 特定平台问题

参考各平台的故障排除部分。

## 最佳实践

### 1. 选择合适的方式

- 国内用户：Server酱、邮箱
- 国外用户：Telegram Bot、ntfy

### 2. 合理配置事件

只通知你关心的事件，避免信息过载。

### 3. 测试后再使用

配置完成后先发送测试通知，确认可用。

### 4. 备份配置

导出配置时会包含通知配置

### 5. 定期检查

定期检查通知是否正常工作，避免错过重要信息。
