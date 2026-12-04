<template>
  <n-modal v-model:show="showModal" :show-icon="false" :closable="false">
    <n-card
      style="width: 700px"
      :bordered="false"
      size="huge"
      role="dialog"
      aria-modal="true"
      class="card"
    >
      <n-form label-placement="left" :label-width="labelWidth">
        <n-form-item v-if="!isEdit">
          <template #label>
            <Tip
              text="直播间链接"
              tip="如果链接无法解析，请尝试使用标准直播间链接<br/>斗鱼：https://www.douyu.com/房间号<br/>虎牙：https://www.huya.com/房间号<br/>B站：https://live.bilibili.com/房间号<br/>抖音：https://live.douyin.com/房间号<br/>抖音：https://www.douyin.com/user/xxxxx<br/>小红书：http://xhslink.com/m/54KhCYhGUZA（手机端分享链接）<br/>TikTok：https://www.tiktok.com/@用户名/live"
            ></Tip>
          </template>
          <n-input
            v-model:value.trim="channelIdUrl"
            placeholder="输入后自动解析"
            :loading="channelIdResolving"
            @blur="onChannelIdInputEnd"
          >
          </n-input>
        </n-form-item>
        <template v-if="config.channelId">
          <n-form-item v-if="!isEdit">
            <template #label>
              <span class="inline-flex"> 主播名称 </span>
            </template>
            <n-input
              v-model:value.trim="owner"
              :disabled="true"
              placeholder="输入房间链接后自动解析"
            >
            </n-input>
          </n-form-item>
          <n-form-item :disabled="true">
            <template #label>
              <span class="inline-flex"> 房间号 </span>
            </template>
            <n-input
              v-model:value.trim="config.channelId"
              :disabled="true"
              placeholder="输入房间链接后自动解析"
            >
            </n-input>
          </n-form-item>
          <n-form-item v-if="config.providerId === 'XHS'">
            <template #label>
              <Tip
                text="小红书号"
                tip="如果需要使用cookie，那么这个选项必须填写，否则无法使用cookie"
              ></Tip>
            </template>
            <n-input v-model:value.trim="xhsRedId" placeholder="请输入小红书号（可选）" />
          </n-form-item>
          <n-form-item :disabled="isEdit">
            <template #label>
              <span class="inline-flex"> 备注 </span>
            </template>
            <n-input v-model:value="config.remarks" placeholder="请输入备注（可选）"> </n-input>
          </n-form-item>
          <n-form-item>
            <template #label>
              <span class="inline-flex"> 自动录制 </span>
            </template>
            <n-switch
              v-model:value="config.disableAutoCheck"
              :checked-value="false"
              :unchecked-value="true"
            />
          </n-form-item>
          <n-form-item>
            <template #label>
              <Tip
                text="发送至webhook"
                tip="你可以在设置中进行处理，主要用于弹幕压制以及上传功能"
              ></Tip>
            </template>
            <n-switch v-model:value="config.sendToWebhook" />
          </n-form-item>

          <h2>文件</h2>
          <template v-if="true">
            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.common.recorderType.text"
                  :tip="textInfo.common.recorderType.tip"
                ></Tip>
              </template>
              <n-select
                v-model:value="config.recorderType"
                :options="recorderTypeOptions"
                :disabled="globalFieldsObj.recorderType"
              />
              <n-checkbox v-model:checked="globalFieldsObj.recorderType" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip :text="textInfo.common.format.text" :tip="textInfo.common.format.tip"></Tip>
              </template>
              <n-select
                v-model:value="config.videoFormat"
                :options="videoFormatOptions"
                :disabled="globalFieldsObj.videoFormat"
              />
              <n-checkbox v-model:checked="globalFieldsObj.videoFormat" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  text="分段"
                  tip="0为不分段，默认为时间分段，单位分钟。<br/>如果以B,KB,MB,GB结尾，会尝试使用文件大小分段，<b>不推荐在ffmpeg引擎中使用</b>"
                ></Tip>
              </template>
              <n-input
                v-model:value="config.segment"
                :disabled="globalFieldsObj.segment"
                placeholder="请输入分段参数"
              />
              <n-checkbox v-model:checked="globalFieldsObj.segment" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>

            <n-form-item v-if="config.providerId === 'Bilibili'">
              <template #label>
                <Tip
                  :text="textInfo.bili.segmentOnTitleChange.text"
                  :tip="textInfo.bili.segmentOnTitleChange.tip"
                ></Tip>
              </template>
              <n-switch
                v-model:value="config.segmentOnTitleChange"
                :disabled="globalFieldsObj.segmentOnTitleChange"
              />
              <n-checkbox
                v-model:checked="globalFieldsObj.segmentOnTitleChange"
                class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>

            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.common.convert2Mp4.text"
                  :tip="textInfo.common.convert2Mp4.tip"
                ></Tip>
              </template>
              <n-switch
                v-model:value="config.convert2Mp4"
                :disabled="globalFieldsObj.convert2Mp4"
              />
              <n-checkbox v-model:checked="globalFieldsObj.convert2Mp4" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
          </template>

          <h2>直播流</h2>

          <n-form-item
            v-if="
              config.providerId !== 'Bilibili' &&
              config.providerId !== 'DouYu' &&
              config.providerId !== 'HuYa' &&
              config.providerId !== 'DouYin' &&
              config.providerId !== 'TikTok'
            "
          >
            <template #label>
              <span class="inline-flex"> 画质 </span>
            </template>
            <n-select
              v-model:value="config.quality"
              :options="qualityOptions"
              :disabled="globalFieldsObj.quality"
            />
            <n-checkbox v-model:checked="globalFieldsObj.quality" class="global-checkbox"
              >全局</n-checkbox
            >
          </n-form-item>

          <template v-if="config.providerId === 'Bilibili'">
            <n-form-item>
              <template #label>
                <Tip :text="textInfo.bili.uid.text">{{ textInfo.bili.uid.tip }}</Tip>
              </template>
              <n-select
                v-model:value="config.uid"
                :options="userList"
                label-field="name"
                value-field="uid"
                clearable
                :disabled="globalFieldsObj.uid"
              />
              <n-checkbox v-model:checked="globalFieldsObj.uid" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip :text="textInfo.bili.quality.text" :tip="textInfo.bili.quality.tip"></Tip>
              </template>
              <n-select
                v-model:value="config.quality"
                :options="biliQualityOptions"
                :disabled="globalFieldsObj.quality"
              />
              <n-checkbox v-model:checked="globalFieldsObj.quality" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.bili.formatName.text"
                  :tip="textInfo.bili.formatName.tip"
                ></Tip>
              </template>
              <n-select
                v-model:value="config.formatName"
                :options="biliStreamFormatOptions"
                :disabled="globalFieldsObj.formatName"
              />
              <n-checkbox v-model:checked="globalFieldsObj.formatName" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip :text="textInfo.bili.codecName.text" :tip="textInfo.bili.codecName.tip"></Tip>
              </template>
              <n-select
                v-model:value="config.codecName"
                :options="biliStreamCodecOptions"
                :disabled="globalFieldsObj.codecName"
              />
              <n-checkbox v-model:checked="globalFieldsObj.codecName" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item v-if="config.formatName !== 'flv_only'">
              <template #label>
                <Tip
                  :tip="textInfo.bili.useM3U8Proxy.tip"
                  :text="textInfo.bili.useM3U8Proxy.text"
                ></Tip>
              </template>
              <n-switch
                v-model:value="config.useM3U8Proxy"
                :disabled="globalFieldsObj.useM3U8Proxy"
              />
              <n-checkbox v-model:checked="globalFieldsObj.useM3U8Proxy" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  :tip="textInfo.bili.customHost.tip"
                  :text="textInfo.bili.customHost.text"
                ></Tip>
              </template>
              <n-input
                v-model:value="config.customHost"
                placeholder="例如：cn-jsyz-ct-03-32.bilivideo.com"
                clearable
                :disabled="globalFieldsObj.customHost"
              />
              <n-checkbox v-model:checked="globalFieldsObj.customHost" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.bili.titleKeywords.text"
                  :tip="textInfo.bili.titleKeywords.tip"
                ></Tip>
              </template>
              <n-input
                v-model:value="config.titleKeywords"
                :placeholder="textInfo.bili.titleKeywords.placeholder"
                clearable
              />
            </n-form-item>
          </template>
          <template v-if="config.providerId === 'DouYu'">
            <n-form-item>
              <template #label>
                <Tip text="画质" tip="如果找不到对应画质，会使用较清晰的源"></Tip>
              </template>
              <n-select
                v-model:value="config.quality"
                :options="douyuQualityOptions"
                :disabled="globalFieldsObj.quality"
              />
              <n-checkbox v-model:checked="globalFieldsObj.quality" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip text="线路" tip="如果设置的不存在，会采用默认"></Tip>
              </template>
              <n-select
                v-model:value="config.source"
                :options="douyuSourceOptions"
                :disabled="globalFieldsObj.source"
              />
              <n-checkbox v-model:checked="globalFieldsObj.source" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip :text="textInfo.douyu.api.text" :tip="textInfo.douyu.api.tip"></Tip>
              </template>
              <n-select
                v-model:value="config.api"
                :options="douyuApiTypeOptions"
                :disabled="globalFieldsObj.api"
              />
              <n-checkbox v-model:checked="globalFieldsObj.api" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item v-if="config.api !== 'oldAPI'">
              <template #label>
                <Tip
                  :text="textInfo.douyu.codecName.text"
                  :tip="textInfo.douyu.codecName.tip"
                ></Tip>
              </template>
              <n-select
                v-model:value="config.codecName"
                :options="douyuStreamCodecOptions"
                :disabled="globalFieldsObj.codecName"
              />
              <n-checkbox v-model:checked="globalFieldsObj.codecName" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  text="账号"
                  tip="未选择账号时将以未登录状态请求斗鱼接口，请先在用户页登录斗鱼账号"
                ></Tip>
              </template>
              <n-select
                v-model:value="config.uid"
                :options="douyuUserList"
                label-field="name"
                value-field="uid"
                clearable
                :disabled="globalFieldsObj.uid"
              />
              <n-checkbox v-model:checked="globalFieldsObj.uid" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.common.titleKeywords.text"
                  :tip="textInfo.common.titleKeywords.tip"
                ></Tip>
              </template>
              <n-input
                v-model:value="config.titleKeywords"
                :placeholder="textInfo.common.titleKeywords.placeholder"
                clearable
              />
            </n-form-item>
          </template>
          <template v-if="config.providerId === 'HuYa'">
            <n-form-item>
              <template #label>
                <Tip text="画质" tip="如果找不到对应画质，会使用较清晰的源"></Tip>
              </template>
              <n-select
                v-model:value="config.quality"
                :options="huyaQualityOptions"
                :disabled="globalFieldsObj.quality"
              />
              <n-checkbox v-model:checked="globalFieldsObj.quality" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.douyin.formatName.text"
                  :tip="textInfo.douyin.formatName.tip"
                ></Tip>
              </template>
              <n-select
                v-model:value="config.formatName"
                :options="douyinStreamFormatOptions"
                :disabled="globalFieldsObj.formatName"
              />
              <n-checkbox v-model:checked="globalFieldsObj.formatName" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip text="线路" tip="如果设置的不存在，会采用默认"></Tip>
              </template>
              <n-select
                v-model:value="config.source"
                :options="huyaSourceOptions"
                :disabled="globalFieldsObj.source"
              />
              <n-checkbox v-model:checked="globalFieldsObj.source" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip :text="textInfo.huya.api.text" :tip="textInfo.huya.api.tip"></Tip>
              </template>
              <n-select
                v-model:value="config.api"
                :options="huyaApiTypeOptions"
                :disabled="globalFieldsObj.api"
              />
              <n-checkbox v-model:checked="globalFieldsObj.api" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.common.titleKeywords.text"
                  :tip="textInfo.common.titleKeywords.tip"
                ></Tip>
              </template>
              <n-input
                v-model:value="config.titleKeywords"
                :placeholder="textInfo.common.titleKeywords.placeholder"
                clearable
              />
            </n-form-item>
          </template>
          <template v-if="config.providerId === 'XHS'">
            <n-form-item>
              <template #label>
                <Tip text="Cookie" tip="用于自动监听直播间"></Tip>
              </template>
              <n-input
                v-model:value="config.cookie"
                type="password"
                :disabled="globalFieldsObj.cookie"
              />
              <n-checkbox v-model:checked="globalFieldsObj.cookie" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
          </template>
          <template v-if="config.providerId === 'DouYin'">
            <n-form-item>
              <template #label>
                <Tip :text="textInfo.douyin.quality.text" :tip="textInfo.douyin.quality.tip"></Tip>
              </template>
              <n-select
                v-model:value="config.quality"
                :options="douyinQualityOptions"
                :disabled="globalFieldsObj.quality"
              />
              <n-checkbox v-model:checked="globalFieldsObj.quality" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.douyin.formatName.text"
                  :tip="textInfo.douyin.formatName.tip"
                ></Tip>
              </template>
              <n-select
                v-model:value="config.formatName"
                :options="douyinStreamFormatOptions"
                :disabled="globalFieldsObj.formatName"
              />
              <n-checkbox v-model:checked="globalFieldsObj.formatName" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip :text="textInfo.douyin.api.text" :tip="textInfo.douyin.api.tip"></Tip>
              </template>
              <n-select
                v-model:value="config.api"
                :options="douyinApiTypeOptions"
                :disabled="globalFieldsObj.api"
              />
              <n-checkbox v-model:checked="globalFieldsObj.api" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip text="Cookie" tip="使用mobile接口时Cookie不会被应用"></Tip>
              </template>
              <n-input
                v-model:value="config.cookie"
                type="password"
                :disabled="globalFieldsObj.cookie"
              />
              <n-checkbox v-model:checked="globalFieldsObj.cookie" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item v-if="config.cookie">
              <template #label>
                <Tip
                  :text="textInfo.douyin.cookieMode.text"
                  :tip="textInfo.douyin.cookieMode.tip"
                ></Tip>
              </template>
              <n-select
                v-model:value="config.cookieMode"
                :options="douyinCookieModeOptions"
                :disabled="globalFieldsObj.cookieMode"
              />
              <n-checkbox v-model:checked="globalFieldsObj.cookieMode" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip text="双屏直播流" tip="开启后如果是双屏直播，那么就使用拼接的流"></Tip>
              </template>
              <n-switch
                v-model:value="config.doubleScreen"
                :disabled="globalFieldsObj.doubleScreen"
              />
              <n-checkbox v-model:checked="globalFieldsObj.doubleScreen" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.common.titleKeywords.text"
                  :tip="textInfo.common.titleKeywords.tip"
                ></Tip>
              </template>
              <n-input
                v-model:value="config.titleKeywords"
                :placeholder="textInfo.common.titleKeywords.placeholder"
                clearable
              />
            </n-form-item>
          </template>
          <template v-if="config.providerId === 'TikTok'">
            <n-form-item>
              <template #label>
                <Tip text="画质" tip="如果指定画质不可用，会根据画质重试配置决定是否回退"></Tip>
              </template>
              <n-select
                v-model:value="config.quality"
                :options="tiktokQualityOptions"
                :disabled="globalFieldsObj.quality"
              />
              <n-checkbox v-model:checked="globalFieldsObj.quality" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip text="流格式" tip="默认优先 FLV，其次 HLS"></Tip>
              </template>
              <n-select
                v-model:value="config.formatName"
                :options="douyinStreamFormatOptions"
                :disabled="globalFieldsObj.formatName"
              />
              <n-checkbox v-model:checked="globalFieldsObj.formatName" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip text="流编码" tip="自动和 AVC 默认使用 AVC 流，也可优先或强制使用 HEVC"></Tip>
              </template>
              <n-select
                v-model:value="config.codecName"
                :options="biliStreamCodecOptions"
                :disabled="globalFieldsObj.codecName"
              />
              <n-checkbox v-model:checked="globalFieldsObj.codecName" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip text="请求接口" tip="随机模式会在 web 接口和直播 html 解析之间随机选择"></Tip>
              </template>
              <n-select
                v-model:value="config.api"
                :options="tiktokApiTypeOptions"
                :disabled="globalFieldsObj.api"
              />
              <n-checkbox v-model:checked="globalFieldsObj.api" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip text="Cookie" tip="遇到年龄限制或风控时可填写 TikTok Cookie"></Tip>
              </template>
              <n-input
                v-model:value="config.cookie"
                type="password"
                :disabled="globalFieldsObj.cookie"
              />
              <n-checkbox v-model:checked="globalFieldsObj.cookie" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <!-- <n-form-item>
              <template #label>
                <Tip
                  text="代理"
                  tip="用于 TikTok API 请求和直播流录制，例如 http://127.0.0.1:7890"
                ></Tip>
              </template>
              <n-input
                v-model:value="config.proxy"
                placeholder="例如：http://127.0.0.1:7890"
                :disabled="globalFieldsObj.proxy"
              />
              <n-checkbox v-model:checked="globalFieldsObj.proxy" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item> -->
            <n-form-item>
              <template #label>
                <Tip
                  :text="textInfo.common.titleKeywords.text"
                  :tip="textInfo.common.titleKeywords.tip"
                ></Tip>
              </template>
              <n-input
                v-model:value="config.titleKeywords"
                :placeholder="textInfo.common.titleKeywords.placeholder"
                clearable
              />
            </n-form-item>
          </template>

          <n-form-item v-if="config.providerId === 'Bilibili' || config.providerId === 'DouYu'">
            <template #label>
              <Tip text="只录制音频" tip="会选择纯音频流，B站只支持flv流，抖音请在画质中选择"></Tip>
            </template>
            <n-switch v-model:value="config.onlyAudio" />
          </n-form-item>

          <n-form-item>
            <template #label>
              <Tip
                :tip="textInfo.bili.qualityRetry.tip"
                :text="textInfo.bili.qualityRetry.text"
              ></Tip>
            </template>
            <n-input-number
              v-model:value="config.qualityRetry"
              min="-1"
              step="1"
              :disabled="globalFieldsObj.qualityRetry"
            >
            </n-input-number>
            <n-checkbox v-model:checked="globalFieldsObj.qualityRetry" class="global-checkbox"
              >全局</n-checkbox
            >
          </n-form-item>
          <n-form-item v-if="!config.disableAutoCheck">
            <template #label>
              <Tip
                text="监控时间段"
                tip="仅在时间段内进行监控，有助于减少风控的可能，<b>注意是监控时间段并非录制时间段</b>"
              ></Tip>
            </template>
            <n-time-picker v-model:formatted-value="config.handleTime[0]" clearable />
            ~
            <n-time-picker v-model:formatted-value="config.handleTime[1]" clearable />
          </n-form-item>

          <h2>其他</h2>
          <template v-if="true">
            <n-form-item v-if="!config.disableAutoCheck">
              <template #label>
                <Tip
                  text="录制开始通知"
                  tip="默认使用系统通知，具体前往设置通知中修改，一般一场直播只会通知一次"
                ></Tip>
              </template>
              <n-switch v-model:value="config.liveStartNotification" />
            </n-form-item>
            <n-form-item v-if="!config.disableAutoCheck">
              <template #label>
                <Tip
                  text="录制结束通知"
                  tip="默认使用系统通知，具体前往设置通知中修改，会在一次录制结束后三分钟检查录制状态，如果为不在录制中状态，则进行通知"
                ></Tip>
              </template>
              <n-switch v-model:value="config.liveEndNotification" />
            </n-form-item>
            <n-form-item v-if="!config.disableAutoCheck && config.providerId === 'Bilibili'">
              <template #label>
                <Tip
                  text="付费直播推送"
                  tip="检测到付费直播(DRM 加密直播)时推送通知。此类直播为 DRM 加密，无法自动录制，仅作提醒。"
                ></Tip>
              </template>
              <n-switch v-model:value="config.chargeLiveNotification" />
            </n-form-item>

            <n-form-item>
              <template #label>
                <Tip text="展示权重" tip="值越大，UI显示越靠前"></Tip>
              </template>
              <n-input-number v-model:value="config.weight" min="1" step="1" style="width: 100%" />
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip tip="如果你遇到特定直播间的录制问题，请打开此开关" text="调试模式"></Tip>
              </template>
              <n-select
                v-model:value="config.debugLevel"
                :options="recorderDebugLevelOptions"
                style="width: 220px"
                :disabled="globalFieldsObj.debugLevel"
              />
              <n-checkbox v-model:checked="globalFieldsObj.debugLevel" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item v-if="config.providerId !== 'XHS'">
              <template #label>
                <span class="inline-flex"> 保存封面 </span>
              </template>
              <n-switch v-model:value="config.saveCover" :disabled="globalFieldsObj.saveCover" />
              <n-checkbox v-model:checked="globalFieldsObj.saveCover" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
          </template>

          <template v-if="config.providerId !== 'XHS'">
            <h2>弹幕</h2>
            <n-form-item>
              <template #label>
                <span class="inline-flex"> 弹幕录制 </span>
              </template>
              <n-switch
                v-model:value="config.disableProvideCommentsWhenRecording"
                :disabled="globalFieldsObj.disableProvideCommentsWhenRecording"
                :checked-value="false"
                :unchecked-value="true"
              />
              <n-checkbox
                v-model:checked="globalFieldsObj.disableProvideCommentsWhenRecording"
                class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item
              v-if="!config.disableProvideCommentsWhenRecording && config.providerId !== 'TikTok'"
            >
              <template #label>
                <span class="inline-flex"> 保存礼物 </span>
              </template>
              <n-switch
                v-model:value="config.saveGiftDanma"
                :disabled="globalFieldsObj.saveGiftDanma"
              />
              <n-checkbox v-model:checked="globalFieldsObj.saveGiftDanma" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item
              v-if="
                !config.disableProvideCommentsWhenRecording &&
                ['Bilibili', 'DouYu'].includes(config.providerId)
              "
            >
              <template #label>
                <span class="inline-flex"> 高能弹幕(SC) </span>
              </template>
              <n-switch
                v-model:value="config.saveSCDanma"
                :disabled="globalFieldsObj.saveSCDanma"
              />
              <n-checkbox v-model:checked="globalFieldsObj.saveSCDanma" class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item
              v-if="
                !config.disableProvideCommentsWhenRecording &&
                !['HuYa', 'TikTok'].includes(config.providerId)
              "
            >
              <template #label>
                <Tip
                  text="服务端时间戳"
                  tip="使用服务端返回的弹幕时间戳而非本地收到的时间戳，用于处理某些主播的弹幕时间戳不准确的问题"
                ></Tip>
              </template>
              <n-switch
                v-model:value="config.useServerTimestamp"
                :disabled="globalFieldsObj.useServerTimestamp"
              />
              <n-checkbox
                v-model:checked="globalFieldsObj.useServerTimestamp"
                class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
            <n-form-item v-if="!config.disableProvideCommentsWhenRecording">
              <template #label>
                <Tip
                  text="弹幕统计入库"
                  tip="录制结束后，将弹幕时间分布保存到数据库，供录制历史和主播详情展示"
                ></Tip>
              </template>
              <n-switch
                v-model:value="config.saveDanmaStats2DB"
                :disabled="globalFieldsObj.saveDanmaStats2DB"
              />
              <n-checkbox
                v-model:checked="globalFieldsObj.saveDanmaStats2DB"
                class="global-checkbox"
                >全局</n-checkbox
              >
            </n-form-item>
          </template>
        </template>
      </n-form>
      <template #footer>
        <div class="footer">
          <n-button class="btn" @click="cancel"> 取消 </n-button>
          <n-button type="primary" class="btn" @click="confirm"> 确认 </n-button>
        </div>
      </template>
    </n-card>
  </n-modal>
</template>

<script setup lang="ts">
import { recoderApi } from "@renderer/apis";
import { useAppConfig } from "@renderer/stores";
import { useUserInfoStore, useDouyuUserStore } from "@renderer/stores";
import {
  qualityOptions,
  biliQualityOptions,
  douyuQualityOptions,
  biliStreamFormatOptions,
  textInfo,
  biliStreamCodecOptions,
  huyaQualityOptions,
  douyinQualityOptions,
  douyuSourceOptions,
  videoFormatOptions,
  douyinStreamFormatOptions,
  huyaSourceOptions,
  recorderTypeOptions,
  recorderDebugLevelOptions,
  douyinApiTypeOptions,
  douyinCookieModeOptions,
  huyaApiTypeOptions,
  douyuStreamCodecOptions,
  douyuApiTypeOptions,
  tiktokApiTypeOptions,
  tiktokQualityOptions,
} from "@renderer/enums/recorder";
import { useConfirm, useBreakpoints } from "@renderer/hooks";
import { defaultRecordConfig } from "@biliLive-tools/shared/enum.js";
import { cloneDeep } from "lodash-es";

import type { Recorder } from "@biliLive-tools/types";

interface Props {
  id?: string;
}
const notice = useNotification();
const { appConfig } = storeToRefs(useAppConfig());
const { userList } = storeToRefs(useUserInfoStore());
const { userList: douyuUserList } = storeToRefs(useDouyuUserStore());

const showModal = defineModel<boolean>("visible", { required: true, default: false });
const props = defineProps<Props>();
const emits = defineEmits<{
  (event: "confirm"): void;
}>();
const { isMobile } = useBreakpoints();
const labelWidth = computed(() => {
  return isMobile.value ? "100px" : "150px";
});

const globalFieldsObj = ref<Record<NonNullable<Recorder["noGlobalFollowFields"]>[number], boolean>>(
  {
    quality: true,
    disableProvideCommentsWhenRecording: true,
    saveGiftDanma: true,
    saveSCDanma: true,
    saveDanmaStats2DB: true,
    segment: true,
    uid: true,
    saveCover: true,
    convert2Mp4: true,
    qualityRetry: true,
    formatName: true,
    useM3U8Proxy: true,
    customHost: true,
    segmentOnTitleChange: true,
    codecName: true,
    source: true,
    videoFormat: true,
    recorderType: true,
    cookie: true,
    cookieMode: true,
    proxy: true,
    doubleScreen: true,
    useServerTimestamp: true,
    debugLevel: true,
    api: true,
  },
);

const recordConfig = cloneDeep(defaultRecordConfig);
const config = ref(recordConfig);
const xhsRedId = computed({
  get: () => String(config.value.uid ?? "").split("-")[1] ?? "",
  set: (value: string) => {
    const roomId = String(config.value.uid ?? "").split("-")[0];
    config.value.uid = `${roomId}-${value}`;
  },
});

const confirmDialog = useConfirm();
const confirm = async () => {
  // 输入框已有链接但 channelId 尚未填充(解析进行中/刚输入未完成)：
  // 先等待进行中的解析完成(最多 10s)，仍未填充则主动触发一次，避免误报"链接无效"
  if (!config.value.channelId && channelIdUrl.value) {
    const start = Date.now();
    while (channelIdResolving.value && Date.now() - start < 10000) {
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!config.value.channelId) {
      await onChannelIdInputEnd();
    }
  }
  if (!config.value.channelId) {
    notice.error({
      title: "请输入正确的房间链接",
      duration: 1000,
    });
    return;
  }

  if (config.value.providerId === "Bilibili" && !config.value.uid) {
    const [status] = await confirmDialog.warning({
      title: "确认添加",
      content: `B站录制高清画质需要设置账号，你可能尚未设置，尽可能使用使用小号，使用此功能默认需要你为可能的风控负责，是否继续？`,
      showCheckbox: true,
      showAgainKey: "recorder-bili-account",
    });
    if (!status) return;
  }

  if (config.value.providerId === "DouYu" && !config.value.uid) {
    const [status] = await confirmDialog.warning({
      title: "确认添加",
      content: `斗鱼录制高清画质需要设置账号，未登录也可能导致流过期时间为五分钟。你可能尚未设置账号，是否继续？`,
      showCheckbox: true,
      showAgainKey: "recorder-douyu-account",
    });
    if (!status) return;
  }

  config.value.noGlobalFollowFields = (
    Object.keys(globalFieldsObj.value) as Recorder["noGlobalFollowFields"]
  ).filter((key) => !globalFieldsObj.value[key]);
  if (isEdit.value) {
    if (!props.id) return;
    await recoderApi.update(props.id, { id: props.id, ...config.value });
  } else {
    await recoderApi.add(config.value);
  }
  emits("confirm");
  showModal.value = false;
};

const cancel = () => {
  showModal.value = false;
};

const getRecordSetting = async () => {
  if (!props.id) return;
  config.value = await recoderApi.get(props.id);
  config.value.cookieMode ??= "all";
  if (!config.value.handleTime) {
    config.value.handleTime = [null, null];
  }
  if (!config.value.weight) {
    config.value.weight = 10;
  }
  // 充电直播推送默认开启：旧录制器无该字段时按开启显示
  if (config.value.chargeLiveNotification === undefined) {
    config.value.chargeLiveNotification = true;
  }
};
const isEdit = computed(() => !!props.id);

const channelIdUrl = ref("");
const owner = ref("");
const channelIdResolving = ref(false);
const onChannelIdInputEnd = async () => {
  if (!channelIdUrl.value) return;
  channelIdResolving.value = true;
  try {
    const res = await recoderApi.resolve(channelIdUrl.value);
    if (!res) {
      notice.error({
        title: "解析失败",
        duration: 1000,
      });
      return;
    }
    initGlobalFields();
    // 直接使用后端返回的完整配置
    config.value = res;
    owner.value = res.remarks || "";
  } finally {
    channelIdResolving.value = false;
  }
};

const initGlobalFields = () => {
  globalFieldsObj.value = {
    quality: !(config.value?.noGlobalFollowFields ?? []).includes("quality"),
    disableProvideCommentsWhenRecording: !(config.value?.noGlobalFollowFields ?? []).includes(
      "disableProvideCommentsWhenRecording",
    ),
    saveGiftDanma: !(config.value?.noGlobalFollowFields ?? []).includes("saveGiftDanma"),
    saveSCDanma: !(config.value?.noGlobalFollowFields ?? []).includes("saveSCDanma"),
    saveDanmaStats2DB: !(config.value?.noGlobalFollowFields ?? []).includes("saveDanmaStats2DB"),
    segment: !(config.value?.noGlobalFollowFields ?? []).includes("segment"),
    uid: !(config.value?.noGlobalFollowFields ?? []).includes("uid"),
    saveCover: !(config.value?.noGlobalFollowFields ?? []).includes("saveCover"),
    convert2Mp4: !(config.value?.noGlobalFollowFields ?? []).includes("convert2Mp4"),
    qualityRetry: !(config.value?.noGlobalFollowFields ?? []).includes("qualityRetry"),
    formatName: !(config.value?.noGlobalFollowFields ?? []).includes("formatName"),
    useM3U8Proxy: !(config.value?.noGlobalFollowFields ?? []).includes("useM3U8Proxy"),
    customHost: !(config.value?.noGlobalFollowFields ?? []).includes("customHost"),
    segmentOnTitleChange: !(config.value?.noGlobalFollowFields ?? []).includes(
      "segmentOnTitleChange",
    ),
    codecName: !(config.value?.noGlobalFollowFields ?? []).includes("codecName"),
    source: !(config.value?.noGlobalFollowFields ?? []).includes("source"),
    videoFormat: !(config.value?.noGlobalFollowFields ?? []).includes("videoFormat"),
    recorderType: !(config.value?.noGlobalFollowFields ?? []).includes("recorderType"),
    cookie: !(config.value?.noGlobalFollowFields ?? []).includes("cookie"),
    cookieMode: !(config.value?.noGlobalFollowFields ?? []).includes("cookieMode"),
    proxy: !(config.value?.noGlobalFollowFields ?? []).includes("proxy"),
    doubleScreen: !(config.value?.noGlobalFollowFields ?? []).includes("doubleScreen"),
    useServerTimestamp: !(config.value?.noGlobalFollowFields ?? []).includes("useServerTimestamp"),
    debugLevel: !(config.value?.noGlobalFollowFields ?? []).includes("debugLevel"),
    api: !(config.value?.noGlobalFollowFields ?? []).includes("api"),
  };
};

watch(showModal, async (val) => {
  if (val) {
    channelIdUrl.value = "";
    owner.value = "";
    config.value = recordConfig;

    if (props.id) {
      await getRecordSetting();
    }
    initGlobalFields();
  }
});

watch(
  () => globalFieldsObj.value,
  (val) => {
    console.log("globalFieldsObj changed:", val, config.value);
    if (val.quality) {
      if (config.value.providerId === "Bilibili") {
        config.value.quality = appConfig.value.recorder.bilibili.quality;
      } else if (config.value.providerId === "DouYu") {
        config.value.quality = appConfig.value.recorder.douyu.quality;
      } else if (config.value.providerId === "HuYa") {
        config.value.quality = appConfig.value.recorder.huya.quality;
      } else if (config.value.providerId === "DouYin") {
        config.value.quality = appConfig.value.recorder.douyin.quality;
      } else if (config.value.providerId === "TikTok") {
        config.value.quality = appConfig.value.recorder.tiktok.quality;
      } else {
        config.value.quality = appConfig.value.recorder.quality;
      }
    }
    if (val.formatName) {
      if (config.value.providerId === "Bilibili") {
        config.value.formatName = appConfig.value.recorder.bilibili.formatName;
      } else if (config.value.providerId === "DouYin") {
        config.value.formatName = appConfig.value.recorder.douyin.formatName;
      } else if (config.value.providerId === "HuYa") {
        config.value.formatName = appConfig.value.recorder.huya.formatName;
      } else if (config.value.providerId === "TikTok") {
        config.value.formatName = appConfig.value.recorder.tiktok.formatName;
      }
    }
    if (val.disableProvideCommentsWhenRecording) {
      config.value.disableProvideCommentsWhenRecording =
        appConfig.value.recorder.disableProvideCommentsWhenRecording;
    }
    if (val.saveGiftDanma) {
      config.value.saveGiftDanma = appConfig.value.recorder.saveGiftDanma;
    }
    if (val.saveSCDanma) {
      config.value.saveSCDanma = appConfig.value.recorder.saveSCDanma;
    }
    if (val.saveDanmaStats2DB) {
      config.value.saveDanmaStats2DB = appConfig.value.recorder.saveDanmaStats2DB;
    }
    if (val.segment) {
      config.value.segment = appConfig.value.recorder.segment;
    }
    if (val.uid) {
      if (config.value.providerId === "Bilibili") {
        config.value.uid = appConfig.value.recorder.bilibili.uid;
      } else if (config.value.providerId === "DouYu") {
        config.value.uid = appConfig.value.recorder.douyu.uid;
      }
    }
    if (val.saveCover) {
      config.value.saveCover = appConfig.value.recorder.saveCover;
    }
    if (val.convert2Mp4) {
      config.value.convert2Mp4 = appConfig.value.recorder.convert2Mp4;
    }
    if (val.qualityRetry) {
      config.value.qualityRetry = appConfig.value.recorder.qualityRetry;
    }

    if (val.useM3U8Proxy) {
      config.value.useM3U8Proxy = appConfig.value.recorder.bilibili.useM3U8Proxy;
    }
    if (val.codecName) {
      if (config.value.providerId === "Bilibili") {
        config.value.codecName = appConfig.value.recorder.bilibili.codecName;
      } else if (config.value.providerId === "DouYu") {
        config.value.codecName = appConfig.value.recorder.douyu.codecName;
      } else if (config.value.providerId === "TikTok") {
        config.value.codecName = appConfig.value.recorder.tiktok.codecName;
      }
    }
    if (val.source) {
      if (config.value.providerId === "DouYu") {
        config.value.source = appConfig.value.recorder.douyu.source;
      } else if (config.value.providerId === "HuYa") {
        config.value.source = appConfig.value.recorder.huya.source;
      } else {
        config.value.source = "auto";
      }
    }
    if (val.videoFormat) {
      config.value.videoFormat = appConfig.value.recorder.videoFormat;
    }
    if (val.recorderType) {
      config.value.recorderType = appConfig.value.recorder.recorderType;
    }
    if (val.cookie) {
      if (config.value.providerId === "DouYin") {
        config.value.cookie = appConfig.value.recorder.douyin.cookie;
      } else if (config.value.providerId === "XHS") {
        config.value.cookie = appConfig.value.recorder.xhs.cookie;
      } else if (config.value.providerId === "TikTok") {
        config.value.cookie = appConfig.value.recorder.tiktok.cookie;
      }
    }
    if (val.cookieMode && config.value.providerId === "DouYin") {
      config.value.cookieMode = appConfig.value.recorder.douyin.cookieMode ?? "all";
    }
    if (val.proxy && config.value.providerId === "TikTok") {
      config.value.proxy = appConfig.value.recorder.tiktok.proxy;
    }
    if (val.doubleScreen) {
      config.value.doubleScreen = appConfig.value.recorder.douyin.doubleScreen;
    }
    if (val.useServerTimestamp) {
      config.value.useServerTimestamp = appConfig.value.recorder.useServerTimestamp;
    }
    if (val.debugLevel) {
      config.value.debugLevel = appConfig.value.recorder.debugLevel;
    }
    if (val.api) {
      if (config.value.providerId === "DouYin") {
        config.value.api = appConfig.value.recorder.douyin.api;
      } else if (config.value.providerId === "HuYa") {
        config.value.api = appConfig.value.recorder.huya.api;
      } else if (config.value.providerId === "DouYu") {
        config.value.api = appConfig.value.recorder.douyu.api;
      } else if (config.value.providerId === "TikTok") {
        config.value.api = appConfig.value.recorder.tiktok.api;
      }
    }
    if (val.customHost) {
      config.value.customHost = appConfig.value.recorder.bilibili.customHost;
    }
    if (val.segmentOnTitleChange) {
      config.value.segmentOnTitleChange = appConfig.value.recorder.bilibili.segmentOnTitleChange;
    }
  },
  {
    deep: true,
  },
);
</script>

<style scoped lang="less">
.footer {
  text-align: right;
  .btn + .btn {
    margin-left: 10px;
  }
}

.global-checkbox {
  flex: none;
  margin-left: auto;
  :deep(.n-checkbox-box-wrapper) {
    margin-left: 10px;
  }
  :deep(.n-checkbox__label) {
    padding-right: 0px;
  }
}

.card {
  :deep(.n-form-item-feedback-wrapper) {
    --n-feedback-height: 15px;
  }
}
h2 {
  margin: 0;
  margin-bottom: 4px;
}
</style>
