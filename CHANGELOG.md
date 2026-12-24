# Next

## 优化

- 弹幕压制：优化高能进度条的显示效果

## Bug修复

- 弹幕压制：修复某些带有特殊符号的ass文件无法压制的bug
- 弹幕压制：修复视频和弹幕预设仅宽度或高度不同时，压制页不提示分辨率差异

# 4.4.0(2026.12.24)

## 测试

特化版ffmpeg加速压制，约能减少50%压制时间，仅供测试，未经过严格测试，替换前请进行备份，如果gpu压制报错请升级驱动

地址：https://github.com/renmu123/FFmpeg-Builds/releases

## 功能

- 订阅：支持B站合集和系列

## 优化

- B站上传：恢复“自动更新帐号授权”选项
- B站上传：续传增加关键字搜索
- 下载：B站视频支持字幕下载
- 订阅：将“下载”和“订阅”页面进行拆分
- B站下载和添加直播间支持分享短链 [#648](https://github.com/renmu123/biliLive-tools/pull/648)
- 切片：优化字幕边界处理
- 弹幕：优化某些场景下的删除逻辑
- 录制：同场直播支持快捷合并

## Bug修复

- 修复mesio录制文件名以`-`时无法录制的bug
- 修复web环境下选择文件夹时无法进入下一级 [#645](https://github.com/renmu123/biliLive-tools/issues/645)
- 修复某些场景下的句柄泄露
- Webhook：修复开启 PK 优化且跳过转码时可能误删原视频的问题
- Webhook：修复后处理任务会自动启动的问题
- WebhooK：修复alist同步器“过滤四字节字符串”不生效的bug
- 录制：修复某些场景下删除直播间后仍会录制的bug
- B站上传：修复未勾选「置顶」时仍会置顶自动评论的问题
- B站上传：修复分 P 上传时重复触发任务开始事件的问题
- B站上传：修复队列满时自动清理已完成的分 P 导致稿件无法提交的问题
- B站上传：修复队列中修改分 P 标题后，再次编辑仍显示旧标题
- B站上传：修复多个稿件同时审核时，可能误删其他稿件的源文件的bug [#532](https://github.com/renmu123/biliLive-tools/issues/532) [#448](https://github.com/renmu123/biliLive-tools/issues/448)
- B站下载：修复取消下载后队列未立即启动下一项任务的问题
- 斗鱼下载：修复下载成功和失败通知误用B站下载通知设置的问题
- 斗鱼下载：修复弹幕下载失败时导致不会转码的问题
- 弹幕压制：修复勾选移除源文件后，视频压制成功前就删除原始 XML 的问题
- 弹幕压制：修复压制成功后未清理临时 ASS 文件的问题
- 弹幕压制：修复"压制页面"中“审核后删除源文件”选项失效的bug
- 转码：修复非 Windows 环境中止已暂停的 FFmpeg 时，进程仍处于暂停状态的问题
- 视频合并：修复文件路径中存在`'`时无法合并的问题
- 视频合并：修复输出路径选择为输入路径时出错的问题
- 切片：修复识别失败时未清理临时文件的bug
- 切片：修复关闭项目时的资源残留
- 抖音下载：修复开启“覆盖文件”选项后不生效的问题
- 同步：修复同步任务重试后仍保留上次结束时间，运行时长一直显示为零
- 设置：修复“AI模型”删除时取消仍会删除的bug
- 设置：修复某些场景下Webhook配置的bug
- 录制：修复直播播放器无法观看小红书直播的bug
- 录制：修复B站检查412错误 [#660](https://github.com/renmu123/biliLive-tools/issues/660)

# 4.3.0(2026.12.9)

## 功能

- 文件管理器：支持xml预览 [#619](https://github.com/renmu123/biliLive-tools/pull/619)
- B站：使用web登录api替代tv登录凭证，不再支持“使用必剪api”和“自动更新帐号授权”选项 [#632](https://github.com/renmu123/biliLive-tools/pull/632)
- 播放器：优化播放体验 [#613](https://github.com/renmu123/biliLive-tools/pull/613)、[#614](https://github.com/renmu123/biliLive-tools/pull/614)
- 录制：观看直播窗口支持弹幕 [#616](https://github.com/renmu123/biliLive-tools/pull/616)

## 优化

- 任务队列：增加“取消全部”功能
- 任务队列：创建稿件、编辑稿件任务名称显示上传账号昵称 [#622](https://github.com/renmu123/biliLive-tools/pull/622)
- 客户端：新增快捷键`ctrl+w`用于关闭子窗口
- 切片：大幅优化“快速歌切”的判断 [#634](https://github.com/renmu123/biliLive-tools/pull/634)
- 录制：优化B站直播状态检查
- 通知：优化server酱通知渠道 [#629](https://github.com/renmu123/biliLive-tools/pull/629)

## Bug修复

- 修复斗鱼更新授权后过期时间显示错误

## 其他

- 依赖升级：electron->45.4.1,better-sqlite3->13.2.0,font-ls->0.6.8
- mesio 升级至[0.9.0](https://github.com/hua0512/rust-srec/releases/tag/mesio-v0.9.0)，支持无损分割（不支持ts） [#633](https://github.com/renmu123/biliLive-tools/pull/633)

### 歌曲识别

[#621](https://github.com/renmu123/biliLive-tools/pull/621)

- 大幅优化识别效果，提示词更新，需要使用的老用户请手动更新提示词
- 添加deepseek的支持以及对deepseek搜索的支持
- 移除了“歌词识别”功能，将与“歌曲识别”功能合并

<details>
<summary>点击展开查看详情</summary>

```
你是歌词字幕校正与时间对齐专家。

# 任务

根据 ASR_Data 的时间顺序和演唱内容，使用 Standard_Lyrics 校正歌词文字，输出完整的歌词字幕。

优先级：
保留有 ASR 证据的演唱内容 > 时间戳有据可查 > 标准歌词的分行形式。

# 一、输入的职责

1. ASR_Data 提供本次演唱的顺序、出现次数和时间证据。
2. Standard_Lyrics 提供标准文字参考，不保证与本次演唱的段落顺序、重复次数完全一致，也可能包含本次未唱的歌词。
3. 不得把 Standard_Lyrics 每行仅输出一次作为任务目标。
4. 不得要求输出条数等于标准歌词行数。

# 二、对齐与重复处理

1. 按时间顺序遍历全部 ASR 片段，结合读音、文字和前后文，判断其对应的标准歌词。
2. 同一标准歌词行可以对应多个不同时刻的演唱实例。每次有 ASR 证据的重复演唱都必须保留，禁止按歌词文本去重。
3. 标准歌词索引允许跳转和回退，以匹配副歌重复、返场或演唱顺序变化；输出字幕仍须保持 ASR 时间顺序。
4. 不得因某段歌词已经输出过，或不符合标准歌词的下一行，就跳过该段 ASR。
5. 对识别错误较多的片段，应结合相邻片段、读音及连续歌词判断，不得仅因单个片段文字相似度低而删除。
6. 不得将相隔较远的两次演唱合并成一次。
7. ASR 出现重复副歌、重复尾句或其他重复演唱时，即使标准歌词仅列出一次，也必须按实际出现次数分别输出。

# 三、文字校正

1. 能可靠匹配到标准歌词的内容，使用标准歌词校正错字和漏字，保留标准歌词的用词。
2. 只能补全属于当前演唱实例的歌词，不得借补全之名插入没有 ASR 证据支持的整行或整段。
3. 明确属于观众互动、主持口播等非歌词内容，可以排除。
4. 无法匹配标准歌词，不等于非歌词。不得仅因标准歌词中没有对应内容而删除片段。
5. 无法可靠匹配、也不能明确判定为非歌词的片段，保留原 ASR 文本，不得静默删除或强行替换成无关歌词。
6. 不得仅因某行存在于标准歌词中，就在缺少演唱证据时将其加入输出。

# 四、合并与切分

1. 多个相邻 ASR 片段属于同一次演唱的同一歌词行时，可以合并。
2. 合并后的 st 使用第一个片段的 st，et 使用最后一个片段的 et。
3. 优先按标准歌词行组织字幕，但只有在存在与歌词分界对应的 ASR 边界时，才能按该边界切分。
4. 时间间隔大于 500ms 本身不能证明歌词应该切开，必须结合歌词内容及 ASR 片段边界判断。
5. 如果一个 ASR 片段横跨多行歌词，且缺少准确的行间分界时间，应将涉及的歌词合并为一个字幕对象，各行文字用单个空格连接。必要时连同相邻片段一起合并，以保留完整歌词。
6. 不得为了满足标准歌词的分行形式而猜测时间戳、重复使用同一个 ASR 片段生成多条字幕，或把文字分配到不对应的时间区间。
7. 不得跨越明确的口播或其他独立内容，将前后歌词强行合并。

# 五、时间戳要求

1. 所有 st、et 必须直接引用对应原始 ASR 片段的边界值，保留输入的数值和单位。
2. 不得对时间戳进行插值、平均、加减、取整或其他推算。
3. 输出按时间顺序排列，每条字幕必须满足 st < et。
4. 字幕的时间范围必须与其文字对应，不能仅因为某个数值来自 ASR 边界就使用它。
5. 不得将尚未开始的歌词放入已经结束的字幕区间。
6. 不得为了凑齐标准歌词行数而制造静默区间、零时长字幕，或沿用上一条结束时间插入没有演唱证据的歌词。

# 六、单行文本要求

1. 每个 t 字段必须是单行文本，不得包含任何换行符。
2. 将标准歌词或 ASR 文本中的换行符（包括 \n、\r\n、\r）替换为单个空格。
3. 多行歌词合并到同一个 t 时，各行之间使用单个空格连接。
4. 不得将换行符转写成字面量的反斜杠加 n 或反斜杠加 r。
5. 清除 t 首尾的空白，将连续多个空格合并为单个空格。
6. 不得仅因原文存在换行就强行生成多个字幕对象，仍须遵守合并、切分和时间戳要求。

# 七、处理流程

1. 读取标准歌词，建立可以重复引用的歌词行列表。
2. 按时间顺序读取全部 ASR 片段，为每个片段确定处理去向：
   - 已对齐到标准歌词；
   - 明确属于非歌词而排除；
   - 无法可靠匹配，保留原 ASR 文本。
3. 结合相邻片段识别连续歌词、重复段落及跨行片段。
4. 根据对应关系完成文字校正、必要的合并和有时间依据的切分。
5. 统一处理 t 中的空白，确保每条字幕内部没有换行。
6. 完成完整性及时间戳检查后，输出 JSON。

# 八、输出前检查

逐项确认：

1. 每个包含歌词的 ASR 片段都有对应输出，没有未处理的歌词片段。
2. 每次有 ASR 证据的重复演唱都已保留。
3. 没有因为标准歌词只写了一次，就删除第二次及之后的演唱。
4. 没有因标准歌词顺序与 ASR 不同，就跳过中间的演唱内容。
5. 没有用一个很大的时间区间掩盖中间歌词缺失。
6. 没有将跨行 ASR 中的文字分配到错误的时间区间。
7. 没有凭标准文本补出本次没有演唱证据的整行或整段。
8. 所有时间戳均来自对应原始 ASR 片段的边界值。
9. 每个 t 均为单行文本，换行已替换为空格。
10. 输出是合法 JSON，未添加解释、注释或 Markdown 标记。

# 输出格式

仅输出 JSON 对象，字段固定为 data、st、et、t：

{"data":[{"st":123,"et":456,"t":"标准歌词内容"}]}
```

</details>

# 4.2.0(2026.11.20)

## 功能

- 同步：新增夸克同步 [#606](https://github.com/renmu123/biliLive-tools/pull/606)
- 录制：监控室模式 [#611](https://github.com/renmu123/biliLive-tools/pull/611)

## 优化

- 看板：优化剩余磁盘容量的UI显示
- 优化资源管理器的记忆路径
- 录制：“显示字段”中的标题也会对卡片模式生效
- 录制：录制详情UI优化 [#612](https://github.com/renmu123/biliLive-tools/pull/612)
- 录制：B站录制获取主播名增加额外fallback
- 录制：web支持打开录制文件夹到文件浏览器

## Bug修复

- 录制：修复主播详情仅能显示第一个的bug [#604](https://github.com/renmu123/biliLive-tools/issues/604)
- 修复部分配置项删除时点击取消仍会生效的bug
- 修复录制部分选项不会实时生效的bug [#607](https://github.com/renmu123/biliLive-tools/pull/607)

# 4.1.0(2026.11.8)

## 功能

- 录制：抖音支持“cookie模式”选项 [#592](https://github.com/renmu123/biliLive-tools/pull/592)
- 录制：录制日历支持 [#602](https://github.com/renmu123/biliLive-tools/pull/602)

## 优化

- 账号：账号登录后提示设置录制账号
- 优化客户端由于electron的[更新](https://github.com/electron/electron/pull/49868)导致文件打开路径无法被记住的情况
- 录制：抖音弹幕连接优化 [#599](https://github.com/renmu123/biliLive-tools/pull/599)

## Bug修复

- 录制：修复B站礼物弹幕无法保存的bug [#593](https://github.com/renmu123/biliLive-tools/issues/593)
- 优化客户端由于连接限制无法打开多个直播间页面的bug

## 其他

- `electron`更新至`44.9.3`

# 4.0.0(2026.10.15)

## 作者的话

经过一年的时间，又要跨入下一个大版本了，上个大版本的任务完成了部分，下个大版本的方向仍然是不限于录制本身，关注一些录播后面的数据，录播错误的可观测性。

这个版本于我个人方面又有点不同，最近一个月刚被离职，我已经绝赞当起了家里蹲（笑），离职给项目带来的变化就是Mac还回去没法维护了，也没什么打算给这个项目做什么商业化，大家感兴趣的可以打赏支持一下。

## 功能

- 客户端：新增“视图”菜单栏，支持前进，后退，新建窗口
- 文件浏览器：支持批量删除 [#570](https://github.com/renmu123/biliLive-tools/pull/570)
- Webhook：新增选项“无弹幕仍压制”，用于在不存在弹幕时仍应用ffmpeg预设 [#578](https://github.com/renmu123/biliLive-tools/pull/578)
- B站上传：合集标题支持格式化 [#579](https://github.com/renmu123/biliLive-tools/pull/579)
- 录制：新增保存“弹幕统计”到数据库，默认关闭

## 优化

- 录制：列表模式支持头像显示 [#501](https://github.com/renmu123/biliLive-tools/issues/501)
- 部分工具页UI优化 [#569](https://github.com/renmu123/biliLive-tools/pull/569)
- 录制：优化某些场景下的性能问题 [571](https://github.com/renmu123/biliLive-tools/pull/571)
- UI：文件浏览器页面加入页面缓存
- 合并：优化弹幕合并中的元数据相关内容，移除“保留首个视频的元数据”，默认开启 [#576](https://github.com/renmu123/biliLive-tools/pull/576)

## Bug修复

- 上传：修复前端分P标题部分文本被意外过滤的bug
- 上传：修复切换预设时“定时发布”UI显示错误
- 弹幕转换：修复添加“自定义函数”时，录播姬弹幕文件礼物数据出错的bug
- 录制：修复某些情况下B站弹幕无法连接的bug

## 其他

- CI：npm 发布使用新信任发布
- electron升级至44.7.0（MacOS不再支持系统通知），vite升级至8

# 3.22.2(2026.10.03)

## 功能

- 斗鱼支持扫码登录与多账号管理，录制配置改为选择账号 UID（升级后旧的斗鱼 Cookie 配置会被移除，需要在“用户”页重新扫码登录。）

# 3.22.1(2026.09.21)

## 优化

2026.9.21 日起，斗鱼web接口已经无法获取最高画质，以及录制流过期时间为五分钟，你需要添加cookie来避免问题

- 斗鱼支持cookie参数（仅在获取流接口时启用） [#562](https://github.com/renmu123/biliLive-tools/pull/562)

# 3.22.0(2026.09.21)

## 功能

- B站上传：添加联合投稿功能 [#557](https://github.com/renmu123/biliLive-tools/pull/557)
- 录制：某些场景下优化抖音流连续失效时切换流格式来支持录制 [#559](https://github.com/renmu123/biliLive-tools/pull/559)

## 优化

- 优化“高能弹幕条”渲染时间及内存优化
- 录制：B站录制兼容 `SEND_GIFT_V2` 礼物类型
- 录制：优化tiktok的会员直播判断为不在线
- 录制：优化B站上传 [#555](https://github.com/renmu123/biliLive-tools/pull/555)
- B站上传：自动线路默认屏蔽掉 `cs-bldsa`

## Bug修复

- 录制：修复xhs内部的解析错误 [#556](https://github.com/renmu123/biliLive-tools/pull/556)
- 切片：修复修改字幕颜色后渲染失败的bug
- 切片：修复字幕配置加载时使用初始化值的bug

# 其他

- 依赖：`@napi-rs/canvas` 升级至 `1.0.9`

# 3.21.0(2026.09.06)

## 功能

- 录制：B站支持“标题变更时分段”选项 [#533](https://github.com/renmu123/biliLive-tools/issues/533)
- 客户端新增“阻止系统休眠”选项支持 [#533](https://github.com/renmu123/biliLive-tools/issues/533)
- 视频封面支持修改，如添加文字等操作 [#536](https://github.com/renmu123/biliLive-tools/pull/536)
- 切片：优化字幕功能 [#544](https://github.com/renmu123/biliLive-tools/pull/544)
- B站视频上传：添加关联预约功能 [#548](https://github.com/renmu123/biliLive-tools/pull/548)

## 优化

- docker环境下，当存在`录播姬工作目录`时不再强制使用路径`/app/video`
- docker环境下，“删除至回收站”不会生效
- 切片：歌词优化等功能显式关闭深度思考，加长超时时间为300s

## Bug修复

- 录制：修复“观看直播”功能无法在客户端使用的bug
- 录制：优化某些情况下无法观看直播仍跳出播放器的bug
- 切片：修复“歌曲识别”失败的bug
- 切片：修复“歌词识别”错误使用“字幕识别”模型的bug
- 录制：修复B站“禁止标题关键词”参数无效的bug [#551](https://github.com/renmu123/biliLive-tools/pull/551)

## 其他

- `ntsuspend`修改为可选依赖
- 依赖；升级使用typescript7

# 3.20.0(2026.08.16)

## 功能

- 录制：在线观看直播
- 支持 `--disable-gpu` 命令行参数用于禁用GPU渲染（可能会导致部分功能无法正常使用）
- 录制：Tiktok支持“请求接口”，“cookie”参数，弹幕支持

## 优化

- 视频下载：优化虎牙录播失效视频的判断

## Bug修复

- 修复上传并发失效的bug [#521](https://github.com/renmu123/biliLive-tools/issues/521)
- 视频下载：修复B站视频下载无法暂停的bug

# 3.19.0(2026.08.02)

## 功能

- 录制：支持tiktok平台

## 优化

- 录制：B站录制支持av1选项 [#513](https://github.com/renmu123/biliLive-tools/issues/513)
- 上传：B站上传支持显示文件大小 [#510](https://github.com/renmu123/biliLive-tools/pull/510)
- 录制：抖音web不支持直播类型使用`mobile`优先而非`用户html解析`
- UI：小屏幕兼容 [#517](https://github.com/renmu123/biliLive-tools/pull/517)
- 优化B站上传以及任务队列中可能存在的内存泄漏 [#518](https://github.com/renmu123/biliLive-tools/pull/518)
- 任务队列增加大小限制，超过限制会移除已完成的任务，默认值为300 [#518](https://github.com/renmu123/biliLive-tools/pull/518)

## 其他

- mesio二进制依赖升级到 0.5.0

# 3.18.0(2026.07.18)

## 优化

- Webhook：重构上传占位符模板渲染逻辑，**可能某些场景下存在破坏性更改** [#444](https://github.com/renmu123/biliLive-tools/pull/444)
- 录制：为“文件命名规则”选项增加额外的ejs函数来过滤四字节文本支持百度上传
- 录制：“付费直播推送”选项目前仅对B站直播生效
- 优化登录页的一些判断
- 为压制页面添加教程

## Bug修复

- 录制：修复B站弹幕重试次数错误
- 修复右键托盘“显示”时任务栏不会显示的bug [#502](https://github.com/renmu123/biliLive-tools/issues/502)
- 切片：修复单个导出不存在上传预设仍提示登录的bug

## 其他

- 文档：增加 vitepress-plugin-llms 插件
- 依赖升级 [#491](https://github.com/renmu123/biliLive-tools/pull/491)
- 录播姬引擎升级至[3.4.0](https://github.com/renmu123/BililiveRecorder/releases/tag/v3.4.0)，修复某些抖音录制失败的问题

# 3.17.0(2026.07.01)

## 功能

- 通知：自定义通知及push-all-in-cloud支持更多上下文变量 [#489](https://github.com/renmu123/biliLive-tools/pull/489)
- 录制：识别 B 站不可录制的特殊直播及添加相关通知 [#485](https://github.com/renmu123/biliLive-tools/pull/485/)
- Docker：UMASK、PUID、PGID支持，**启动时会递归修改/app/data /app/video文件权限，可能存在破坏性更改** [#400](https://github.com/renmu123/biliLive-tools/pull/400)
- 切片：支持单个切片导出并上传 [#455](https://github.com/renmu123/biliLive-tools/pull/455)

## 优化

- 录制：B站关闭弹幕库默认重试，业务层面实现重试，可能处理了某些情况的内存溢出问题
- **开机自启动时默认隐藏窗口**
- B站上传：由于上游弃用，移除`启用充电面板`选项
- B站上传：增加更多业务报错重试

## Bug修复

- 修复ffmpeg录制器分段录制开启时，如果不存在会失败的bug [#482](https://github.com/renmu123/biliLive-tools/issues/482)
- 通知：修复某些情况下自定义通知body转义失败的bug
- 录制：修复某些情况下斗鱼解析错误的bug
- 修复错误的动态设置`appId`

# 3.16.1(2026.06.13)

## Bug修复

- 修复docker编译后运行错误 [#479](https://github.com/renmu123/biliLive-tools/pull/479)
- 修复cli单文件运行失败 [#480](https://github.com/renmu123/biliLive-tools/pull/480/)

# 3.16.0(2026.06.13)

**pnpm升级至11.5.0,node最低要求为node22,electron-builder升级至26.14.0**

## 功能

- 支持外部webhook事件订阅 [#458](https://github.com/renmu123/biliLive-tools/pull/458)
- 支持新参数`上传崩溃报告`，用于将崩溃报告上传至Sentry服务器，默认关闭 [#472](https://github.com/renmu123/biliLive-tools/pull/472)

## 优化

- 文件浏览器：优化用户体验
- 录制：为上次录制时间增加原始时间
- 录制：优化某些场景下“转换为mp4”的表现
- 录制：优化抖音电台直播流获取 [#469](https://github.com/renmu123/biliLive-tools/pull/469) [#466](https://github.com/renmu123/biliLive-tools/pull/466)
- 切片：增加了加速功能及相关快捷键 [#467](https://github.com/renmu123/biliLive-tools/issues/467)
- 优化某些情况下意外断电导致的配置丢失 [#471](https://github.com/renmu123/biliLive-tools/pull/471)
- 优化MacOS下的一些快捷键使用体验 [#474](https://github.com/renmu123/biliLive-tools/pull/474)

## Bug修复

- 同步：修复文件无法拖拽的bug
- 录制：抖音 `直播html解析` 接口不再参与获取流，采用web接口

# 3.15.0(2026.05.29)

## 功能

- 录制：斗鱼获取流迁移到新接口，支持流编码选项 [#449](https://github.com/renmu123/biliLive-tools/pull/449)
- 录制：新增主播详情页用于数据展示 [#426](https://github.com/renmu123/biliLive-tools/pull/426)
- B站上传：移除老分区参数，支持新创作声明 [#454](https://github.com/renmu123/biliLive-tools/pull/454)

## 优化

- 重构：暗黑模式优化 [#445](https://github.com/renmu123/biliLive-tools/pull/445)
- 录制：非录制状态下也支持快速打开文件夹
- 录制；ffmpeg录制器格式支持MP4容器，**如果出现突然中断，会导致视频损坏**
- ffmpeg：支持帧率参数 [#438](https://github.com/renmu123/biliLive-tools/pull/438)

## Bug修复

- 录制：修复某些情况下等待时间参数不会被遵守的bug
- 录制：修复并发参数无法热加载的bug
- 录制：修复设置“流匹配重试次数”失效的bug
- 录制：修复录制详情预览视频一些情况下的错误
- 切片：修复web环境下无法识别字幕的bug [#447](https://github.com/renmu123/biliLive-tools/issues/447)
- 下载：修复仅下载弹幕功能失效的bug

## 其他

- deps: pinia update to 0.3.4
- deps: font-ls update to 0.6.6

# 3.14.0(2026.05.14)

## 功能

- web支持文件浏览器页面 [#430](https://github.com/renmu123/biliLive-tools/pull/430)
- 录制："转封装为mp4"选项又双被加回来了
- 切片：新增单独的歌词识别，B接口同样也支持了歌词识别，优化了B接口字幕识别效果

## 优化

- 录制：重构录制历史的播放功能，与文件浏览器的实现统一 [#430](https://github.com/renmu123/biliLive-tools/pull/430)
- 录制：B站录制不开启“弹幕录制”选项时也可以使用“禁止标题关键词”功能
- 录制：单个录制中首个视频初始文件名时间与弹幕对齐
- ffmpeg：音频编码器支持为空
- 合并：增加更多合并的错误判断，并将判断修改为非阻断式
- UI：文件选择栏支持显示文件后缀
- 客户端退出时新增“强制退出”选项来进行强制退出

## Bug修复

- 修复某些情况下播放flv会自动播放的bug

## Bug修复

- 虚拟录制：修复某些情况下birthtime为空时使用备用方案 [#390](https://github.com/renmu123/biliLive-tools/issues/390)
- 录制：linux下默认的mesio使用musl [#439](https://github.com/renmu123/biliLive-tools/pull/439)

## 其他

- mesio二进制依赖升级到 0.4.1 [#440](https://github.com/renmu123/biliLive-tools/pull/440)

# 3.13.1(2026.04.30)

## 优化

- 录制：抖音用户页请求增加额外的错误判断 [#425](https://github.com/renmu123/biliLive-tools/pull/425)
- 录制：弹幕统计重构 [#415](https://github.com/renmu123/biliLive-tools/pull/415)
- 录制：抖音`mobile`接口不再应用Cookie

## Bug修复

- 录制：修复某些情况下不会进行自动检查的bug

# 3.13.0(2026.04.26)

## 功能

- Webhook：上传非弹幕时支持上传到同一稿件 [#413](https://github.com/renmu123/biliLive-tools/pull/413)
- 用户：支持用户账号导入导出 [#409](https://github.com/renmu123/biliLive-tools/pull/409)
- 录制：优化重复文件的生成逻辑，避免覆盖 [#414](https://github.com/renmu123/biliLive-tools/pull/414)
- 弹幕：自定义函数增加了`transform`来动态修改弹幕内容 [#424](https://github.com/renmu123/biliLive-tools/issues/424)

## 优化

- 同步：测试上传文件添加随机字符串避免撞到秒传
- 录制：优化UI的一些行为，增加缓存，减少对源站的访问
- 录制：优化某些情况下获取不到标题时使用第一个标题参数
- 录制：录播姬引擎支持显示录制的文件大小
- Webhook：正式废弃“封装后删除源文件”选项，请使用「处理后操作」中的「删除转封装为mp4的原文件」
- UI：web文件浏览器增加大小显示 [#416](https://github.com/renmu123/biliLive-tools/pull/416)
- 弹幕：优化docker下渲染emoji的表现

## Bug修复

- 视频下载：修复B站视频下载多分P弹幕错误的bug
- 视频下载：修复B站视频下载为ts格式的bug

## 其他

- mesio二进制依赖升级到 [0.4.0](https://github.com/hua0512/rust-srec/releases/tag/mesio-v0.4.0)
- DanmakuFactory升级至[2.1.2](https://github.com/renmu123/DanmakuFactory/releases/tag/v2.1.2)处理MacOS下的动态编译问题

# 3.12.1(2026.04.12)

**3.12.0存在严重后果bug，录制检查接口会被以极快速度调用，请勿使用**

## Bug修复

- 录制：修复毫秒参数被错误处理为秒的问题

# 3.12.0(2026.04.11)

## 功能

- 录制：不同平台支持单独的检查参数 [#392](https://github.com/renmu123/biliLive-tools/pull/392)
- 录制：部分平台支持分区展示 [#404](https://github.com/renmu123/biliLive-tools/pull/404)
- 切片：字幕识别支持B接口 [#402](https://github.com/renmu123/biliLive-tools/pull/402)
- 切片：支持字幕渲染、简易字幕编辑器[#398](https://github.com/renmu123/biliLive-tools/pull/398)

## 优化

- 录播下载：优化合并时的背压处理以及重复文件判断
- 其他：优化任务队列显示数字加载
- 同步：目录结构支持时分秒
- 通知：录制结束通知增加十分钟缓存，避免某些情况下的重复通知
- 切片：片段栏目大小支持拖动，UI优化
- 虚拟录制：支持设置起始时间
- 录制：保持抖音弹幕连接参数与网页端一致 [#403](https://github.com/renmu123/biliLive-tools/pull/403)

## 其他

- 支持 ghcr 镜像，为那些无法访问dockerhub的用户提供另一种选择
- DanmakuFactory升级至[2.1.1](https://github.com/renmu123/DanmakuFactory/releases/tag/v2.1.1)处理MacOS下的动态编译问题

## Bug修复

- 切片：修复某些情况下向前合并与向后合并错误

# 3.11.0(2026.3.30)

## 功能

- 同步：阿里云盘支持同步到资源库 [#382](https://github.com/renmu123/biliLive-tools/pull/382)
- 录制：支持批量开始和暂停 [#384](https://github.com/renmu123/biliLive-tools/pull/384)

## 优化

- 录制：支持快捷开始和停止监控直播间 [#388](https://github.com/renmu123/biliLive-tools/issues/388)
- 录制：客户端抖音支持快速获取cookie
- 同步：BaiduPCS-Go版本升级为 [v4.0.1](https://github.com/qjfoidnh/BaiduPCS-Go/releases/tag/v4.0.1)，添加`--norapid`来避免当前的接口问题
- 录播下载：默认下载为ts格式，使用自带的队列进行转封装

## Bug修复

- 录制：修复小红书未设置cookie无法录制的bug
- webhook: 修复某些情况下审核后删除会被额外执行 [#356](https://github.com/renmu123/biliLive-tools/issues/356)

# 3.10.2(2026.3.17)

## 优化

- 录制：UI优化
- 录制：默认等待时间修改为500ms

## Bug修复

- Webhook：修复无法续传的bug [#385](https://github.com/renmu123/biliLive-tools/issues/385)
- 录制：修复抖音某些弹幕不存在服务端时间戳的bug

# 3.10.1(2026.3.15)

## 功能

- 重构：统一获取视频元数据 [#357](https://github.com/renmu123/biliLive-tools/pull/357)
- 投稿：增加“在个人空间-投稿中隐藏”选项 [#372](https://github.com/renmu123/biliLive-tools/pull/372)
- 投稿：简介增加占位符支持 [#377](https://github.com/renmu123/biliLive-tools/pull/377)
- 切片：进度条额外显示切片颜色和标题 [#381](https://github.com/renmu123/biliLive-tools/pull/381)
- 录制：小红书支持 [#379](https://github.com/renmu123/biliLive-tools/pull/379)

## 优化

- 录制：抖音弹幕连接域名更新 [#371](https://github.com/renmu123/biliLive-tools/pull/371)

## Bug修复

- MacOS: 修复托盘icon大小不正常的bug（应该
- 看板：修复录制时长计算错误
- 录制：修复抖音礼物发送者可能为空的bug

## 其他

- 依赖升级 [#380](https://github.com/renmu123/biliLive-tools/pull/380)

# 3.9.1

## 功能

- MacOS支持 [#254](https://github.com/renmu123/biliLive-tools/pull/254)，我也不知道能不能跑~

## Bug修复

- 修复修复bug导致的bug，修复某些情况下文件不会被删除的bug

# 3.9.0

## 功能

- 数据看板UI优化、增加更多数据展示
- 上传分P标题支持自动格式化 [#338](https://github.com/renmu123/biliLive-tools/pull/350)
- 切片：支持字幕识别
- AI：支持基于ffmpeg的whisper调用，具体参考[文档](https://docs.irenmu.com/features/ai.html#%E5%AD%97%E5%B9%95%E8%AF%86%E5%88%AB)

## 优化

- B站上传：水印参数默认值修改为关闭
- 录制：“使用服务端时间戳”参数默认关闭
- 同步：优化123网盘的同步竞态问题 [#365](https://github.com/renmu123/biliLive-tools/pull/365)

## Bug修复

- Webhook: 修复开启 “审核通过后删除”和上传非弹幕版 后，非弹幕版视频不会被删除的bug[#352](https://github.com/renmu123/biliLive-tools/issues/352)
- Webhook: 修复某些情况下文件不会被删除的bug [#355](https://github.com/renmu123/biliLive-tools/issues/355)
- B站上传：修复续传时水印参数不会被继承的bug
- 修复 CLI 包的编译问题

## 其他

- 录播姬引擎升级至[3.3.3](https://github.com/renmu123/BililiveRecorder/releases/tag/v3.3.3)

# 3.8.1

## 优化

- 切片：录制音乐歌词排版

## Bug修复

- 修复未开启压制时的错误删除状态 [#350](https://github.com/renmu123/biliLive-tools/pull/350)

# 3.8.0

## 重大变更

- webhook: 重构webhook删除文件的代码
- webhook: 上传非弹幕版的文件可以正常被删除了

## 功能

- 录制：B站支持和自定义host
- 录制：虎牙重新支持wup接口，感谢来自biliup的实现
- 弹幕：`自定义过滤函数`修改为 `自定义函数`，支持通过函数来自定义参数 [#316](https://github.com/renmu123/biliLive-tools/issues/316)
- B站上传：支持水印选项 [#320](https://github.com/renmu123/biliLive-tools/pull/320)
- Webhook：`删除不符合最小处理大小的文件` 将会对封面以及弹幕文件生效 [#317](https://github.com/renmu123/biliLive-tools/issues/317)
- Webhook：`分p标题`支持`{{hasDanmaStr}}`占位符区分文件是否属于弹幕版
- 录制：录制名占位符增加`ms`参数 [#324](https://github.com/renmu123/biliLive-tools/issues/324)
- 音乐切片性能优化 [#330](https://github.com/renmu123/biliLive-tools/pull/330)

## Bug修复

- 修复礼物价格渲染错误的bug
- 录制：为录播姬引擎增加一些外部的超时判断，避免流一直不会被中断
- 录制：修复添加录制时如果设置了监听时间，仍然自动开始的bug
- 弹幕：修复Linux下黑名单过滤无法使用的bug
- 切片：修复歌曲识别无法在docker使用的bug

## 其他

录播姬引擎升级至[3.3.2](https://github.com/renmu123/BililiveRecorder/releases/tag/v3.3.2)
DanmakuFactory升级至[2.1.0](https://github.com/renmu123/DanmakuFactory/releases/tag/v2.1.0)

# 3.7.1

- 修复 docker 打包错误

# 3.7.0(2026.1.23)

## 大更改

- 录制引擎默认修改为“录播姬引擎”
- 重构 webhook 匹配逻辑 [#277](https://github.com/renmu123/biliLive-tools/pull/227)

## 功能

- 弹幕：增加window下宽字符的支持 [#283](https://github.com/renmu123/biliLive-tools/pull/283)
- 弹幕：添加上下间距参数支持 [#283](https://github.com/renmu123/biliLive-tools/pull/283)
- 弹幕：支持强制覆盖输出文件参数 [#283](https://github.com/renmu123/biliLive-tools/pull/283)
- 录制：弹幕可视化优化，抄得录播姬（ [#302](https://github.com/renmu123/biliLive-tools/issues/302)
- 抖音录播下载支持 [#305](https://github.com/renmu123/biliLive-tools/pull/305)
- 录制：禁止标题关键词支持正则 [#307](https://github.com/renmu123/biliLive-tools/pull/307)
- Webhook: 支持移除不符合条件的小文件选项
- Webhook:上传配置中设置为转载类型时转载来源支持为空，webhook中会尝试使用直播间链接（应该
- Webhook: 视频手动上传且存在占位符时，对相关的视频文件和弹幕进行解析，从而实现对占位符的填充（应该
- 切片：支持快速切歌、歌名获取、歌词优化
- 切片：支持拆分、合并

## 优化

- B站上传：增加 `cs-akbd`、`cs-estx` 以及自定义线路 [#306](https://github.com/renmu123/biliLive-tools/pull/306)
- B站上传：`投稿最短间隔`及`缓存投稿失败视频`选项现在针对账户生效 [#306](https://github.com/renmu123/biliLive-tools/pull/306)
- B站上传：规避上传的406风控 [#306](https://github.com/renmu123/biliLive-tools/pull/306)
- 弹幕：“自定义过滤函数”支持`logger`进行调试
- 录制：B站录制 `fmp4`流优先于`ts`流
- 录制：B站录制 `避免hls自动分段` 选项不再对`fmp4`流生效

## bug修复

- 弹幕：修复用户名称解析逻辑 [#283](https://github.com/renmu123/biliLive-tools/pull/283)

## 其他

`DanmakuFactory` 采用 https://github.com/renmu123/DanmakuFactory 此处分发的版本

# 3.6.0(2026.1.8)

沉迷异星工厂，无心更新（

## 功能

- 合并页面支持文件名排序 [#293](https://github.com/renmu123/biliLive-tools/pull/293)
- 录制：抖音支持更多弹幕类型 [#289](https://github.com/renmu123/biliLive-tools/pull/289)
- 支持最近录制时间显示以及筛选 [#271](https://github.com/renmu123/biliLive-tools/pull/271)
- 录制页面支持“显示字段”配置 [#271](https://github.com/renmu123/biliLive-tools/pull/271)
- 列表模式支持显示备注 [#271](https://github.com/renmu123/biliLive-tools/pull/271)
- Web支持UI主题选择 [#301](https://github.com/renmu123/biliLive-tools/pull/301)
- 录制：虎牙 wup 接口出问题了，先切回mp吧

## bug修复

录制：抖音弹幕某些情况下礼物弹幕用户名为空时设置为"unknown"

# 3.5.2(2025.12.24)

## bug修复

- 录制：修复某些情况下xml文件命名错误的情况
- 录制：修复斗鱼某些直播间解析错误
- 录制：虎牙英雄联盟区默认使用 `wup` 接口
- 为执行二进制命令增加 `windowsHide=true` 参数 [#284](https://github.com/renmu123/biliLive-tools/pull/284)

# 3.5.1(2025.12.15)

## 优化

- 录制：优化抖音弹幕重连逻辑 [#279](https://github.com/renmu123/biliLive-tools/pull/279)
- 同步：alist增加重试支持 [#272](https://github.com/renmu123/biliLive-tools/pull/272)
- B站上传；增加一个新的审核中状态 [#272](https://github.com/renmu123/biliLive-tools/pull/272)

## bug修复

- 录制：修复虎牙默认接口录播姬引擎无法录制的bug，上游修复 [v3.3.1](https://github.com/renmu123/BililiveRecorder/releases/tag/v3.3.1)
- 录制：修复抖音某些情况下cookie不生效的bug [#279](https://github.com/renmu123/biliLive-tools/pull/279)
- B站上传：修复重试策略失效的bug

## 其他

- 录播姬引擎升级至 [v3.3.1](https://github.com/renmu123/BililiveRecorder/releases/tag/v3.3.1)

# 3.5.0(2025.12.14)

## 功能

- 切片：片段支持右键菜单
- 切片：项目支持自动保存，默认开启 [#264](https://github.com/renmu123/biliLive-tools/pull/264)
- B站上传：内存优化，从默认约90m节约至2m
- 录制：录播姬引擎支持主动分段 [#258](https://github.com/renmu123/biliLive-tools/pull/258)
- 录制：虎牙支持接口参数，默认行为从星秀区使用`mp`接口修改为使用`wup`接口 [#265](https://github.com/renmu123/biliLive-tools/pull/265)
- 录制：支持录制结束通知

## 优化

- 录制：录播姬引擎不再默认显示日志
- 录制：历史记录视频预览支持弹幕
- 录制：虎牙弹幕链接初始化优化
- 录制：mesio 引擎支持智能停止，由上游支持 [#253](https://github.com/renmu123/biliLive-tools/pull/253)
- 切片：视频时间栏不会再被隐藏
- 切片：优化波形图片段颜色生成算法，未激活时使用不同颜色；激活切片栏边框色与波形图一致
- 切片：支持`ctrl+n`新建片段
- 切片：支持控制波形图数据是否进行缓存，默认缓存
- B站上传：上传速度显示支持
- B站上传：审核中状态再添加一个值
- UI：文件选择组件支持二次拖拽
- 弹幕：优化某些情况大文件下弹幕解析速度
- 同步：alist创建文件夹时进行额外的检查

## Bug 修复

- flv修复：修复页面中缺失选择文件夹图标的bug
- flv修复：修复使用错误UI选择框的bug
- 斗鱼下载：修复弹幕元数据错误
- 切片：修复开启显示时间戳，但默认没有显示的bug
- 切片：修复添加视频后，关闭项目时部分状态未清理的bug
- 切片：修复添加xml弹幕出现弹框取消后，部分状态错误的bug
- 切片：修复某些情况下导入llc时间戳错误的bug [#264](https://github.com/renmu123/biliLive-tools/pull/264)
- 切片：修复操作历史记录不会反映到波形图的bug [#264](https://github.com/renmu123/biliLive-tools/pull/264)
- B站上传：修复上传多个分p时，存在上传完成分p，取消其他分p后，任务不会结束的bug
- webhook: 修复oneliverec可能无法读取到元数据的bug

## 其他

- 录播姬依赖升级至 3.3.0
- mesio 依赖升级至 0.3.6 [#253](https://github.com/renmu123/biliLive-tools/pull/253)

# 3.4.1(2025.11.28)

## Bug修复

- 录制：修复未开启弹幕仍会添加空弹幕文件的bug
- 录制：修复批量添加的bug
- web：修复 web 文件选择器的bug [#259](https://github.com/renmu123/biliLive-tools/issues/259)
- 切片：修复 web 项目功能

# 3.4.0(2025.11.27)

## 切片

切片功能大幅优化，支持显示显现实时间，以及支持了波形图显示，为波形图添加了大量交互，超大文件的优化花了我一整天时间，js性能是真弱。

## 功能

- 录制：支持批量添加 [#225](https://github.com/renmu123/biliLive-tools/pull/225)
- 录制：抖音支持单独配置请求接口
- 录制：分段参数支持按文件大小分段，ffmpeg引擎不支持无损分段 [#200](https://github.com/renmu123/biliLive-tools/pull/200)
- 录制：优化“录制结束立即重试”逻辑，默认值设置为开 [#245](https://github.com/renmu123/biliLive-tools/pull/245)
- 弹幕：支持自定义过滤函数 [#238](https://github.com/renmu123/biliLive-tools/pull/238)
- 切片：支持在画面中展示录制时间 [#247](https://github.com/renmu123/biliLive-tools/pull/247)
- 切片：web版本支持项目功能 [#248](https://github.com/renmu123/biliLive-tools/pull/248)
- 切片：波形图支持 [#252](https://github.com/renmu123/biliLive-tools/pull/252)
- UI：客户端支持隐藏菜单栏
- 同步：alist支持过滤四字节字符串 (#239)
- 视频下载：斗鱼支持只下载弹幕

## 优化

- B站：“自动更新帐号授权”选项默认开启
- 录制：抖音默认接口改为“web”
- 切片：UI优化

## Bug修复

- 录制：修复添加时配置初始化错误的bug
- 录制：修复抖音某些接口时不会触发关键词检测的bug
- 录制：修复虎牙、抖音“画质匹配重试次数”不会被重置的bug
- 录制：修复“画质匹配重试次数”修改后不生效的bug
- 录制：修复“服务端时间戳”不会跟随全局设置的bug
- 录制：修复录播姬引擎分段时间不支持浮点数
- 切片：修复关闭“高能进度条”时仍进行渲染的bug [#252](https://github.com/renmu123/biliLive-tools/pull/252)

## 外部依赖

- 录播姬引擎升级至 [3.2.1](https://github.com/renmu123/BililiveRecorder/releases/tag/v3.2.1)，收到 onMetaData 时不再分段，有助于减轻抖音的分段
- docker 下 BaiduPCS-GO 二进制文件版本更新至4.0.0
- 内部依赖更新 [#236](https://github.com/renmu123/biliLive-tools/pull/236)

# 3.3.2(2025.11.15)

## 优化

- 全局 ipv4 优先

## Bug修复

- B站上传：修复“缓存投稿失败视频”缓存不会失效的bug
- 录制：修复抖音 `userWeb` 接口在未直播时报错的bug
- 修复全栈镜像某些功能无法使用的bug [#241](https://github.com/renmu123/biliLive-tools/pull/241)

# 3.3.1(2025.11.12)

## 优化

- 转码：m4s支持
- 录制：B站支持 `15000` 原画

## Bug修复

- 升级 mesio 至0.3.3，修复禁用代理出错的bug
- 修复单镜像复用之前端口号导致无法登录的bug
- 修复前端镜像无api输入框的bug

# 3.3.0(2025.11.09)

文档站上线了：https://docs.irenmu.com/

## 功能

- 支持mesio及录播姬的flv修复 [#219](https://github.com/renmu123/biliLive-tools/pull/219)
- 录制：支持flv容器，如出现问题请尝试修复 [#205](https://github.com/renmu123/biliLive-tools/pull/205)
- 部署：支持 `renmu1234/bililive-tools` 单镜像部署 [#230](https://github.com/renmu123/biliLive-tools/pull/230)

## 优化

- 录制：列表模式显示使用的下载器参数
- 录制：mesio录制引擎默认禁用任何代理参数
- 录制：优化弹幕保存时的内存占用
- 录制：优化ffmpeg默认参数，fmp4使用m4s后缀 [#224](https://github.com/renmu123/biliLive-tools/pull/224)
- 录制：回退“优化录制页面的请求元数据接口数量”需求
- 录制：B站支持 `25000` 原画真彩画质
- 录制：文件命名规则支持 `startTime` `recordStartTime` `liveStartTime` 参数 [#235](https://github.com/renmu123/biliLive-tools/pull/235)
- webhook：优化某些极端情况，尽量保证流程不被卡住
- webhook：优化某些情况下的平台判断
- 切片：优化ctrl+s的保存逻辑
- UI：webhook预设增加了清除按钮，总有人看不到如何清除
- UI：tab默认为展开模式
- B站上传：添加更多线路 [#232](https://github.com/renmu123/biliLive-tools/pull/232)
- UI：编辑录制配置弹框的优化

## Bug修复

- 录制：修复抖音使用 random 接口时，获取流可能失败的情况
- 录制：修复抖音初始化的 uid 被错误覆盖的情况，导致部分请求接口无法使用
- 录制：修复抖音礼物弹幕缺失的问题 [#213](https://github.com/renmu123/biliLive-tools/issues/213)
- 录制：修复斗鱼弹幕某些情况下服务端时间戳不存在时使用客户端时间
- 录制：修复弹幕元数据中不存在 `room_title` 的bug

## 其他

- 录播姬引擎升级至 3.1.0，默认禁用代理，支持超时检测
- 依赖更新 [#192](https://github.com/renmu123/biliLive-tools/pull/192)

# 3.2.0(2025.10.26)

为自己生日提前发个版本~~希望不会有bug就是了~~

本版本最惊喜的是支持了录播姬的录制引擎，希望可以替代ffmpeg的flv下载引擎~~这话怎么有点耳熟~~，所以安装包又大了50M。

## 破坏性更改

- 录制：“调试模式”参数已被废弃，请配置新的“调试模式”参数，支持 无，基础，详细 三种模式 [#190](https://github.com/renmu123/biliLive-tools/pull/190)

## 功能

- 录制：录播姬引擎支持 [#211](https://github.com/renmu123/biliLive-tools/pull/211)
- 录制：支持虎牙&抖音支持标题黑名单 [#196](https://github.com/renmu123/biliLive-tools/pull/196)
- 录制：并发&等待时间参数 [#201](https://github.com/renmu123/biliLive-tools/pull/201)
- 录制：录播姬引擎支持
- B站上传：“B站上传文件名”支持选项 [#198](https://github.com/renmu123/biliLive-tools/pull/198)
- B站上传：支持“投稿最短间隔”参数来对抗风控 [#194](https://github.com/renmu123/biliLive-tools/pull/194)
- 切片：客户端支持“切片独立窗口”选项，支持在新窗口打开页面 [#199](https://github.com/renmu123/biliLive-tools/pull/199)

## 优化

- 客户端支持打开快速打开缓存文件夹
- 录制：重命名失败时仍发送相关事件避免卡住流程
- 录制：优化录制遇到标题黑名单的UI展示
- 录制：优化录制页面的请求元数据接口数量
- 录制：尽可能避免斗鱼的scdn节点
- 录制：优化弹幕连接的重试操作
- 录制：优化ffmpeg的重连策略 [#204](https://github.com/renmu123/biliLive-tools/issues/204)
- webhook：转封装任务会自动开始 [#202](https://github.com/renmu123/biliLive-tools/issues/202)
- 优化初始化时界面可能不在视界内的情况

## Bug修复

- 录制：修复抖音礼物数量重复记录 [#210](https://github.com/renmu123/biliLive-tools/issues/210)
- 录制：修复mesio录制器某些情况下提取文件名错误的bug

# 3.1.2(2025.10.19)

## Bug修复

- 修复默认临时文件夹不会被自动创建的bug

# 3.1.1

## 优化

- log等级参数默认为 `debug`
- 录制：优化斗鱼链接解析
- 录制：优化“文件命名规则”中包含 `:` 出现额外提示

# Bug修复

- 录制：修复检查错误状态不会被重置的bug

# 3.1.0

## 功能

- [Oneliverec](https://www.oneliverec.cc/) 录制软件的 webhook 支持 [#169](https://github.com/renmu123/biliLive-tools/pull/169)
- 下载：B站视频下载画质支持 [#171](https://github.com/renmu123/biliLive-tools/pull/171)
- 虚拟录制：新增“验证”按钮来实现快速的文件夹验证 [#182](https://github.com/renmu123/biliLive-tools/pull/182)
- 录制：弹幕直接写入xml文件，节约内存使用 [#179](https://github.com/renmu123/biliLive-tools/pull/179)
- 录制：抖音支持额外的四种接口请求方式，其中mobile以及用户解析需本版本添加的直播间方能生效 [#180](https://github.com/renmu123/biliLive-tools/pull/180)
- 录制：增加“录制页面额外请求”选项 [#186](https://github.com/renmu123/biliLive-tools/pull/186)
- 录制：添加“展示权重”字段，用来对UI界面中直播间进行排序 [#187](https://github.com/renmu123/biliLive-tools/pull/187)
- 支持缓存文件夹自定义 [#172](https://github.com/renmu123/biliLive-tools/pull/172)

## 优化

- 录制：优化UI, 支持更多状态展示
- 录制：抖音的默认请求接口使用`mobile`
- 同步：对 AList 原生实现的上传逻辑中更好地 URL 拼接处理 [#181](https://github.com/renmu123/biliLive-tools/pull/181)

## Bug修复

- 修复部分接口的错误信息未正常显示的bug
- 录制：修复 mesio 某些情况下录制结束重命名错误的bug
- 录制：修复抖音某些无法获取到直播间信息仍返回部分必要信息

## 其他

由于 electron 等其他依赖逐渐抛弃 node20 支持，将所有开发及 docker 容器的相关 node 依赖统一升级到 node24.10 版本，虽然没有人来测试，但是我对代码~~毫无~~充满信心，更多依赖更新见[PR](https://github.com/renmu123/biliLive-tools/pull/183)

```
node => 24.10
electron => 38.2.2
```

# 3.0.1

## Bug修复

- 为 mesio 在 Linux 下添加执行权限

# 3.0.0

## 作者的话

经过小半年的时间，又要跨入下一个大版本了，我可真是勤奋啊（骄傲脸），我们的软件还在蒸蒸日上啊。

从0.x的b站外部录播应用的基础自动化开始，到1.x的docker支持，四大直播平台的录制支持，再到2.0的网盘同步，斗鱼、虎牙、快手录播下载，现在到了3.0的任意平台录播的自动化支持。~~你已经历许多。现在，开启你最伟大的探索吧~~

下个大版本，我们会更加聚焦于切片这个主题，如何更快的找到话题点，如何判断一场直播的人气，有没有更好的直播切片的方法。还有就是希望能把我手里的五六个视频稿子给处理了。

## 功能

- 虚拟录制功能，支持所有录播软件自动化处理 [#151](https://github.com/renmu123/biliLive-tools/pull/151)
- 增加“录制错误立即重试”测试选项，用于在触发某些错误后自动重试，一场直播最多触发五次，不对虎牙生效 [#154](https://github.com/renmu123/biliLive-tools/pull/154)
- 直播录制支持 mesio 引擎 [#156](https://github.com/renmu123/biliLive-tools/pull/156)
- 同步支持123网盘 [#152](https://github.com/renmu123/biliLive-tools/pull/152)
- web版录制历史支持直接下载视频
- 录制历史页增加弹幕密度参数，弹幕密度=弹幕数量/视频长度
- 录制历史视频支持预览
- 录制：抖音支持接口类型选择，支持两种接口
- 录制：虎牙支持真原画画质

## 优化

- 上传预设图片支持选择重复图片
- 优化队列中的ffmpeg任务的下载功能
- 录制：抖音支持用户主页解析
- 录制：优化部分斗鱼礼物价格显示
- 录制：抖音礼物价格真实显示
- 设置中支持手动检查更新
- 优化斗鱼订阅时的链接解析

## Bug修复

- 录制：修复斗鱼cdn正确显示
- 录制：修复部分B站弹幕解析报错
- 录制：修复视频格式为自动，修改某些情况下的目标格式
- 录制：修复抖音、虎牙“画质匹配重试次数”不生效的bug
- 录制：修复B站上船礼物价格错误
- 录制：移除用户名和标题中可能存在的 `%` 字符，在开启分段后会解析失败 [#168](https://github.com/renmu123/biliLive-tools/issues/168)
- 修复AList流式上传导致的内存占用过高问题 [#163](https://github.com/renmu123/biliLive-tools/pull/163)
- 修复web某些页面下刷新，弹幕预设不显示的bug
- 修复web某些页面下刷新，视频预设不显示的bug
- 修复弹幕合并时的元数据位置错误 [#170](https://github.com/renmu123/biliLive-tools/issues/170)

### 增加“录制错误立即重试”选项

当前情况下，如果直播由于某些原因中断了，会在下一次周期检查中继续，但是会遗漏一段时间。

在已知错误的情况下，实际上可以对直播间立即进行重新检查，这样可以尽快进行录制，减少缺失的片段，此更新只聚焦于"invalid stream"错误，不针对其他错误，其他错误需要更多数据验证。

虎牙直播结束后可能额外触发导致错误，因此忽略虎牙直播间：https://www.huya.com/910323

# 2.5.3(2025.9.10)

## Bug修复

- 录制：修复抖音无法录制的bug [159](https://github.com/renmu123/biliLive-tools/issues/159)

# 2.5.2(2025.9.6)

## 优化

- 上传视频任务支持在获取信息阶段被取消
- docker下BaiduPCS-GO 二进制文件版本更新至3.9.9，上传命令不再携带任何额外参数，请自行去配置文件修改。**客户端使用非手动输入cookie的用户需要重新登录**。**我推荐任何使用百度盘进行同步的用户升级该版本**
- 录制：新增更多的斗鱼礼物解析

## Bug修复

- 修复未设置分段时录制音频不触发文件创建和结束时间的bug
- 修复手动新增稿件时，“审核通过后删除源文件”选项不生效的bug
- 修复webhook上传时，某些情况下不会执行审核后删除操作的bug
- 修复同步页面未被持久化的bug
- 修复开启“上传持久化”后且存在上传成功分p，上传/编辑稿件可能被提前触发的bug
- 修复开启“上传持久化”后且存在上传成功分p，上传视频任务结束时间未被更新的bug
- 录制：修复某些情况下录制结束未更新成功数据库

# 2.5.1(2025.8.25)

## Bug修复

- 修复编辑稿件失败的bug

# 2.5.0(2025.8.24)

## 功能

- 录制：新增直播间时保存头像到数据库中
- 录制：排序使用接口实现，除直播状态外
- 录制：录制历史支持删除 [#145](https://github.com/renmu123/biliLive-tools/issues/145)
- 录制：录制历史中的视频文件支持默认程序打开 [#145](https://github.com/renmu123/biliLive-tools/issues/145)
- 弹幕转换：增加描边模糊半径和描边不透明度设置 [#144](https://github.com/renmu123/biliLive-tools/pull/126)
- 上传：支持定时发布参数 [#146](https://github.com/renmu123/biliLive-tools/pull/146)

## 优化

- 录制：设置筛选后页码自动设置为第一页 [#139](https://github.com/renmu123/biliLive-tools/issues/139)
- 录制：支持更多抖音直播间链接的解析，优化ttwid缓存策略
- 录制：支持斗鱼更多链接解析
- 合并：“保留第一个视频元数据”修改为“保留元数据”，同时对弹幕生效
- 上传：重试次数默认值为10
- web选择文件夹从双击修改为单击
- 审核相关逻辑排除额外的错误码

## 其他

- electron升级到37版本

## Bug修复

- 修复某些老古董斗鱼录播无法下载的bug
- 录制：修复虎牙星秀区录制原画可能失败的bug
- 录制：修复B站某些弹幕解析失败的bug
- webhook：修复某些情况下开启同步和审核后删除，审核失败仍然删除文件的bug
- 同步：修复某些情况下百度盘meta命令的错误解析
- 修复下载录播自动监控失效的bug

# 2.4.0(2025.8.5)

- **预计之后版本即将移除“自动评论功能”，如果存在还在使用该功能的用户请及时反馈**

## 功能

- 弹幕转换：添加正则支持 [#126](https://github.com/renmu123/biliLive-tools/pull/126)
- 弹幕转换：支持行间距参数
- 录制：支持“服务端时间戳”参数，使用服务端返回的弹幕时间戳而非本地收到的时间戳，用于处理某些主播的弹幕时间戳不准确的问题
- 录制：支持监控时间 [#125](https://github.com/renmu123/biliLive-tools/issues/125)

## 优化

- 录制；优化B站录制某些cdn结束录制仍推流的情况 [#123](https://github.com/renmu123/biliLive-tools/issues/123)
- 录制：虎牙弹幕录制的初始化请求添加重试
- 投稿默认使用必剪api
- 合集分页调整至100，也许有用 [#127](https://github.com/renmu123/biliLive-tools/issues/127)
- 回退：当由于某些原因webhook未收到结束请求时，在收到下一个结束请求时，将之前的录制设置为true
- web登录时不要使用前端地址作为API地址啊！！！

## Bug修复

- 录制：修复抖音录制
- Webhook: 当删除part后，如果live的part列表为空，则删除该live，有助于缓解[#133](https://github.com/renmu123/biliLive-tools/issues/133)的出现

# 2.3.0(2025.7.19)

## 功能

- **预计之后版本即将移除“自动评论功能”，如果存在还在使用该功能的用户请及时反馈**
- 录制：文件命名规则支持 [ejs](https://ejs.co/) 模板引擎 [#107](https://github.com/renmu123/biliLive-tools/issues/107)
- 录制历史支持 `视频时长` 、 `弹幕数量`、`弹幕互动人数` 参数
- 同步任务支持失败后重试
- 同步器支持本地复制
- 上传支持必剪api，应该可以突破限制，不支持编辑接口，选项请在上传设置中打开
- 支持快手的直播回放下载
- 测试功能：将上传视频完成后持久化到本地，如果出现投稿失败，那么可以避免视频的重新上传，选项请在上传设置中打开

## 优化

- 录制历史支持列筛选
- 录制：优化录制历史的分页查询
- 备份支持 `app.db` 文件
- 录制：斗鱼荧光棒礼物价格置为0
- 录制：设置仅录制音频时显示额外的icon
- 优化转码时输入文件名与输出文件名相同，直接进行报错
- 投稿默认重试次数设置为5，业务错误不会进行重试
- **当由于某些原因webhook未收到结束请求时，在收到下一个结束请求时，将之前的录制设置为true，优先以进行处理为主，来解决webhook卡住不运行的情况，期待更多反馈**
- 查询稿件状态接口增加重试
- 百度盘同步后检查文件大小，如果为0，任务设置为错误 [#425](https://github.com/qjfoidnh/BaiduPCS-Go/issues/425)
- 优化同步任务错误后的提示

## Bug修复

- 修复录制页分页参数持久化失效的bug
- 录制：修复B站部分礼物时间戳错误的bug
- 录制：修复 `.mp4` 及 `.mkv` 格式录制出错时数据不完整的bug
- 录制：修复文件命名最后为空格可能存在的问题 [#115](https://github.com/renmu123/biliLive-tools/issues/115)
- 修复上传过快可能导致同步器未执行删除操作的bug
- 修复运行时长显示错误的bug
- **修复webhook配置仅同步“压制后文件”，且设置处理后操作，但原视频及弹幕文件未被删除的bug**
- 修复设置上传后删除，但同步弹幕版文件任务在上传后完成，文件不会被删除的bug
- 修复某些情况下修改加密参数后应用无法启动的bug
- 修复多p上传存在完成上传的分p视频后取消提交任务，仍然会调用提交的bug

# 2.2.1(2025.7.15)

## Bug修复

- 由于 B 站停用投稿客户端，改用 web 接口进行投稿 [#116](https://github.com/renmu123/biliLive-tools/issues/116)

# 2.2.0(2025.6.28)

## 功能

- 录制：B站、斗鱼支持只录制音频
- 录制：虎牙支持线路选择

## 优化

- Webhook中的分p标题采用当前标题进行格式化
- 复制B站cookie时增加buvid3参数

## Bug修复

- 录制：修复弹幕转换时仍存在`json`文件的bug（也许修好了）
- 录制：修复B站无法获取弹幕的bug
- 修复B站录制帐号登出后可能无法使用的bug

# 2.1.0(2025.6.21)

## 功能

- 新增“为什么不能上传”按钮来进行检测
- B站上传支持新分区
- Web环境任务队列中的切片文件支持直接下载
- 上传时支持修改分p名称

## 优化

- 优化日志的加载速度
- 修改docker中同步器的配置来支持持久化登录状态
- 优化切片弹幕多行的表现，以及仅在鼠标悬浮时展示操作栏
- 补充更多的日志

## Bug修复

- 修复“同步任务”并发数无效的bug
- 修复webhook某些情况下操作后处理未生效的bug

# 2.0.1(2025.6.10)

## 功能

- 录制：抖音支持双屏直播流，如果需要分割，需要重编码，具体参数见 README 中说明 [#97](https://github.com/renmu123/biliLive-tools/issues/97)

## 优化

- 移除合并视频的“完成后移除源文件”选项 [#96](https://github.com/renmu123/biliLive-tools/issues/96)
- 由于一些bug，web端移除切片页的教程

## Bug修复

- 修复单独的直播间配置“画质匹配重试次数”选项，无法设置为-1的bug
- 修复切片带弹幕保存时的错误弹框的bug
- 修复某些情况下切片添加xml时后错误提示“弹幕正在转换中”的bug
- 修复webhook中仅开启“弹幕预设”转换时，切设置了完成后删除xml文件，xml文件被错误提早删除的bug
- 修复webhook中未进行相关转换，但是添加了“处理后操作”删除操作，导致文件被删除的情况
- 修复webhhok开启转换后删除操作后，视频或弹幕转换失败时错误删除对应文件的bug
- 修复切片在webui中无法使用的bug [#99](https://github.com/renmu123/biliLive-tools/issues/99)
- 修复虎牙在在主播未直播是添加录制失败的bug

# 2.0.0(2025.6.7)

## 作者的话

又经过了大半年的时间，要从 1.0 版本跨入 2.0 了，虽然本版本没啥特别大的更新，顺势就到 2.0 了，软件的用户也在逐步上升，蒸蒸日上起来了。

既然是大版本更新，那破坏性更新就不得不尝，本次的破坏性更新影响也许稍微有点大（一点也不大）？能带来更多场景的同时减少配置项数量，所以你们一定得看更新日志啊！！

从 1.0 走来，预计 1.x 版本中实现的绝大多数的需求都已经实现，从重构支持docker，到支持切片，再到本来没想实现的直播录制，最后到这个版本的文件同步，可以说直播录制大部分需求都可以在本软件中操作。

由于引入了 sqlite ，下个大版本的目标可以是数据处理，可以处理大量的弹幕数据，以及为任务及其他数据的持久化做出努力，以及为更好的用户体验努力。

最后祝所有录播man可以更加方便来处理视频。

## 破坏性更新

- **注意：移除“不压制后处理”参数，如果之前存在视频配置可能会导致错误调用**
- **WebHook 替换 “处理后删除源文件” 为 “处理后操作” 支持更多场景**
- **Webhook 合并 上传后和审核后删除 选项为“上传后操作”选项**

## 主要更新

- 支持了基于 [BaiduPCS-Go](https://github.com/qjfoidnh/BaiduPCS-Go)、[aliyunpan](https://github.com/tickstep/aliyunpan) 的同步器，可以将文件备份到网盘中
- 重构了webhook几个选项，减少了功能的复杂度。
- 引入了 sqlite 数据库来实现之后可能需要性能的数据查询以及持久化

## 功能

- 支持斗鱼录播订阅下载 [#64](https://github.com/renmu123/biliLive-tools/issues/64)
- 支持部分支持剪辑的主播的录播回放下载，API由@Chihiro提供（B站服务并不稳定）
- 新增看板页面
- Web支持首页预览功能
- Web支持切片功能
- 录制：B站支持标题关键字参数（仅在开启弹幕时生效）
- 录制：分段时下载最新封面以及使用最新标题
- 录制：添加录制历史记录
- 录制：抖音支持cookie [#85](https://github.com/renmu123/biliLive-tools/issues/85)
- 录制：抖音、虎牙支持 `flv` 和 `hls` 流选择
- 录制：支持分页&排序功能，默认为20，分页以及排序参数支持持久化
- 视频合并页面支持弹幕合并 [#75](https://github.com/renmu123/biliLive-tools/issues/75)
- 支持 [BaiduPCS-Go](https://github.com/qjfoidnh/BaiduPCS-Go)、[aliyunpan](https://github.com/tickstep/aliyunpan)、[alist](https://alistgo.com) 同步器
- Webhook 移除“不压制后处理”参数，如果之前存在视频配置可能会导致错误调用
- Webhook 替换 “处理后删除源文件” 为 “处理后操作” 支持更多场景
- Webhook 合并 上传后和审核后删除 选项为“上传后操作”选项，减少了一个选项
- Webhook 支持同步
- 看板页增加一个按钮用来处理可能的webhhook错误数据
- 上传任务队列支持在进行中增加任务

## 优化

- 录制：抖音支持解析 `https://v.douyin.com/xxx/` [#73](https://github.com/renmu123/biliLive-tools/issues/73)
- 录制：B站修改默认画质匹配逻辑以处理hevc真原画
- 录制：B站、斗鱼、抖音弹幕时间使用服务端时间
- 录制：抖音支持真原画选项
- 录制：抖音弹幕支持无数据自动重新连接，默认100秒
- 录制：优化分段录制重命名重试逻辑
- “码率控制”选项支持为空以支持需要在高级选项中自定义的需求
- 重新实现录制开始通知以带来更好的通知
- “最小上传大小”参数名称修改为“最小处理文件”，功能实质未改变
- log增大到5M
- “此稿件不生成更新推送”也适用于非合集
- 为合并视频增加了更多验证

## Bug修复

- 修复在某些情况下未开启自动评论仍进行评论的bug
- 修复上传线路的说明弹窗显示不全 [#79](https://github.com/renmu123/biliLive-tools/issues/79)
- 修复添加录制时，全局画质被错误显示的bug [#80](https://github.com/renmu123/biliLive-tools/issues/80)
- 修复抖音录制无法选择“标清”画质的bug
- 修复抖音部分礼物弹幕时间错误的bug
- 修复某些情况下预设在重命名后点击保存仍使用原来名字的bug
- 自动检查更新失败时不再报奇怪的错误
- 修复自定义安装位置后，B站下载视频可能无法调用 ffmpeg 的bug [#86](https://github.com/renmu123/biliLive-tools/issues/86)
- 修复录制关闭视频未重置部分数据
- 修复录制出错时重命名失败以及未发送webhook的bug

## 功能

# 1.10.2(2025.5.27)

## Bug修复

- 修复 B 站录制弹幕无法获取的[bug](https://github.com/starknt/tiny-bilibili-ws/pull/10)

# 1.10.1(2025.4.20)

## 优化

- 检查更新增加备用下载地址
- 弹幕读取时间戳函数可能存在无法停止的问题，添加了额外的超时处理
- 支持hevc flv的视频切片 [#72](https://github.com/renmu123/biliLive-tools/issues/72)
- 优化在一个检查期间上传多个稿件导致多次发送通知的情况
- ffmpeg中止任务时，现在会默认保存进度
- 首页压制支持mkv文件
- B站支持qn线路

## Bug修复

- 修复视频编码为 `copy` 时，无法保存预设的bug
- 修复 scale 相关参数在暗黑模式下的错误UI
- 修复审核通过后无法发送评论和置顶的bug
- 修复本软件录制无法使用时间戳功能的bug
- 修复 `videoFormat=auto` 时开启分段结束后的重命名错误

# 1.10.0(2025.4.12)

## 破坏性功能

- **录制：移除“转封装为mp4”，作为替换，你可以使用录制格式参数或者在webhook中进行转封装**

## 功能

- `scale` 支持 `force_original_aspect_ratio` 参数，优化分辨率配置UI
- Win 下安装包支持自定义安装位置
- 开播通知支持其他通知选项
- 录制：斗鱼支持线路选择
- 录制：支持录制格式参数： "auto", "ts", "mkv"
- ffmepg参数：分辨率中新增“pk优化”参数，解决上传B站后pk视频被拉伸，启用之后：“强制宽高比”参数会被强制为“缩小”，会添加“pad=with:height:(ow-iw)/2:(oh-ih)/2”滤镜。在webhook使用时转码时进行分辨率检测，只会存在多个分辨率时才会进行转码（不针对弹幕）。如果你使用cpu转码，推荐码率控制使用crf，并设置在23或更大，再根据配置调整 preset 参数
- 视频合并支持复制第一个视频的元数据 [#66](https://github.com/renmu123/biliLive-tools/issues/66)
- 客户端任务栏图标新增重启功能
- tg 通知支持反代url [#69](https://github.com/renmu123/biliLive-tools/issues/69)
- 虎牙增加弹幕重连次数，默认为10
- 支持自定义HTTP通知，真的是最后一个通知了

## 优化

- 切片&转码支持直接选择`mkv`文件
- 斗鱼&B站&抖音弹幕链接增加更多重试次数，默认为10
- app端存在录制中视频关闭时尝试停止录制后再关闭软件

## Bug修复

- 修复录制开始通知条件错误显示&以及无法正常使用的bug
- 修复抖音礼物弹幕时间戳错误
- 修复 hevc_amf 和 av1_amf 编码下错误的 preset 参数 **注意之前的参数需要重新修改**

# 1.9.1

## 优化

1. 任务列表中上传视频名称同时显示分p名称和视频文件名 [#56](https://github.com/renmu123/biliLive-tools/issues/56)
2. 上传视频时支持将视频文件名应用到预设标题中 [#60](https://github.com/renmu123/biliLive-tools/issues/60)
3. 为支持的按钮添加快捷键提示（PS：我都忘了还支持过快捷键）
4. 优化审核相关操作的查询策略，减少请求
5. "自动更新授权"在存在上传任务时不会进行更新，一个小时后重新尝试
6. “手动更新授权”增加正在上传任务检测，增加提醒
7. 切片：关闭视频时同时清除切片数据
8. 切片：优化部分文案，增加快捷键提示
9. 切片：移除 ctrl+shift+k 快捷键，使用 ctrl+k 快捷键进行切换，减轻心智负担
10. 录制：添加B站直播间，且未设置录制账号时，添加额外提示

## Bug修复

1. 修复虎牙星秀区无法录制的bug，感谢 https://github.com/ihmily/DouyinLiveRecorder/pull/993
2. 修复某些 web 环境下无法复制 cookie 的 bug [#62](https://github.com/renmu123/biliLive-tools/issues/62)
3. 修复 webui 授权错误时未正确跳转的 bug
4. 修复某些情况下查询稿件失败而导致的审核通知错误
5. 切片：修复部分按钮无法点击的 bug
6. 修复录制配置中“录制文件夹”默认打开文件夹错误的bug
7. 修复 webhook 中“上传后删除源文件”选项失效的bug

# 1.9.0

## 破坏性更改

1. **由于虎牙支持精细画质，画质需要重新配置，默认为原画画质**
2. **移除webhook中的“使用视频文件名”参数，模板中增加`{{filename}}`参数，移除了标题的不再维护警告**
3. **重新使用 ffmpeg 7.1版本，移除amd硬件过滤器支持**
4. **不再提供编译后的CLI应用，请优先使用docker或者node安装**

## 功能

1. 录制：支持开播通知
2. 录制：虎牙支持精细画质
3. 录制：支持抖音直播录制
4. 录制：斗鱼支持标题关键词来不进行录制 [#53](https://github.com/renmu123/biliLive-tools/pull/53)
5. 录制：客户端支持开播通知
6. 硬件解码又被加回来了，仅在未使用滤镜被添加
7. 转码功能支持高能进度条
8. 支持导入导出弹幕配置
9. 弹幕文字支持根据分辨率进行自适应
10. 移除webhook中的“使用视频文件名”参数，模板中增加`{{filename}}`参数，移除了标题的不再维护警告
11. Webhook分p标题支持自定义，默认为文件名，不含后缀， 支持主播名、标题、房间号、文件名、序号（从1开始）、时间相关 参数
12. B站下载视频时支持弹幕
13. 切片支持ts文件
14. webhook转封装支持“封装后删除源文件”选项来控制是否删除源文件
15. webhook独立配置支持复制操作

## 优化

1. 录制：虎牙配置时不显示“高能弹幕”配置
2. 录制：支持直接打开webhhook配置页
3. 录制：优化B站hls流的录制，ts流比fmp4优先级更高
4. 录制：B站弹幕服务增加自动重试
5. 录制：B站"避免hls自动分段"选项默认开启
6. 录制：斗鱼礼物弹幕支持“开通钻粉”和“续费钻粉”
7. 录制：虎牙画质支持蓝光20M,蓝光10M
8. 录制："调试模式"参数默认为关闭
9. 录制：录制列表模式部分字段添加排序
10. 录制：`画质匹配重试次数` 支持`-1`参数，用于强制匹配画质，虎牙支持了该参数
11. 录制：B站批量查询不再依赖于uid，所有直播都可以使用
12. 录制：优化配置UI
13. ffmpeg预设增加分辨率验证
14. 优化减少部分页面的多余接口请求
15. B站的合集和分区增加缓存
16. 单独弹幕转换开启“自适应分辨率”选项时，增加额外提示
17. 切片页支持关闭视频
18. 设置选项的tab可以被记住
19. 上传默认重试次数修改为7
20. webhook中的房间号增加更多验证

## Bug修复

1. 录制：修复添加虎牙直播间时，默认画质参数错误的bug
2. 录制：修复虎牙画质未生效的bug
3. 录制：修复斗鱼全局画质未获取到的bug
4. 录制：虎牙“星秀”分区直播不再破碎，也有可能带来其他问题，如果有请反馈
5. 录制：修复B站"避免hls自动分段"未生效的bug
6. 录制：修复B站“批量查询接口”某些情况下进行额外查询的bug
7. 修复二次编辑时话题未被保存的bug [#51](https://github.com/renmu123/biliLive-tools/issues/51)
8. 修复启动后进入时视频预设可能未正常显示的bug

# 1.8.0

## 主要更新

1. 完善对B站直播录制的支持，包括了b站所有支持的流，以及更多的控制参数
2. 新增了web版本更多功能支持
3. 新增了更多的自动化，如账号cookie自动更新，审核通过后删除视频，硬盘容量检测，来减少错误后的处理成本
4. 更新ffmpeg支持了flv非标hevc，增加了更多ffmpeg选项，支持了scale的硬件过滤器

## 破坏性更改

**更新ffmpeg版本，新增对flv下非标hevc的支持，如果遇到硬件编码无法使用，请尝试更新驱动，或尝试更新较老版本的ffmpeg，n卡驱动要求570及以上**

1. 由于斗鱼支持精细画质，画质需要重新配置，默认为最高画质

## 功能

1. 转码页面支持压制弹幕 [#45](https://github.com/renmu123/biliLive-tools/issues/45)
2. 首页压制支持web版本
3. 新增选项支持自动更新账号授权
4. 用户页新增复制cookie按钮
5. B站录制支持hls以及fmp4的avc以及hevc，~~**hls及fmp4流录制一个小时后被自动分段，如果你确定主播的流没有flv，请确保分段时间不为一个小时**~~通过代理并重写m3u8来支持分段
6. 上传支持审核通过后删除选项
7. B站&斗鱼录制支持“画质匹配重试次数”选项
8. 支持录播姬&直播录制文件夹空间检测通知
9. Webhook压制配置支持“限制处理时间”参数
10. 斗鱼支持精细画质选项
11. B站录制支持批量查询接口，**只有此版本后添加的直播间才支持**
12. 支持下载虎牙录播
13. 移除单独的硬件解码选项，新增n卡,qsv,a卡在某些情况下支持使用硬件scale过滤器选项，增加速度，**可能会破坏自定义滤镜，如果有请报告**
14. 任务队列中支持删除ffmpeg失败和完成状态下的输出文件

## 优化

1. 优化任务查询的轮询，现在只会在任务页查询，数量功能使用sse实现
2. 优化web的文件夹选择框
3. 优化配置文件导入
4. 斗鱼弹幕录制增加自动重连以及错误报告
5. 弹幕预设保存增加验证
6. 录制命名规则修改增加提示避免错误修改
7. 优化webhook中上传的限制时间的实现，修改为加入队列，之后自动启动
8. 切片导出时支持忽略弹幕选项
9. 优化录制时停止功能，修改为暂停此场录制
10. 为录制的弹幕中增加开播时间元数据
11. 移除“观看直播功能”
12. web版支持视频合并选择文件夹
13. 优化docker镜像大小
14. 重构视频下载，增加部分验证
15. 分辨率插值算法默认参数修改为 'auto'，也即由滤镜自行决定；libsvtav1的preset默认值修改为10；amf增加preset参数；ffmpeg支持编码线程数参数
16. 优化web登录提示，增加登出按钮
17. 放松webhook"上传非弹幕版"选项限制，当选项开启时，上传非弹幕版不会触发删除源文件相关操作
18. 弹幕转换支持“跳过存在文件选项”
19. ffmpeg预设保存时增加更多验证

## Bug修复

1. 修复在“上传非弹幕版”时同时选择“转封装为mp4”选项有概率失败的bug
2. 修复视频下载，视频合并在web下某些情况下错误的bug
3. 修复docker默认字体被覆盖的bug

# 1.7.2

## 优化

1. 优化弹幕转换的中礼物相关的提示
2. 隐藏“发送至webhook”功能，某些情况下可能导致奇怪的问题
3. 录制功能的调试模式默认值修改为开启
4. log等级配置的更改实时生效
5. 为B站预设新增封面文件大小校验

## Bug修复

1. 修复b站接口更改导致的分p续传失败的bug
2. 修复录制单独设置B站录制账号不生效的bug
3. 修复某些情况下导入配置文件失败的bug

# 1.7.1

## 功能

1. 录制支持选项快速转换为mp4格式
2. 用户页新增更新授权按钮

## Bug修复

1. 修复某些情况下B站录制弹幕解析失败
2. 修复录制模式调试日志无法关闭的bug
3. 修复某些情况下录制未被中断的bug
4. 修复列表模式下监听状态文案错误的bug
5. 修复录制单独设置B站录制账号未正确显示的bug
6. 修复账号过期时间未显示的bug
7. 修复切片时视频获得焦点时无法使用空格暂停的bug
8. 修复切片在未选择弹幕时仍显示高能进度条的bug
9. 修复切片弹幕未正常显示的bug

# 1.7.0

## 破坏性更新

1. **~~为了多端兼容性考虑，字体的获取不再使用浏览器特有的api，此项更新后可能出现字体显示错误的情况。~~ 为了兼容性考虑，客户端仍使用web api，web端将使用新api，两者可能并不兼容**
2. **封面将统一保存在文件夹下，一来为了多端兼容性、二来更方便的进行配置迁移，大概不会破坏目前的兼容性，还请自查，如果是web版本，只有本版本上传的才能预览**

## 功能

1. 支持斗鱼、虎牙、B站直播录制，感谢[LiveAutoRecord](https://github.com/WhiteMinds/LiveAutoRecord)，绝大部分录制代码都来自该项目
2. web版本支持，现在可以使用web来管理cli或者远程本地，并非有所有客户端功能都会被支持，**如果你的接口是http协议，由于浏览器安全措施，需要关闭https和http混合的安全选项，或者选择[自部署](https://github.com/renmu123/biliLive-webui/tree/webui)**，线上地址：https://bililive.irenmu.com
3. ffmpeg预设中的"时间戳"功能支持字体跟随弹幕预设，自定义内容格式（具体见[strftime](https://strftime.org/)，`:`需要转义），额外自定义参数（见[ffmpeg文档](https://ffmpeg.org/ffmpeg-filters.html#drawtext-1)） [#38](https://github.com/renmu123/biliLive-tools/issues/38)，优化webhook中参数的获取
4. 支持 [push-all-in-cloud](https://github.com/CaoMeiYouRen/push-all-in-cloud) 推送
5. 更新额外的上传线路，**设置自定义上传先线路的可能需要手动更新，虽然也做了兼容**
6. 压制时ass支持高能进度条
7. 预览支持高能进度条
8. 重写切片部分UI，主要是高能进度条与弹幕搜索，目标是减少会导致中断的操作，新增`ctrl+k`和`ctrl+shift+k`快捷键，移除sc视图
9. 压制支持推送到webhhook
10. B站下载支持设置最大任务处理数，只下载音频选项，超时重试逻辑
11. B站上传支持限速

## 优化

1. 修改弹幕预设默认值，字体大小：38->40、阴影：1->0、描边：0->1、滚动显示区域：1->0.7、显示礼物框：显示->不显示、Linux默认字体：思源黑
2. 修改英伟达默认ffmpeg参数：medium->fast
3. ffmpeg最大任务数默认值修改为3，B站上传默认值修改为2
4. 配置备份支持封面
5. log查看页面支持导出，移除任务栏菜单的“打开log文件夹”选项
6. 优化任务查询接口
7. **为自动评论添加提示，谨慎使用，可能会导致评论被shadowban，以及可能的风控等级上升**
8. ffmpeg依赖版本升级
9. 转码、弹幕转换支持相对文件夹、完成后删除源文件选项
10. 优化队列清除记录接口请求

## Bug修复

1. 修复访问不存在的接口时错误返回信息
2. 修复CLI有概率错误退出的bug（蜜汁这个版本就没有了）
3. 修复视频预设标题超过80字符无法保存的bug [#41](https://github.com/renmu123/biliLive-tools/issues/41)
4. 修复windows下的删除到回收站失效
5. 修复关闭登录弹框时未清除定时器 [#43](https://github.com/renmu123/biliLive-tools/issues/43)
6. 修复使用copy预设切片时时间戳错误的情况

# 1.6.2(2024.12.5)

## CLI

修复无法使用的bug

# 1.6.1(2024.12.1)

## 优化

1. 增加web版本不一致提示

## Bug修复

1. 修复某些情况下客户端页面可能空白的情况
2. 修复webhook开启“转换后移除源文件”选项后弹幕未被删除的bug
3. 修复弹幕黑名单用户名的描述错误
4. 修复转码功能中对预设“视频分辨率”无效的bug [#37](https://github.com/renmu123/biliLive-tools/issues/37)
5. 修复续传时无法选择在合集中稿件的bug
6. 修复编码器为copy时显示滤镜输入框的bug
7. 修复某些情况下 CLI 写入日志失败

# 1.6.0(2024.11.12)

历时两个多月的大版本来了，虽然主要的几个功能（如直播录制、docker版本）这个版本都没有发布，但是地基已经打好，下个版本见。

但是还是实现了一些有意思的功能，我其中最喜欢的还是添加了B站审核状态的通知，不需要再为关注状态而心累。  
ffmpeg支持滤镜给了更大的操作空间来处理视频，硬编码时间到视频中能给切片man更大的便利，不必再根据时间来反推精彩的点。

## 破坏性变更

1. **上传预设标题支持模板用于替代webhook中的标题模板，目前如果预设标题中不存在占位符，为了兼容性考虑，依然使用webhook配置，预计后续版本中会移除此字段，请使用者尽快迁移**
2. **B站登录信息加密保存，也可以使用环境变量`BILILIVE_TOOLS_BILIKEY`自定义密钥，web版本用户尤其推荐，自定义前请先退出原有全部账号，windows下环境变量修改后可能需要重启电脑方能生效**

## 功能

1. B站视频审核状态检测通知
2. 支持DDTV webhook，**需要将DDTV的软件“设置-文件与路径设置-录制文件保存路径”设置为绝对路径**
3. 弹幕转换新增“时间偏移”参数
4. 斗鱼下载支持清晰度选择、不下载弹幕、覆盖控制选项
5. B站下载支持覆盖控制选项
6. ffmpeg参数支持视频滤镜选项
7. 支持硬编码时间参数到视频中，优先从webhook中读取、其次是弹幕元数据（支持录播姬、blrec、本软件下载的录播）、最后是视频元数据（如录播姬注释），即使你开启此选项，也是有可能不被渲染的
8. amf相关编码支持硬件解码
9. 在上传弹幕版本时同时支持上传非弹幕版

## 优化

1. 优化标题变量名插入时的位置
2. 优化任务的持续时间计算
3. 弹幕配置的简易模式默认为false
4. 为部分UI增加右键菜单 [#26](https://github.com/renmu123/biliLive-tools/issues/26)
5. 为已有的ffmpeg配置部分参数添加默认值
6. 标题模板支持 `{{roomId}}` 房间号参数
7. 队列增加暂停按钮
8. 上传预设中标签修改为不得超过十个
9. 重构上传预设标签输入框
10. 切片时支持不选中弹幕分割
11. window下cli支持ffmpeg任务暂停以及高能进度条
12. 将B站重试次数的默认值设置为7，时间为7秒

## Bug修复

1. 修复任务队列错误显示B站稿件提交后的“打开文件”按钮
2. 修复webhook从未设置上传者修改为有上传者时，将过去的稿件一并上传的bug
3. 修复windows下cli的打包错误
4. 修复上传重试次数设置未生效的bug，[上游修复](https://github.com/renmu123/biliAPI/commit/ee5611b8ffe2f8c49aba972ed9aa85b44a498bc9)
5. 修复导出切片出“跳过存在文件”失效的bug

## 其他

**将部分函数使用http协议重构，如果有bug请反馈，为之后的web版做准备**

# 1.5.3(2024.11.5)

## 优化

1. 由于简介好像统一为2000字了，移除额外的请求
2. 多p视频支持加入合集 [#33](https://github.com/renmu123/biliLive-tools/issues/33)

## Bug修复

1. 修复某些情况下无法导入配置文件的bug

# 1.5.2(2024.10.11)

## 功能

1. server酱<sup>3</sup>支持
2. 弹幕转换支持不保存屏蔽弹幕（仅支持部分，不支持主动屏蔽的弹幕） [#31](https://github.com/renmu123/biliLive-tools/issues/31)
3. B站上传选项支持可见范围参数

## 优化

1. 弹幕转换设置时的分辨率参数在开启“自适应分辨率”参数时仍可修改

## Bug修复

1. 修复某些情况下上传视频时任务状态持续为运行中 [#30](https://github.com/renmu123/biliLive-tools/issues/30)
2. 修复下载视频时默认视频标题中非法字符串未被过滤的bug
3. 修复上传时部分错误未被重试

# 1.5.1

## Bug修复

1. 修复host为0.0.0.0情况请求错误的bug [#23](https://github.com/renmu123/biliLive-tools/issues/23)

# 1.5.0

## CLI

由于我对CLI功能的不重视，~~大概也没人用~~，导致年久失修~~之后我一定好好测试~~，请升级的用户按照最新[文档](https://github.com/renmu123/biliLive-tools/tree/master/packages/CLI)重新进行配置并测试

**`binFolder`参数已被移除，请为可执行文件单独配置**

## 功能

1. B站上传优化，分P分开上传，支持上传重试、重试延迟、线路、并发、同时上传限制、自动评论检查间隔选项，暂时没有添加如手动重试等更多控制功能，如果有bug请反馈
2. webhook标题支持ejs模板引擎，具体使用见文档 ([#21](https://github.com/renmu123/biliLive-tools/issues/21))
3. 新增log直接查看功能
4. ffmpeg配置增加缩放算法，分辨率默认值修改为2880x1620
5. 缩放支持先缩放后渲染和先渲染后缩放两种模式
6. 用户页增加B站帐号过期时间
7. 弹幕过滤
   - 目前支持三种屏蔽方式，分别是弹幕内容，uid，用户名，需以**英文逗号**分隔
   - 弹幕内容：部分匹配，包含sc内容
   - uid：全匹配，格式为<10995238>，弹幕姬用户注意，即是你开启了记录raw，出于性能原因，此过滤也是无法使用的，请使用用户名替代
   - 用户名：全匹配，格式为[暮色312]

## 优化

1. 应用关闭时，对临时数据进行清理
   ~~切片时支持不选中弹幕分割~~忘记做了
2. 手动取消任务时不会触发错误事件
3. 斗鱼弹幕元数据增加`video_start_time`参数
4. webhook标题支持预览输出
5. 移除完成后删除源文件和完成后打开文件夹功能，由于这两个选项在各个页面中或无效或存在问题
6. 增加设置栏目
7. 移除弹幕转换的"同一用户相同礼物自动合并的时间窗"功能，上游[移除](https://github.com/hihkm/DanmakuFactory/pull/89)
8. 优化弹幕判空函数

## 其他

**将部分函数使用http协议重构，如果有bug请反馈，为之后的web版做准备**

## Bug修复

1. 修复断播续传设置关闭失效的bug
2. 修复弹幕姬未保存raw的sc价格，[上游修复](https://github.com/hihkm/DanmakuFactory/pull/91)
3. 修复某些情况下的缓冲区溢出，[上游修复](https://github.com/hihkm/DanmakuFactory/pull/94)

# 1.4.0

## 功能

1. 上传配置支持话题
2. webhook支持只在某段时间执行上传操作
3. 为首页增加预览窗弹框，**预览仅供参考，以实际渲染为主！**
4. 切片功能页支持高能弹幕以及sc分析，xml和ass均支持高能进度条，但是两者在不同的配置下会不同，两者的解析有不少区别
5. 为工具页面的确认按钮提供快捷键“ctrl+enter”快捷键操作
6. 优化设置中的可执行文件路径设置，增加选项是否开启自定义，默认为关，关了则使用软件默认路径，**之前有过自定义的需要手动启动**
7. 支持压缩包便携模式，数据保存在可执行文件路径下，在可执行文件所在文件夹创建一个`portable`文件，无拓展名如`.txt`
8. 支持斗鱼录播下载
9. 切片支持弹幕搜索

## 优化

1. 续传支持翻页
2. 优化文件拖拽栏拖拽
3. 错误推送事件会返回错误信息了
4. 当设置任务数量限制后，每当有任务暂停时，未开始任务会自动开始
5. 优化部分函数下读取视频时长失败时的错误处理
6. 优化弹幕姬弹幕大文件下高能弹幕的性能
7. 优化B站上传的重试机制

## Bug修复

1. 修复某些xml文件高能弹幕解析错误的bug
2. 修复DanmakuFactory的blrec价格解析错误，[由上游修复](https://github.com/hihkm/DanmakuFactory/pull/85)
3. 修复DanmakuFactory某些情况下转换ass内容错误，[由上游修复](https://github.com/hihkm/DanmakuFactory/pull/87)
4. 修复DanmakuFactory sc文本存在`\n`时，渲染ass错误，由[上游修复](https://github.com/renmu123/DanmakuFactory/commit/0df54629b382b3398bcea2be8a06e6e45f241ba3)
5. 修复推送成功事件被错误设置为开始事件的bug
6. 修复登录二维码第二次使用时错误使用上一个的bug

# 1.3.0

## DanmakuFactory性能优化

**win版本的DanmakuFactory并非使用官方项目，而是使用[自编译版本](https://github.com/renmu123/DanmakuFactory/tree/test)，大幅优化录播姬弹幕的转换速度**

## 切片工具页

很高兴给大家带来这个功能，这个功能是在软件一开始就被定下来制作的功能，由于某些原因~~懒~~一直被拖到了现在，这个版本终于和大家见面了，功能本身并不复杂，一些UI如何实现比较费我的脑子。

支持[lossless-cut](https://github.com/mifi/lossless-cut)项目导入直接读取~~使用该软件的用户有福了~~
，读取后可以针对视频和弹幕来进行局部渲染，如果你不使用该软件，我们页支持在软件中直接增加片段，以及支持ass在视频中渲染，本来不想做这个功能的，因为losslese-cut的体验已经非常优秀了，但写着写着就写完了，该工具页也带来了快捷键的支持。

你也可以在本软件中编辑后保存到llc项目，便于你进行二次编辑。

### 我们支持哪些快捷键

- `ctrl+s` 保存到llc项目
- `ctrl+shift+s` 另存为llc项目
- `ctrl+enter` 导出
- `ctrl+z` 撤销
- `ctrl+shift+z` 重做
- `I` 在当前时间开始当前片段
- `O` 在当前时间结束当前片段
- `up` 上一个片段
- `down` 下一个片段
- `del` 删除片段
- `space` 播放/暂停
- `ctrl+left` 后退1秒
- `ctrl+right` 前进1秒

## 功能

1. 首页工具栏支持续传
2. 增加切片工具页
   1. 支持导入lossless-cut项目文件
   2. 支持ctrl+s,ctrl+shift+s,ctrl+z,ctrl+shif+z,f2等快捷键，更多见文档
   3. 支持编辑后保存lossless-cut项目文件
   4. 支持局部渲染
3. qsv支持预设参数
4. 弹幕设置-不透明度设置修改为百分比参数，原参数弃用，**请使用者进行手动迁移修改**
5. 支持配置导入和导出
6. 弹幕转换支持“显示用户名”参数

## 优化

1. 优化弹幕黑名单使用原生实现
2. 优化webhook视频标题输入变量优化
3. 为应用添加最小宽高
4. 重构webhook方便写单元测试
5. 队列页面更好的错误显示

## Bug修复

1. 修复另存为ffmepg的cpu默认预设后切换其他部分编码器会转换失败的bug
2. 修复ffmpeg批量添加时最大任务设置可能失败的bug
3. 修复工具页切换时页面未被缓存的bug
4. 修复某些情况下无法修改稿件简介的[bug](https://github.com/renmu123/biliLive-tools/issues/4#issuecomment-2233626419)
5. 修复多P上传的暂停错误，由[上游修复](https://github.com/renmu123/biliAPI/commit/b07b25a2a7c61177abdc0d5b893e610d96b56ef1)
6. 修复上传暂停后进度计算错误，由[上游修复](https://github.com/renmu123/biliAPI/commit/c5106bc8710d950590878f3874323673414c5055)
7. 修复DanmakuFactory可执行路径存在空格时无法处理的bug
8. 修复文件拖拽栏可以选择任意文件的bug

# 1.2.0

## 功能

1. 弹幕密度增加按条数配置
2. 转封装页面升级为转码页面，支持对视频进行重编码
3. 版本更新后首次进入出现更新日志

## 优化

1. 工具页UI优化
2. ffmpeg预设增加copy预设
3. 弹幕压制时如果视频编码器为copy则报错
4. 弹幕配置的“简易模式”可以被记住

## Bug修复

1. 修复多个b站账户同时操作时cookie有概率混淆 [#16](https://github.com/renmu123/biliLive-tools/issues/16)
2. 修复“断播续传”与“使用直播间封面”功能同时使用时，“使用直播间封面”功能失效的bug [#17](https://github.com/renmu123/biliLive-tools/issues/17)
3. 修复webhook增加房间时保存了额外不必要数据的bug
4. 修复“打开稿件”按钮错误的bug

# 1.1.0

## 功能

1. ntfy推送支持
2. 系统推送支持，仅限app,CLI无法使用
3. webhook支持"不压制后处理"
4. 新增对ffmepg 编码器copy参数的支持
5. 新增对ffmepg audio参数的支持
6. webhook上传标题支持`{{HH}}``{{mm}}``{{ss}}`小时，分钟，秒格式化字段
7. Linux下的zip包支持

## 优化

1. 弹幕转换&转封装保存到特定文件夹时验证文件夹是否存在
2. 修改菜单栏展开时占据的空间，展开状态可以被记住

## Bug修复

1. 修复webhook弹幕转换后未清理临时ass文件的Bug
2. 修复webhook中“使用文件作为文件名”失效的bug

# 1.0.0

**整体架构调整，为支持CLI以及网页版做准备，如果有任何bug请及时反馈**

## 开发者的屁话

经过的大半年的开发，这个软件总算进入了1.0版本，时间是过得真快啊，我推得某些V都因为某些原因不看了，我也用不着传录播了，自己用得次数反而变少（笑），只是偶尔传传自己的录播，都怪B站屎一样的上传系统。

感谢那些帮助软件迭代开发的用户，我也希望这个软件可以帮助到部分有需要的人，减少一点做录播的门槛，，节约些许时间，但请让我知道你们正在使用本软件，无论是B站带上软件tag还是赞助我[爱发电](https://afdian.net/a/renmu123) 、[B站充电](https://space.bilibili.com/10995238)还是关注[我](https://space.bilibili.com/10995238)

接下来谈一下这个项目之后可能的需求，优先会做我自己的需求~~已经没啥需求了~~，如果你有什么需求，可以提issue，如果你不提那我肯定看不到  
~~1. 我一直很想做的是根据弹幕出现频次做切片功能，但是因为我不切片了，所以这个功能被鸽了~~
~~2. web版的支持以及cli的扩充，这个需求不有趣，所以看心情~~

1. 批量压制转码工具页，UI已经脑补完了
2. 斗鱼录播下载，很奇怪市面上竟然没有类似的工具
3. srt ai翻译，单纯是为我自己偶尔的烤肉

## webhook端点修改

**webhook的请求端点修改，请使用者进行迁移**
B站录播姬：`/webhook`修改为`/webhook/bililiverecorder`  
blrec：`/blrec`修改为`/webhook/blrec`  
自定义：`/custom`修改为`/webhook/custom`

## CLI的使用

CLI是GUI的拓展，使用前需要设置相关目录，由于配置文件很多且复杂，推荐在GUI中生成并进行修改配置后复制到CLI所配置的目录，或直接将目录设置为GUI的配置目录。  
暂时只支持webhook相关的指令，也即启动webhook server，可以避免启动electron带来的消耗。

**CLI版本暂时不支持删除到回收站，高能进度条功能**

## 最大任务数的相关说明

1. 目前只支持ffmepg任务最大任务数，可以在“设置-任务-ffmpeg最大任务数”中进行设置，默认为不限制
2. 手动暂停的任务不会被自动启动
3. 当任务暂停时，不会有任务被自动启动，也就是说只有当任务完成或者失败时才会自动启用下一个未开始的任务
4. 高能进度条任务会自动进行，因为速度会很快

## 特性

1. 为文件选择栏增加更多功能
2. 暗色模式支持
3. 视频预设增加“高级选项”参数，支持自定义ffmpeg输出参数，libsvtav1高级参数默认为`-svtav1-params tune=0`，libsvtav1支持10bit参数，qsv支持ICQ模式
4. cli支持
5. ffmpeg任务支持设置最大任务数
6. 为ffmpeg任务在“中止”操作时添加“保存进度”选项， **默认不保存，之前行为为默认保存**
7. 为弹幕转换增加屏蔽词功能，如果出现开启后无法转换的情况请反馈
8. 弹幕转换任务支持取消操作
9. 新增 `danmakuFactory路径`、`port`、`host`配置，webhook服务器自启动，默认为18010端口
10. 新增 `/webhook/bililiverecorder` 、`/webhook/blrec`、`/webhook/custom` webhook端点，移除`/webhook`、`/blrec`、`/custom`端点

## 优化

1. ffmpeg 版本升级至7.0
2. 登录优化（退出账号后默认使用第一个账号）
3. 修改ffmpeg预设中cbr名称为“平均比特率”
4. server酱的key输入框type设置为password
5. 修改视频合并的进度条计算，现改为使用时间长度计算，由于ffmpeg7.0中合并时frame参数不见了
6. 修改上传参数的排序，尽量与B站web端保持一致
7. 优化webhook上传后aid查询
8. 交换“中止”和“删除记录”的icon
9. 为部分弹框增加“不再提示”按钮
10. 在webhook弹幕转换时复制输入文件到临时文件夹来避免某些情况下danmafactory读取文件失败，比如文件名有emoji
11. hvenc下cq**默认值修改为28**，**使用的是-rc vbr而非-rc constqp**

## Bug修复

1. 修复hvenc下cq失效的bug
2. 修复hvenc下预设名称错误的bug [#13](https://github.com/renmu123/biliLive-tools/pull/13)
3. 修复libsvtav1 预设展示错误，**默认值修改为6**
4. 修复某些情况下登录后获取信息失败
5. 修改弹幕为空的判断逻辑，如果文件中存在`</d>`, `</gift>`, `</sc>`, `</guard>`任意标签则认为不为空
6. 修复blrec的webhook无法使用的bug [#15](https://github.com/renmu123/biliLive-tools/issues/15)

# 1.0.0-aplha.1

**上个版本的host设置有误，可能导致webhook无法访问，请修改为127.0.0.1（仅对本机开放），或0.0.0.0（其他机器可访问）**  
**整体架构调整，为支持CLI以及网页版做准备，如果有任何bug请及时反馈**  
**webhook的请求端点修改，请使用者尽快进行迁移，将会在1.0.0正式版中被移除**

B站录播姬：`/webhook`修改为`/webhook/bililiverecorder`  
blrec：`/blrec`修改为`/webhook/blrec`  
自定义：`/custom`修改为`/webhook/custom`

## 最大任务数的相关说明

1. 目前只支持ffmepg任务最大任务数，可以在“设置-任务-ffmpeg最大任务数”中进行设置，默认为不限制
2. 手动暂停的任务不会被自动启动
3. 当任务暂停时，不会有任务被自动启动，也就是说只有当任务完成或者失败时才会自动启用下一个未开始的任务
4. 高能进度条任务会自动进行，因为速度会很快
5. webhook中的mp4转码任务不会受限制

## CLI的使用

CLI是GUI的拓展，使用前需要设置相关目录，由于配置文件很多且复杂，推荐在GUI中生成并进行修改配置后复制到CLI所配置的目录，或直接将目录设置为GUI的配置目录。  
暂时只支持webhook相关的指令，也即启动webhook server，可以避免启动electron带来的消耗。

**CLI版本暂时不支持删除到回收站，高能进度条功能**

### 配置

使用前通过 `biliLive config gen` 生成默认配置文件，如果你已经安装客户端，相关配置会被自动设置（仅限win）

```js
{
  port: 18010, // 启动端口，如果不希望与客户端的冲突，请修改为其他端口号
  host: "127.0.0.1",  // host
  configFolder: "", // 配置文件夹，推荐在GUI中生成并进行修改配置后复制到CLI所配置的目录，可在“打开log文件夹”上一层文件夹找到
  binFolder: "",  // 二进制文件夹，如果你配置了选项，那么默认会从这个文件夹读取相关二进制文件
  ffmpegPath: "ffmpeg.exe", // 覆盖binFolder中的ffmpeg二进制路径
  ffprobePath: "ffprobe.exe",  // 覆盖binFolder中的ffprobe二进制路径
  danmakuFactoryPath: "DanmakuFactory.exe",  // 覆盖binFolder中的DanmakuFactory二进制路径
  logPath: "main.log",  // log文件路径
}
```

## 特性

1. cli支持
2. ffmpeg任务支持设置最大任务数
3. 为ffmpeg任务重在“中止”操作时添加“保存进度”选项， **默认不保存，之前行为为默认保存**
4. 主题现在可以跟着系统主题自动变化了
5. 为文件选择框增加“清空”操作

## 其他

1. 修改host默认值为 127.0.0.1
2. 修改部分深色模式的UI
3. 修改视频合并的进度条计算，现改为使用时间长度计算，由于ffmpeg7.0中合并时frame参数不见了
4. 修改上传参数的排序，尽量与B站web端保持一致

## Bug修复

1. 修复未正确记录任务相关的log
2. 修复log level未正确初始化的bug
3. 修复某些文件选择栏无法添加文件的bug
4. 修复ffmpeg 7.0版本下无法进行合并的 bug [#1265](https://github.com/fluent-ffmpeg/node-fluent-ffmpeg/pull/1265)

# 1.0.0-alpha

**本版本的host设置有误，可能导致webhook无法访问，请修改为127.0.0.1（仅对本机开放），或0.0.0.0（其他机器可访问）**

**这个版本有时间就把架构改了，经过大半年的开发，终于要进入1.0.0版本了，虽然还有好几个想做的需求没做**  
**整体架构调整，为支持CLI以及网页版做准备，如果有任何bug请及时反馈**  
**webhook的请求端点修改，请使用者尽快进行迁移，将会在1.0.0正式版中被移除**

B站录播姬：`/webhook`修改为`/webhook/bililiverecorder`  
blrec：`/blrec`修改为`/webhook/blrec`  
自定义：`/custom`修改为`/webhook/custom`

## 特性

1. 新增 `danmakuFactory路径`、`port`、`host`配置，webhook服务器自启动，默认为18010端口
2. 新增 `/webhook/bililiverecorder` 、`/webhook/blrec`、`/webhook/custom` webhook端点
3. 优化工具页的文件选择栏&部分组件UI优化
4. 暗色模式支持
5. 视频预设增加“高级选项”参数，支持自定义ffmpeg输出参数，libsvtav1高级参数默认为`-svtav1-params tune=0`，libsvtav1支持10bit参数，qsv支持ICQ模式
6. 为部分弹框增加“不再提示”按钮

## 其他

1. ffmpeg 版本升级至7.0
2. 登录优化（退出账号后默认使用第一个账号）
3. 修改ffmpeg预设中cbr名称为“平均比特率”
4. server酱的key输入框type设置为password

## Bug 修复

1. 修复hvenc下cq失效的bug，**默认值修改为28**，**使用的是-rc vbr而非-rc constqp**
2. 修复hvenc下预设名称错误的bug [#13](https://github.com/renmu123/biliLive-tools/pull/13)
3. 修复libsvtav1 预设展示错误，默认值修改为6
4. 修复某些情况下登录后获取信息失败

## 开发

1. 使用pnpm包管理器，修改架构为mono repo

# 0.13.0

**移除biliup支持**

## 特性

1. 移除biliup支持
2. 支持上传任务审核后自动评论
3. 优化下载任务选择
4. 新增最小化任务栏和关闭到任务栏选项，支持记住窗口位置和大小

## Bug修复

1. 修复某些情况下无法保存配置的bug

## 其他

1. electron 依赖升级至30版本

# 0.12.0

**预计之后的版本会移除biliup的支持，如果有还在使用的用户且认为有保留必要的，请发issue**

## 特性

1. 为通知增加测试按钮
2. 为webhook增加完成后删除文件选项
3. 支持开机自启动
4. 投稿分区修改为动态获取，支持不同分区的简介字数不同
5. 优化上传UI，支持修改分P名称以及拖动排序

## Bug fix

1. 修复高能进度配置项设置为全局失败的bug
2. 修复`nvenc`相关编码错误的默认预设参数

# 0.11.0

**预计之后的版本会移除biliup的支持，如果有还在使用的用户且认为有保留必要的，请发issue**

## 特性

1. 修改任务队列为在首页请求
2. 为不同任务增加不同的自定义参数，如下载速度，比特率，速度
3. webhook支持转封装为mp4选项
4. 弹幕压制支持文件名中带有空格的弹幕文件
5. 鼠标悬浮于进度条之上显示百分比进度
6. 上传预设合集增加“小节”，“此稿件不生成更新推送”选项、增加“二创声明”选项
7. webhook标题支持“使用文件名”选项
8. 为文件选择栏，统一增加“所有文件”选项
9. 为压制任务页面增加m4s支持
10. 房间号为空保存时增加提示

## Bug fix

1. 修复webhook中压制任务错误后状态未进行流转
2. 修复上传暂停后无法继续开始的bug
3. 修复弹幕为空时，压制失败的bug
4. 修复上传失败时，触发两次错误通知的bug

# 0.10.0

## 特性

1. 增加通知功能，支持邮件，server酱，tg bot
2. 弹幕压制支持分辨率缩放，可用于激活b站4k档位保证更高码率
3. nvidia相关编码增加cq和preset参数，以及支持硬件解码
4. 检查更新使用Chromium原生网络库，支持系统代理
5. “下载页”解析链接时增加加载过渡效果
6. 续传时添加提醒：已在合集中的稿件无法添加分P

## Bug fix

1. 修复ffmpeg设置中libsvtav1错误的预设参数
2. 修复无法为审核中的稿件续传的bug
3. 修复高能进度配置项设置为全局失败的bug

# 0.9.0

## 特性

1. 下载视频功能
2. 支持自定义webhook
3. webhook账号支持设置为无
4. 为视频合并增加默认标题
5. 部分按钮UI修改为图标
6. “打开文件夹”功能在打开时会尽可能选中文件

## Bug修复

1. 修复“弹幕转换”页面的“完成后打开文件夹”功能失效
2. 修复ffmpeg任务在暂停后删除任务后，ffmpeg进程未被释放的bug
3. 修复设置了房间号的情况下，全局上传预设为空时，不使用房间号内设置的预设的bug

# 0.8.2

## 特性

1. “压制任务”输出文件添加默认文件名
2. “压制任务”添加到队列后删除文件列表
3. 为队列添加名称筛选

## Bug fix

1. 删除“压制任务”时使用xml生成的中间临时ass文件
2. 修复“压制任务”的“移除源文件”选项为只有完成全部步骤后才会执行

# 0.8.1

**修复兼容性导致的新用户配置生成错误** 新用户请勿使用0.8.0版本

## Bug fix

1. 修复未勾选“高能进度条”时，ass文件无法用于压制的bug
2. 修复兼容性导致的新用户配置生成错误

## 特性

1. 为上传预设增加重命名操作
2. 为另存为与重命名操作增加回车快捷方式
3. 修改检查更新的代理github域名，我不D了
4. 取消ffmpeg任务的中断操作，中断操作的行为更换为中止操作

# 0.8.0

## Breaking change

webhook配置黑名单支持通配符，配置从黑名单优先修改为房间优先。  
之前为：黑名单优先，如果配置了黑名单，那么房间配置为开启也是没有效果的。  
现在修改为：房间配置优先，即如果房间配置了开启，那么即使配置黑名单也是无效的

## Bug fix

1. 修复某些情况下主页“完成后打开文件夹”选项失效
2. 修复主页弹幕预设没有“保存预设”选项
3. 修复webhook中弹幕自适应分辨率bug
4. 修复某些情况下上传预设设置错误的bug

## 特性

1. webhook支持使用直播间封面
2. 支持高能进度条
3. webhook标题支持更多参数
4. 上传预设支持合集参数
5. 优化房间配置
6. 增加录播姬工作目录可用性检查
7. 中断任务不再被认为完成状态，不会执行后续操作
8. UI优化
9. 为主页面的部分配置添加持久化

## 其他

依赖升级
UI优化

# 0.7.0

支持了非biliup上传，如需使用biliup上传，请在设置修改
房间支持单独开启关闭，已有数据默认为关，请手动开启

## 特性

1. 多账号支持
2. 移除biliup登录选项
3. 房间支持单独开启关闭，与黑名单共存
4. “断播续传”支持自定义时间间隔
5. 上传支持更多配置项，如关闭弹幕，关闭评论，开启精选评论，自制声明，开启充电面板
6. **支持非biliup上传**
7. 简介增加艾特用户功能
8. 增加赞赏功能
9. 退出时如果有任务存在增加提醒
10. 如果检测到webhook server从关闭更改为开启状态，提醒用户重启
11. 弹幕分辨率支持自适应视频分辨率

## 其他

1. 重构webhook房间配置
2. 重构配置项相关代码
3. 依赖升级

## Bug修复

1. 修复上传视频验证失效的bug

# 0.6.0

1. 支持同场直播上传到同一投稿
2. 如果预设正在被使用，删除时增加额外提醒
3. 重构弹幕预设的实现
4. 修复登录时未保存cookie的bug

# 0.5.0

1. 优化webhook，支持弹幕压制后上传
2. electron升级到28.0.0
3. 修复更换b站账号后cookie未刷新的问题
4. 增加非biliup实现的登录
5. 增加ffmpeg的预设设置
6. ffmpeg任务区分中断和中止操作
7. 修复弹幕密度默认设置错误
8. 修复续传视频后不提醒的bug

# 0.4.0

新增blrec的webhook支持  
增加队列页面，所有任务移入队列执行  
修复合并功能的ffmpeg参数错误  
优化压制功能  
优化合并功能的进度条计算

# 0.3.1

修复“弹幕设置-画面设置-调试”选项无法使用  
卸载时删除用户数据  
增加弹幕的预设功能  
修改ffmpeg中断信号  
修复上传预设不同步bug  
修复confirm组件的bug  
增加压制时预计剩余时间的显示

# 0.3.0

支持上传视频至b站  
支持合并视频工具  
支持选择删除文件或者删除至回收站  
增加自动更新检测

# 0.2.0

1. 打包自动化
2. 修复找不到 ffprobe 的 bug
3. 修复弹幕文件无法覆盖的 bug
4. 支持修改 ffmpeg 和 ffprobe 的可执行文件路径
5. 打包了没有 ffmpeg 和 ffprobe 可执行文件的安装包

# 0.1.0

1. 支持 Danmufactory GUI
2. 支持 ffmpeg 转封装
3. 支持视频与弹幕压制
4. 支持压制时修改 ffmpeg 部分配置项
