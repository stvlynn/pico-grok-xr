// All lettering is rendered at delivery resolution. App labels and subtitles
// live in the 3D scene. These titles only explain the filmed steps.
const cues = [
  [0, 2.68, 'Mochi', '让 Grok Bot 来到你的桌面'],
  [2.85, 5.62, '01    对准桌面', '检查蓝线范围，轻捏放置'],
  [5.7, 7.47, '02    靠近它', '伸手去拿那颗紫色的星星'],
  [7.52, 11.78, '03    捏住，再松手', '抬起、轻抛，让它沿着桌面滚动'],
  [11.87, 13.35, '04    一键归位', '让伙伴们回到身边'],
  [13.44, 15.68, '05    指向即听', '指向暖暖，停留约一秒'],
  [15.72, 18.5, '06    开口提问', '“暖暖，给我一个灵感。”'],
  [18.56, 20.55, '07    核对字幕', '确认后，只发送文字'],
  [20.63, 24.47, '08    看它回复', '字幕留在桌面上方'],
  [24.58, 27.18, '09    添加伙伴', '在头显里选择新造型'],
  [27.24, 30.65, '10    换个颜色', '给云朵挑个颜色，还能用语音起名'],
  [30.73, 33.77, '11    一起玩', '轻捏「弹一弹」，大家一起跳'],
  [33.85, 36, 'Mochi', 'github.com/stvlynn/pico-grok-xr'],
]
const ease = t => {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}
export function overlay(c, logo, t, stamp) {
  c.save()
  c.scale(c.canvas.width / 1920, c.canvas.height / 1080)
  c.textAlign = 'left'
  c.textBaseline = 'middle'
  const text = (s, x, y, size, weight, color = '#ffffff') => {
    c.font =
      weight +
      ' ' +
      size +
      'px -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif'
    c.fillStyle = color
    c.fillText(s, x, y)
  }
  const pill = (x, y, w, h, r, bg) => {
    c.fillStyle = bg
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
  if (stamp) {
    c.shadowColor = '#192a461a'
    c.shadowBlur = 12
    pill(47, 43, 308, 70, 35, 'rgba(255,255,255,.94)')
    c.shadowColor = 'transparent'
    c.drawImage(logo, 63, 52, 50, 50)
    text('Mochi', 121, 79, 35, 780, '#172644')
    text('Grok Bot XR', 237, 80, 17.5, 610, '#55627a')
    const note = t >= 15.22 && t < 24.47 ? '语音模拟' : '模拟演示'
    pill(1605, 47, 267, 60, 30, 'rgba(13,28,54,.79)')
    c.fillStyle = '#76edd1'
    c.beginPath()
    c.arc(1638, 77, 7.5, 0, 2 * Math.PI)
    c.fill()
    text('PICO  /  ' + note, 1660, 79, 24, 620)
  } else {
    const cue = cues.find(([a, b]) => t >= a && t < b)
    if (cue) {
      const [start, end, lead, copy] = cue
      const intro = lead === 'Mochi'
      const progress =
        (t === 0 || start === 0 ? 1 : ease((t - start) / 0.26)) *
        (end === 36 ? 1 : 1 - ease((t - end + 0.19) / 0.19))
      c.globalAlpha = progress
      const grad = c.createLinearGradient(0, 705, 0, 1080)
      grad.addColorStop(0, 'rgba(10,20,43,0)')
      grad.addColorStop(0.77, 'rgba(10,20,43,.50)')
      grad.addColorStop(1, 'rgba(10,20,43,.68)')
      c.fillStyle = grad
      c.fillRect(0, 705, 1920, 375)
      c.translate(0, (1 - progress) * 13)
      if (intro) {
        text(lead, 73, 908, 87, 800)
        text(copy, 76, 988, t > 33 ? 38 : 42, 590)
      } else {
        const [num, title] = lead.split('    ')
        pill(76, 903, 64, 46, 18, '#2a58fd')
        c.textAlign = 'center'
        text(num, 108, 928, 27, 690)
        c.textAlign = 'left'
        text(title, 157, 927, 36, 650)
        text(copy, 75, 997, 47, 650)
      }
    }
    c.globalAlpha = 1
    for (let n = 0; n < 6; n++) {
      const start = [0, 2.75, 6.3, 13.36, 20.46, 24.5, 36][n]
      const end = [2.75, 6.3, 13.36, 20.46, 24.5, 36][n]
      const x = 75 + n * 296
      pill(x, 1054, 285, 4, 2, 'rgba(255,255,255,.34)')
      if (t > start) pill(x, 1054, 285 * Math.min(1, (t - start) / (end - start)), 4, 2, '#fff')
    }
    const transition = 1 - ease(Math.abs(t - 2.75) / 0.22)
    if (transition) {
      c.fillStyle = 'rgba(248,251,255,' + transition + ')'
      c.fillRect(0, 0, 1920, 1080)
    }
  }
  c.restore()
}
