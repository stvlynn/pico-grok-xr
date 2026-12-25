# Mochi · Grok Bot XR

把 Grok Bot 放到你手边的真实桌面。指向一位伙伴，开口提问，核对字幕后轻捏发送。回复悬在桌面上方。想玩一会儿？捏住星宝，转一下手腕再松开，看它滚向小芽。

[![捏起紫色星宝，松手后它沿着桌面滚动。点击下载完整的 PICO 模拟演示](docs/media/preview.gif)](https://github.com/stvlynn/pico-grok-xr/raw/refs/heads/main/docs/media/Mochi-PICO-XR.mp4)

**[下载 36 秒完整演示 · 1080p MP4](https://github.com/stvlynn/pico-grok-xr/raw/refs/heads/main/docs/media/Mochi-PICO-XR.mp4)**　[8 张高清截图](demo/README.md)　[26 款 3D 造型](docs/avatars.png)　[电脑预览](docs/preview.png)

| 确认桌面范围 | 指向暖暖，停留约一秒 |
| --- | --- |
| [![核对可用区域](docs/media/thumbs/calibration.jpg)](docs/media/calibration.png) | [![指向黄色花朵造型的暖暖](docs/media/thumbs/point.jpg)](docs/media/point.png) |
| **开口提问，读字幕回复** | **选一个新造型放到桌上** |
| [![暖暖给出一条拍照灵感](docs/media/thumbs/subtitles.jpg)](docs/media/subtitles.png) | [![为云朵挑选蓝色](docs/media/thumbs/customize.jpg)](docs/media/customize.png) |

> 视频和截图来自模拟 PICO 视角的 WebXR 运行画面。房间、手部输入和语音转写由演示脚本提供，回复采用本地示例。视频无声，尚未用 PICO 真机录制。

Mochi 是独立开发的中文 WebXR 应用，运行在 PICO 浏览器里。头显透视显示你的房间和桌面，应用叠加 Bot、接触阴影、手势提示与控制面板。电脑提供本地语音识别和 Grok Bot 连接。电脑和手机上的普通页面可用于预览、管理 Bot 和测试收音。

[启动项目](#在电脑上启动) · [放到真实桌面](#放到真实桌面) · [连接 Grok Bot 与配对头显](docs/chat.md) · [真机验收清单](docs/headset.md)

## 在电脑上启动

请安装 Node.js 22.13 或更新版本、npm、支持 bzip2 的 tar。首次在项目根目录运行以下命令。

```sh
npm ci --include=optional
npm run voice:setup
npm run build
npm start
```

打开 [本机控制台](http://localhost:4173/)。看到“本地演示”时，试着点上方麦克风说“给我一个灵感”。识别使用真实的中英双语模型，演示答复使用预设内容。首次下载约 136 MB，解压后模型保留在电脑的 `.models`。单独复制 `dist` 无法提供语音服务。

### 使用自己的 Grok Bot

停止演示进程后运行下列命令，在电脑浏览器核对并完成独立授权。

```sh
npm run login
npm run start:grok
```

- 首次连接会读取账号中的个人 Bot 名单，最多同时放置 12 个。点“添加”可以接入其他 Bot。在“设置”里重新连接可更新名单。删除桌上的伙伴只移除本机记录。
- 直连模式支持创建云端 Bot。头显中按“添加” → “新建云端 Bot”，选造型和颜色，用“说名字”和“说角色”修改默认值，再核对并点“确认创建”。角色作为账号中的标题，不会改写 Bot 的系统指令。
- 直连采用社区版 [grok-bot-sdk](https://github.com/RongleCat/grok-bot-sdk/tree/42c75eb13f24630d1b689629502d4320c4219cdb)，协议变更可能影响可用性。也提供 [grok-bot-bridge](https://github.com/anup-a/grok-bot-bridge) 和单独的 Grok API 角色模式。详见[连接说明](docs/chat.md)，包括消息投递、令牌权限、配对和清理。

## 放到真实桌面

1. 使用支持透视和沉浸式 AR 的 PICO，开启手部追踪，或准备一个已配对的手柄。电脑安装 Android Platform Tools。给头显开启 USB 调试，连接数据线并在头显内同意调试。
2. 保持电脑服务运行。在项目目录另开终端，运行 `npm run pico`。它仅为选中的头显转发本机端口并尝试打开浏览器。若未自动打开，在 PICO 浏览器访问 `http://localhost:4173/`。也可使用[可信 HTTPS 局域网连接](docs/chat.md#连接-pico-头显)。
3. 在头显页面打开“设置” → “指向即听”，允许麦克风。这个开关只在本次会话有效。也可以保留默认关闭，在每次对话中按“开始说话”。
4. 点“放到我的桌面”，允许空间定位与手部追踪。低头看向一块空桌面。检查蓝色轮廓及尺寸，轮廓完全在空白区内时捏合确认。
5. 如果没有完整平面或识别范围不对，选“手动标定”。让食指尖或手柄光点依次贴近这块区域的近左角、近右角、远侧桌边，每处轻捏或按一次扳机。选择能自然够到的范围。至少 36 × 24 厘米，最多使用 160 × 105 厘米。确认前不会显示桌上的 Bot。

支持空间锚点时会把本次摆放绑定到锚点，其余情况使用会话内的局部参考空间。退出沉浸模式后保留相对布局，每次重新进入都需要确认真实桌面。如果桌子移动、定位偏移或蓝线越界，选“重定位”。不会在缺少测量信息时估计桌面高度。

| 想做什么 | 在 PICO 里 | 在电脑预览里 |
| --- | --- | --- |
| 找一位 Bot | 伸食指指向它约 0.85 秒，或对准后短捏 | 点造型或名字 |
| 提问 | 指向即听，或捏合“开始说话” | 点麦克风 |
| 发出问题 | 停顿后看字幕，轻捏“确认发送”，或选择重说和放弃 | 操作相同，无聊天键盘 |
| 看回复 | 字幕面板可翻页。切换 Bot 后，新消息有独立提示 | 在侧栏滚动 |
| 抓、抛、滚 | 捏住跟手移动，转腕后松手，或张手轻拨 | 拖动甩出，拖动中滚轮升降，右键跳起 |
| 一起玩 | 用“一起玩”选择转圈、跳浪花、翻滚，归位可重新排列 | 底部工具栏，按 R 也能归位 |

**隐私。** 收音有可见状态和取消按钮。说完停顿约 1.25 秒会自动结束，每次最长 30 秒。录音仅通过同源服务传到运行 Mochi 的电脑，在内存中识别。确认发送后，直连和桥接只转发这条问题的文字。回复没有语音播放。本机保存各 Bot 最近的文字对话，用共享设备时请清除站点数据。停止等待无法撤销已经提交到真实 Bot 的任务。

## 实现与验证

- [造型](src/avatar/sculpt.ts)使用三维闭合曲面、独立五官、饰件和渐变材质。[表情](src/avatar.ts)由视线、眨眼、弹性形变和会话状态驱动。所有 26 个形状标识与锁定的 SDK 做自动比对。参考了 [Grok Bot 设计介绍](https://grok.com/news/designing-grok-bot)、[动画机制分析](https://github.com/ArvinYin1/grokbot-animation-anatomy)和[社区头像引擎](https://github.com/RongleCat/grok-bot-avatar-engine)。模型为独立制作，映射角色的形状和颜色。自定义照片头像沿用 SDK 的角色参数。
- [平面拟合](src/surface.ts)处理旋转、凹轮廓、地面和无效标记。自动检测会留出约 1.5 厘米边距。[手势](src/xr.ts)支持指向、近场抓取、远处射线、手腕旋转和手柄。手部遮挡由手部关节估算。
- [物理](src/physics.ts)以米为单位，360 Hz 固定步长，用球形碰撞体近似软质玩具，模拟重力、滚动阻力、滑动摩擦、碰撞冲量和回正。标定边缘会让 Bot 弹回。不会扫描桌上杯子、显示器等物品，使用前请留出空白区域。
- [本地识别](server/recognize.ts)使用 [sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/x-asr/javascript-api.html) 和 [X-ASR](https://github.com/Gilgamesh-J/X-ASR)，在独立进程中运行。模型由安装脚本获取。参见[第三方声明](public/THIRD_PARTY_NOTICES.txt)。
- [PICO WebXR 文档](https://developer.picoxr.com/document/web/webxr/)可用于核对运行时支持。透视、平面、手势、麦克风权限和锚点可用性取决于头显与浏览器版本。模拟测试无法衡量实际追踪精度或帧率。

```sh
npm run typecheck
npm test
npm run build
npm start
```

保持演示服务运行，另开终端执行浏览器测试。需要 Chromium 和上文中的语音模型。已安装兼容 Chromium 时也可通过环境变量 `CHROME` 指定可执行文件。

```sh
npx playwright install chromium
URL=http://127.0.0.1:4173/ npm run test:e2e
npm run gallery
```

测试覆盖真实 Chromium WebGL 渲染、合成 WebXR 姿态、公开双语样本经模拟麦克风进入本地识别、字幕确认、独立会话、受控的 SDK 与 Bridge 请求。测试不会连接真实 Bot 或启用实体麦克风。开发服务可用 `npm run dev`，浏览器测试默认访问 `http://127.0.0.1:5173/`。
