# Video API

视频解析和下载相关接口文档,支持多平台视频链接解析。

## 解析视频信息

解析视频链接,获取视频标题、分 P、清晰度等信息。

**接口地址:** `POST /video/parse`

**请求参数:**

| 参数名 | 类型   | 必填 | 说明     |
| ------ | ------ | ---- | -------- |
| url    | string | 是   | 视频链接 |

**支持的链接格式:**

- 斗鱼: `https://v.douyu.com/show/xxx`
- 虎牙: `https://www.huya.com/video/play/1043151558.html`
- B 站视频: `https://www.bilibili.com/video/BVxxx`
- B 站直播录像: `https://live.bilibili.com/123456`
- B 站视频或直播间短链接: `https://bili2233.cn/短码`
- 快手: `https://www.kuaishou.com/playback/xxx`

**请求示例:**

```json
{
  "url": "https://www.bilibili.com/video/BV1xx411c7mD"
}
```

**响应示例:**

```json
{
  "videoId": "BV1xx411c7mD",
  "platform": "bilibili",
  "title": "视频标题",
  "resolutions": [
    {
      "value": "highest",
      "label": "最高"
    },
    {
      "value": "80",
      "label": "1080P 高清"
    }
  ],
  "parts": [
    {
      "name": "P1",
      "partId": "123456",
      "isEditing": false,
      "subtitles": [{ "label": "中文（简体）", "value": "zh-CN" }],
      "extra": {
        "bvid": "BV1xx411c7mD"
      }
    }
  ]
}
```

**响应字段:**

| 字段名            | 类型   | 说明                                                          |
| ----------------- | ------ | ------------------------------------------------------------- |
| videoId           | string | 视频 ID                                                       |
| platform          | string | 平台标识                                                      |
| title             | string | 视频标题                                                      |
| resolutions       | array  | 可用清晰度列表                                                |
| parts             | array  | 视频分 P 列表                                                 |
| parts[].name      | string | 分 P 名称                                                     |
| parts[].partId    | string | 分 P ID                                                       |
| parts[].subtitles | array  | B 站分 P 的字幕列表。无字幕时为空数组，未登录或查询失败时省略 |
| parts[].extra     | object | 额外信息,不同平台内容不同                                     |

## 下载视频

下载指定的视频到本地。

**接口地址:** `POST /video/download`

**请求参数:**

| 参数名       | 类型    | 必填 | 说明                                                                    |
| ------------ | ------- | ---- | ----------------------------------------------------------------------- |
| id           | string  | 是   | 视频分 P ID                                                             |
| platform     | string  | 是   | 平台标识                                                                |
| savePath     | string  | 是   | 保存路径                                                                |
| filename     | string  | 是   | 文件名                                                                  |
| resolution   | string  | 否   | 清晰度,默认 "highest"                                                   |
| danmu        | string  | 否   | 弹幕格式，`none` 或 `xml`（部分平台支持）                               |
| subtitleLang | string  | 否   | B 站视频的字幕语言，取当前分 P 的 `subtitles[].value`，省略时不下载字幕 |
| override     | boolean | 否   | 是否覆盖已存在的文件                                                    |
| onlyAudio    | boolean | 否   | 是否仅下载音频(仅 B 站视频支持)                                         |
| extra        | object  | 否   | 额外参数,不同平台需要不同的 extra 字段                                  |

**不同平台的 extra 字段:**

### 斗鱼 (douyu)

```json
{
  "decodeData": "...",
  "user_name": "主播名",
  "room_id": "房间号",
  "room_title": "直播间标题",
  "live_start_time": "2024-01-01T00:00:00.000Z",
  "video_start_time": "2024-01-01T00:00:00.000Z"
}
```

### 斗鱼录播列表

**接口地址:** `POST /video/douyu/videoList`

**请求参数:**

| 参数名 | 类型   | 必填 | 说明       |
| ------ | ------ | ---- | ---------- |
| subId  | string | 是   | 视频主页ID |

```js
[
  {
    startTime: 1780108026,
    title: "单机王中王",
    timeStr: "2026/5/30 10:27:06",
    videos: [
      {
        videoId: "1LDR7Q1p35V7Jzx8",
        title: "【2026-05-30 10点场】老皮历险记：单机王中王",
      },
    ],
  },
];
```

### B 站视频 (bilibili)

登录 B 站后可下载字幕。每个分 P 的可用语言可能不同，请仅对包含目标语言的分 P 传入 `subtitleLang`。字幕保存在视频所在目录，例如 `test.mp4` 对应 `test.srt`。当 `override` 为 `false` 时，会保留已有的字幕文件。

```json
{
  "bvid": "BV1xx411c7mD"
}
```

### B 站直播录像 (bilibiliLive)

```json
{
  "liveKey": "123456",
  "startTime": 1704067200,
  "endTime": 1704070800,
  "uid": 123456789
}
```

### 快手 (kuaishou)

```json
{
  "url": "https://xxx.m3u8"
}
```

**请求示例:**

```json
{
  "id": "123456",
  "platform": "bilibili",
  "savePath": "D:/videos",
  "filename": "test.mp4",
  "resolution": "80",
  "danmu": "xml",
  "subtitleLang": "zh-CN",
  "override": false,
  "extra": {
    "bvid": "BV1xx411c7mD"
  }
}
```

**响应:** HTTP 200 表示下载任务已开始

## 视频订阅管理

管理斗鱼、虎牙直播间和 B 站系列、合集订阅，自动检测并下载新视频。

### 解析订阅信息

支持斗鱼、虎牙直播间链接和 B 站个人空间中的系列、合集链接。B 站链接需保留 `type` 参数。

| 类型     | 平台标识          | 示例链接                                                          |
| -------- | ----------------- | ----------------------------------------------------------------- |
| B 站系列 | `bilibili_series` | `https://space.bilibili.com/1891335475/lists/5157111?type=series` |
| B 站合集 | `bilibili_season` | `https://space.bilibili.com/2132180406/lists/576913?type=season`  |

**接口地址:** `POST /video/sub/parse`

**请求参数:**

| 参数名 | 类型   | 必填 | 说明                   |
| ------ | ------ | ---- | ---------------------- |
| url    | string | 是   | 直播间、系列或合集链接 |

**请求示例:**

```json
{
  "url": "https://www.douyu.com/93589"
}
```

**返回示例:**

```json
{
  "name": "异灵术老师",
  "subId": "3z97Jx5eydkY", // 用于查询视频列表的id
  "platform": "douyu",
  "enable": true,
  "roomId": "93589",
  "options": {
    "danma": true,
    "sendWebhook": false,
    "quality": "highest"
  }
}
```

B 站系列和合集的解析结果中，`name` 会在原名后附加 UP 主昵称，例如“合集·翻唱（明前奶绿）”。解析时无法获取昵称则使用 UID。后续检查不会修改订阅名称。`roomId` 为 UP 主 UID，`subId` 为系列或合集 ID。可将解析结果直接提交到添加订阅接口。

```json
{
  "name": "直播回放（小松绿Viridis）",
  "platform": "bilibili_series",
  "roomId": "1891335475",
  "subId": "5157111",
  "enable": true,
  "options": { "danma": false, "sendWebhook": false, "quality": "highest" }
}
```

### 添加订阅

添加订阅后立即在后台检查一次，即使关闭自动监听也会执行。首次成功检查只记录斗鱼、虎牙的最新录播或 B 站系列、合集第一页的投稿，无需设置下载目录，也不会下载文件。若检查失败，下次检查会重试建立基线。此后的自动或手动检查只下载新发现的视频。

B 站系列和合集每次只检查第一页（最多 30 条），按 BV 号去重，新增投稿的每个分 P 单独保存。清晰度可选 `highest` 或 B 站清晰度编号字符串（如 `"80"`），开启 `danma` 可同时下载 XML 弹幕。

登录 B 站后，可在添加或更新系列、合集订阅时设置 `options.subtitleLang`。字幕与视频保存在同一目录，文件名相同，扩展名为 `.srt`。省略该选项时不下载字幕。

- `"auto"` 会为每个分 P 优先选择中文字幕，其次选择 AI 中文字幕，最后选择第一条可用字幕。
- 指定语言代码（如 `"zh-CN"`、`"ai-zh"`、`"en"`）时，只下载匹配该代码的字幕。
- 未登录、获取不到字幕列表或没有匹配语言时，仍会下载视频。首次建立基线时不查询或下载字幕。

**接口地址:** `POST /video/sub/add`

**请求参数:**

| 参数名   | 类型    | 必填 | 说明                                                    |
| -------- | ------- | ---- | ------------------------------------------------------- |
| name     | string  | 是   | 订阅名称                                                |
| platform | string  | 是   | `douyu`、`huya`、`bilibili_series` 或 `bilibili_season` |
| subId    | string  | 是   | 平台订阅标识                                            |
| roomId   | string  | 是   | 直播间 ID 或 B 站 UP 主 UID                             |
| enable   | boolean | 是   | 是否自动监听                                            |
| options  | object  | 是   | 解析结果中的下载选项                                    |

**请求示例:**

```json
{
  "name": "我的订阅",
  "platform": "douyu",
  "subId": "3z97Jx5eydkY",
  "roomId": "93589",
  "enable": true,
  "options": { "danma": true, "sendWebhook": false, "quality": "highest" }
}
```

### 删除订阅

删除指定的视频订阅。

**接口地址:** `POST /video/sub/remove`

**请求参数:**

| 参数名 | 类型   | 必填 | 说明    |
| ------ | ------ | ---- | ------- |
| id     | number | 是   | 订阅 ID |

**请求示例:**

```json
{
  "id": 1
}
```

### 更新订阅

更新订阅信息。

**接口地址:** `POST /video/sub/update`

**请求参数:**

| 参数名   | 类型   | 必填 | 说明     |
| -------- | ------ | ---- | -------- |
| id       | number | 是   | 订阅 ID  |
| name     | string | 是   | 订阅名称 |
| platform | string | 是   | 平台标识 |
| subId    | string | 是   | 订阅标识 |

**请求示例:**

```json
{
  "id": 1,
  "name": "更新后的名称",
  "platform": "douyu",
  "subId": "3z97Jx5eydkY",
  "roomId": "93589",
  "enable": true,
  "options": { "danma": true, "sendWebhook": false, "quality": "highest" }
}
```

### 获取订阅列表

获取所有视频订阅。

**接口地址:** `GET /video/sub/list`

**请求参数:** 无

**响应示例:**

```json
[
  {
    "id": 1,
    "name": "我的订阅",
    "platform": "douyu",
    "subId": "3z97Jx5eydkY",
    "roomId": "93589",
    "enable": true,
    "lastRunTime": 0,
    "options": { "danma": true, "sendWebhook": false, "quality": "highest" }
  }
]
```

### 检查订阅更新

检查指定订阅是否有新视频。

**接口地址:** `POST /video/sub/check`

**请求参数:**

| 参数名 | 类型   | 必填 | 说明    |
| ------ | ------ | ---- | ------- |
| id     | number | 是   | 订阅 ID |

**请求示例:**

```json
{
  "id": 1
}
```

### 获取扫描状态

**接口地址:** `GET /video/sub/status`

返回全局扫描状态（是否运行、上次扫描、下次预计扫描、间隔、订阅数量），以及每项订阅的最近检查结果、错误、已记录录播数量和最近录播 ID。时间戳单位为毫秒；`lastResult` 为 `success`、`error` 或 `null`。已记录数量不代表下载成功数量。

### 立即扫描全部

**接口地址:** `POST /video/sub/checkAll`

无需请求参数，仅检查已开启自动监听的订阅。接口立即返回 `{ "started": true }`；扫描已在运行时返回 `{ "started": false }`。通过扫描状态接口查看进度和各项结果。
