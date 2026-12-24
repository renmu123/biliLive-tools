# 1.19.7

- 优化移除B站`getStatusInfoByUIDs`接口

# 1.19.6

- 录制：B站录制获取主播名增加额外fallback

# 1.19.5

- 录制：修复B站礼物弹幕无法保存的bug [#593](https://github.com/renmu123/biliLive-tools/issues/593)

# 1.19.3

- 兼容 `SEND_GIFT_V2` 礼物类型

# 1.19.0

- 支持标题变更分段

# 1.18.1

- 修复弹幕重试次数错误

# 1.18.0

- 识别 B 站不可录制的特殊直播及添加相关通知 [#485](https://github.com/renmu123/biliLive-tools/pull/485/)
- 关闭弹幕库默认重试，业务层面实现重试

# 1.17.0

- 增加时间线的相关事件处理
- 优化流请求

# 1.16.1

- 不开启“弹幕录制”选项时也可以使用“禁止标题关键词”功能

# 1.16.0

- 优化重复文件的生成逻辑，避免覆盖
- 优化某些情况下获取不到标题时使用第一个标题参数

# 1.15.0

- 分区参数支持

# 1.13.0

- 支持 `customHost` 参数来自定义直播流

# 1.12.0

- `fmp4`流优先于`ts`流
- `避免hls自动分段` 选项不再对`fmp4`流生效
- 禁止标题关键词支持正则 [#307](https://github.com/renmu123/biliLive-tools/pull/307)

# 1.11.0

- 录播姬引擎切割支持

# 1.10.0

- 支持 `15000` 画质
- 修复 `qualityRetry` 修改后不会生效的bug
- 修复：录播姬引擎分段时间不支持浮点数
- segment 参数如果以"B","KB","MB","GB"结尾，会使用文件大小分段

# 1.9.0

- `recordHandle` 新增参数 `recorderType`
- 优化ffmpeg默认参数，fmp4使用m4s后缀 [#224](https://github.com/renmu123/biliLive-tools/pull/224)
- 支持 `25000` 原画真彩画质

# 1.8.0

- 新增`debugLevel`参数，支持`none`、`basic`、`verbose`
- 触发标题黑名单设定额外状态
- 录播姬引擎支持

# 1.7.1

- 修复检查错误状态不会被重置的bug

# 1.7.0

- 增加检查错误状态值

# 1.6.0

- 支持 `recorderType` 参数用于配置底层录制器，支持`auto | ffmpeg | mesio`
- 修复 `videoFormat=auto` 时某些情况下格式的判断
- 修复上船的礼物价格错误

# 1.5.1

- `resolveChannelInfoFromURL` 新增返回参数：`avatar`
- 弹幕录制切换回原项目`blive-message-listener`

# 1.5.0

- 修复部分服务端礼物弹幕时间戳错误的bug
- 支持 `useServerTimestamp` 控制弹幕是否使用服务端时间戳

# 1.4.1

- 修复无法获取弹幕的bug

# 1.4.0

- 支持 `onlyAudio` 参数来只录制音频

# 1.3.0

- 支持标题关键词来不进行录制
- 修改默认画质匹配逻辑以处理hevc真原画
- 分P时获取更加准确的标题以及封面信息
- 优化弹幕时间使用服务端时间

# 1.2.0

1. 支持 `videoFormat`参数: "auto", "ts", "mkv"
2. 弹幕默认重试次数修改为10

# 1.1.0

## 优化

1. 优化 http_hls 流优化非法流的判定
2. ts流比fmp4优先级更高
3. 弹幕服务器增加重试
4. `qualityRetry` 支持 -1 参数

## Bug fix

1. 修复hls代理未生效

# 1.0.1

## Bug fix

1. 修复缺少依赖的bug
