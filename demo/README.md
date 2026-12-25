# Mochi · PICO 模拟演示

[下载完整视频](https://github.com/stvlynn/pico-grok-xr/raw/refs/heads/main/docs/media/Mochi-PICO-XR.mp4) · 36 秒 · 1920 × 1080 · 30 帧/秒 · H.264 · 无声，含中文操作字幕

## 头显视角

点击任意图片，查看对应的 1080p 原图。

| 01　五位伙伴来到桌面 | 02　确认可用区域 |
| --- | --- |
| [![五位伙伴站在桌面上](../docs/media/thumbs/table.jpg)](../docs/media/table.png) | [![确认 107 × 63 厘米的可用区域](../docs/media/thumbs/calibration.jpg)](../docs/media/calibration.png) |
| **03　捏起星宝** | **04　指向暖暖** |
| [![抬起星宝，桌面显示落点](../docs/media/thumbs/pickup.jpg)](../docs/media/pickup.png) | [![食指指向暖暖](../docs/media/thumbs/point.jpg)](../docs/media/point.png) |
| **05　开口提问** | **06　核对识别结果后发送** |
| [![模拟收音，显示音量和时长](../docs/media/thumbs/listening.jpg)](../docs/media/listening.png) | [![轻捏确认发送](../docs/media/thumbs/review.jpg)](../docs/media/review.png) |
| **07　阅读回复字幕** | **08　给新伙伴挑造型与颜色** |
| [![暖暖建议拍一张心情照](../docs/media/thumbs/subtitles.jpg)](../docs/media/subtitles.png) | [![自定义蓝色云朵](../docs/media/thumbs/customize.jpg)](../docs/media/customize.png) |

## 拍摄方式

[分镜脚本](sequence.js)在 Chromium 中驱动项目的 [WebXR 交互](../src/xr.ts)、[3D 场景](../src/world.ts)和[物理模拟](../src/physics.ts)。镜头从确认桌面切到抓取与抛出，然后指向暖暖，提问“暖暖，给我一个灵感”。用户确认文字后，本地演示模式返回拍照建议。最后为云朵换色，让六位伙伴一起跳起。

- [模拟头显](../tests/mock-xr.mjs)提供空间平面、头部姿态与关节位置。演示专用的[房间](room.js)和[手](hand.js)仅在拍摄时渲染。正常启动应用后，头显透视显示实际环境。
- 视频中的音量和识别结果为预设输入。渲染过程不访问麦克风、真实 Bot 或个人会话，也不需要语音模型。实际应用在连接的电脑上识别提问，用户核对后才发送文字。
- 画面用于展示交互流程。跟踪精度、透视质量和真机帧率仍需按[头显验收清单](../docs/headset.md)测试。

## 重新生成

安装 Node.js 22.13 或更高版本、带 libx264 的 FFmpeg 和中文字体，例如苹方或 Noto Sans CJK SC。在仓库根目录运行以下命令。

```sh
npm ci
npx playwright install chromium
npm run demo:check
npm run demo:proofs
npm run demo
```

- `demo:check` 按顺序跑完分镜，检查星宝抓取、两条对话记录和新增云朵等结果，跳过视频编码。
- `demo:proofs` 将关键帧输出到 `artifacts/proofs/`，用于检查取景和字幕。
- `demo` 逐帧渲染并覆盖 [MP4、8 张 PNG、GIF 和缩略图](../docs/media/)。只想从现有视频和截图重新制作预览时，运行 `node demo/preview.mjs`。

可用环境变量 `CHROME` 指定兼容的 Chromium 可执行文件。macOS 默认启用 Metal。遇到驱动问题时，运行 `DEMO_METAL=0 npm run demo` 切换到软件渲染。字体和 GPU 差异可能改变少量像素。

[返回项目首页](../README.md)
