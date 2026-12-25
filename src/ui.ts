import * as T from 'three'
import {
  createIcons,
  Settings2,
  Plus,
  Dices,
  Scan,
  CircleHelp,
  X,
  ArrowUp,
  Square,
  Pencil,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Hand,
  Mic,
  Mouse,
  Glasses,
  RefreshCw,
  Waves,
  MoveUp,
  Shuffle,
  Orbit,
} from 'lucide'
import { SHAPES, createAvatar } from './avatar'
import { lighting } from './environment'
import { setPairCode, createCloudBot } from './chat'
import { spokenField } from './voice'
import { LIMIT, ACCOUNT_COLORS, PALETTE, QUICK, type Desk, type Bot, type Profile, type Play } from './model'
import type { World } from './world'
import type { MixedReality } from './xr'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const icons = (root: Element | Document = document) =>
  createIcons({
    icons: {
      Settings2,
      Plus,
      Dices,
      Scan,
      CircleHelp,
      X,
      ArrowUp,
      Square,
      Pencil,
      ChevronLeft,
      ChevronRight,
      Trash2,
      Hand,
      Mic,
      Mouse,
      Glasses,
      RefreshCw,
      Waves,
      MoveUp,
      Shuffle,
      Orbit,
    },
    root,
    attrs: { 'aria-hidden': 'true', 'stroke-width': 2 },
  })
const icon = (name: string) => '<i data-lucide="' + name + '"></i>'
const label = (tag: string, text: string, cls = '') => {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  return el
}
const byId = (id: string, fn: () => void) => ($(id).onclick = fn)

function usePreview() {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setSize(320, 320, false)
  renderer.setClearColor(0xffffff, 0)
  const scene = new T.Scene()
  lighting(scene)
  const camera = new T.PerspectiveCamera(31, 1, 0.1, 20)
  camera.position.set(0, 0.66, 4.78)
  camera.lookAt(0, 0.04, 0)
  let toy: ReturnType<typeof createAvatar> | undefined
  function set(profile: Profile) {
    toy?.root.removeFromParent()
    toy?.dispose()
    toy = createAvatar(profile.shape, profile.color, 25)
    scene.add(toy.root)
  }
  function draw(t = 0) {
    if (!toy) return
    toy.root.rotation.y = 0.28 * Math.sin(t * 0.002)
    toy.update(0.025, { mood: 'idle', gazeX: 0, gazeY: 0, speed: 0, impact: 0, reduced: !t })
    renderer.render(scene, camera)
  }
  return {
    canvas: renderer.domElement,
    set,
    draw,
    portrait(profile: Profile) {
      set(profile)
      draw()
      const img = new Image()
      img.alt = ''
      img.src = renderer.domElement.toDataURL()
      return img
    },
  }
}

export class Interface {
  private desk: Desk
  private dialog = $<HTMLDialogElement>('dialog')
  private chat = $('chat')
  private sheet = $('popover')
  private labels = new Map<string, HTMLButtonElement>()
  private preview?: ReturnType<typeof usePreview>
  private toastTimeout = 0
  private selected = ''
  private canXR = false
  private newMessages = 0
  private greeter = ''
  private dictating = ''
  private filled = false
  constructor(
    private world: World,
    private xr: MixedReality,
  ) {
    const d = (this.desk = world.desk)
    icons()
    this.buildNames()
    this.syncStatus()
    void xr.supported().then(v => {
      this.canXR = v
    })
    byId('greeting', () => {
      const bot = d.bots.find(b => b.id === this.greeter)
      if (!bot || !d.connected) return
      d.focus(bot.id)
      void d.voice.start()
    })
    byId('connection', () => this.settings())
    byId('settings', () => this.settings())
    byId('add', () => this.editor())
    byId('help', () => this.instructions())
    byId('play', () => this.play())
    byId('reset', () => {
      d.play('reset')
      this.toast('大家都归位了')
    })
    byId('xr', () => {
      if (!this.canXR) {
        this.instructions(true)
        return
      }
      void this.enter()
    })
    addEventListener('pointerdown', e => {
      if (!this.sheet.hidden && !(e.target as Element).closest('#popover,#play')) this.closeSheet()
    })
    this.dialog.addEventListener('close', () => {
      if (this.dictating) {
        this.dictating = ''
        d.voice.cancel()
      }
    })
    this.dialog.addEventListener('click', e => {
      if (e.target !== this.dialog) return
      const r = this.dialog.getBoundingClientRect()
      if (e.clientX < r.left || e.clientY < r.top || e.clientX > r.right || e.clientY > r.bottom)
        this.dialog.close()
    })
    addEventListener('keydown', e => {
      if (this.world.xr || this.dialog.open || e.isComposing) return
      if (e.key === 'Escape') {
        if (this.desk.voice.busy) this.desk.voice.cancel()
        else if (!this.sheet.hidden) this.closeSheet()
        else this.desk.focus('')
      }
      if ((e.target as Element)?.matches('input,select') || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '?') this.instructions()
      if (e.key === 'r') this.desk.play('reset')
      if (/^[1-9]$/.test(e.key)) {
        const b = d.bots[Number(e.key) - 1]
        if (b) d.focus(b.id)
      }
    })
    d.listeners.add(event => {
      if (event === 'status') this.syncStatus()
      if (event === 'roster') this.buildNames()
      if (event === 'focus' || event === 'roster') {
        if (event === 'roster') this.selected = ''
        this.chatPanel()
      }
      if (event === 'chat' && !this.world.xr) this.messages()
      if (event === 'voice' && !this.world.xr) {
        if (this.dictating) this.fieldStatus()
        else this.micPanel()
      }
      if (event === 'settings') document.documentElement.classList.toggle('reduce', d.reduced)
    })
    document.documentElement.classList.toggle('reduce', d.reduced)
  }
  private syncStatus() {
    const el = $('connection')
    el.querySelector('span')!.textContent = this.desk.problem
      ? '连接异常'
      : this.desk.connected
        ? this.desk.status.label
        : '正在连接'
    el.dataset.mode = this.desk.problem ? 'error' : this.desk.status.mode
  }
  private async enter() {
    try {
      this.closeSheet()
      this.dialog.close()
      await this.xr.start()
    } catch (e) {
      this.instructions(true, e instanceof Error ? e.message : '未能进入透视。请检查浏览器权限。')
    }
  }
  toast(text: string) {
    const t = $('toast')
    t.textContent = text
    t.hidden = false
    clearTimeout(this.toastTimeout)
    this.toastTimeout = window.setTimeout(() => (t.hidden = true), 2100)
  }
  private closeSheet() {
    this.sheet.hidden = true
    $('play').setAttribute('aria-expanded', 'false')
  }
  private modal(title: string, html: string, style = '') {
    this.closeSheet()
    if (this.dictating || this.desk.voice.busy) {
      this.dictating = ''
      this.desk.voice.cancel()
    }
    this.dialog.className = 'sheet ' + style
    this.dialog.innerHTML =
      '<div class="top"><h2 id="title"></h2><button id="close" class="circle" aria-label="关闭">' +
      icon('x') +
      '</button></div>' +
      html
    $('title').textContent = title
    this.dialog.setAttribute('aria-labelledby', 'title')
    icons(this.dialog)
    byId('close', () => this.dialog.close())
    if (!this.dialog.open) this.dialog.showModal()
    this.dialog.scrollTop = 0
  }
  private confirm(title: string, description: string, submit: string, fn: () => void) {
    this.modal(
      title,
      '<p id="description"></p><div class="actions"><button id="cancel" class="soft">取消</button><button id="confirm" class="danger"></button></div>',
    )
    $('description').textContent = description
    $('confirm').textContent = submit
    byId('cancel', () => this.dialog.close())
    byId('confirm', () => {
      this.dialog.close()
      fn()
    })
  }
  private buildNames() {
    const div = $('labels')
    div.replaceChildren()
    this.labels.clear()
    $('empty').hidden = this.desk.bots.length > 0
    // Put the first voice action above a real member of the connected roster.
    let nearest = Infinity
    this.greeter = ''
    for (const bot of this.desk.bots) {
      const pos = this.desk.physics.body(bot.id)!.position
      const score = Math.abs(pos.x) + 0.33 * pos.z
      if (score < nearest) {
        nearest = score
        this.greeter = bot.id
      }
    }
    for (const bot of this.desk.bots) {
      const btn = document.createElement('button')
      btn.className = 'name'
      btn.style.setProperty('--tint', bot.color)
      btn.onclick = () => this.desk.focus(bot.id)
      btn.title = bot.name + ' · ' + bot.role
      btn.setAttribute('aria-label', '与' + bot.name + '聊天')
      btn.append(document.createElement('i'), label('span', bot.name))
      this.labels.set(bot.id, btn)
      div.append(btn)
    }
  }
  update() {
    if (this.world.xr) return
    const d = this.desk
    const greeting = $('greeting')
    const anchor = this.world.toys.get(this.greeter)
    const greet =
      d.greet &&
      d.connected &&
      !!anchor &&
      !d.selected &&
      !this.dialog.open &&
      anchor.projected.y - anchor.projected.z > 160 &&
      Math.abs(anchor.projected.x - innerWidth / 2) < innerWidth * 0.22
    greeting.hidden = !greet
    if (anchor && greet) {
      const aria = '用语音和' + anchor.bot.name + '聊天'
      if (greeting.getAttribute('aria-label') !== aria) greeting.setAttribute('aria-label', aria)
      const { x, y, z } = anchor.projected
      greeting.style.transform =
        'translate3d(' + Math.round(x) + 'px,' + Math.round(y - z * 1.08 - 17) + 'px,0) translate(-50%,-100%)'
    }
    const taken: { x: number; y: number }[] = []
    for (const [id, btn] of this.labels) {
      const { projected: p, bot: b } = this.world.toys.get(id)!
      const body = d.physics.body(id)!
      const focus = d.hover === id || d.selected === id
      const y = p.y + p.z * 1.043 + (innerWidth < 600 ? 20 : 27)
      const blocked = taken.some(other => Math.abs(other.x - p.x) < 75 && Math.abs(other.y - y) < 32)
      btn.hidden = body.held || ((!d.names || blocked) && !focus && !b.unread && !b.active)
      if (btn.hidden) continue
      taken.push({ x: p.x, y })
      btn.style.transform = 'translate3d(' + Math.round(p.x) + 'px,' + Math.round(y) + 'px,0) translate(-50%,-50%)'
      const state = b.active ? 'working' : b.unread ? 'unread' : focus ? 'focus' : ''
      if (btn.dataset.state !== state) btn.dataset.state = state
    }
  }
  private play() {
    if (!this.sheet.hidden) {
      this.closeSheet()
      return
    }
    const actions: [Play, string, string][] = [
      ['bounce', '弹一弹', 'move-up'],
      ['spin', '转圈圈', 'orbit'],
      ['wave', '跳个浪花', 'waves'],
      ['scatter', '四处翻滚', 'shuffle'],
    ]
    this.sheet.replaceChildren()
    for (const [key, name, glyph] of actions) {
      const btn = document.createElement('button')
      btn.innerHTML = icon(glyph) + name
      btn.onclick = () => {
        this.desk.play(key)
        this.closeSheet()
      }
      this.sheet.append(btn)
    }
    icons(this.sheet)
    this.sheet.hidden = false
    $('play').setAttribute('aria-expanded', 'true')
  }
  private instructions(xr = false, error = '') {
    const tips = xr
      ? [
          [
            'glasses',
            '打开 PICO 透视',
            '在 PICO 浏览器打开本服务，允许空间定位和手部追踪。电脑预览不会访问摄像头。',
          ],
          [
            'scan',
            '对准你的桌面',
            '看向一块空白桌面，确认蓝色轮廓完全落在桌上。无法识别时，依次标记近侧左角、右角和远侧桌边。',
          ],
          ['hand', '用手和 Bot 打招呼', '指向并停留约一秒打开对话。轻捏拿起，转动手腕再松手。也可用手柄扳机。'],
        ]
      : [
          ['mic', '开口提问，字幕回复', '点 Bot 后选「开始说话」，说完停顿，核对字幕后发送。收音时可随时取消。'],
          ['mouse', '按住拖动，松开抛出', '快速甩动可以滚远一点。右键让它跳起，滚轮让它转圈，拖动时滚轮可升降。'],
          [
            'hand',
            '戴上 PICO',
            '先在设置里打开「指向即听」。标定后，指向 Bot 停留约一秒就能说话。捏合抓起，转动手腕再松手。',
          ],
        ]
    this.modal(
      xr ? '放到我的桌面' : '玩法指南',
      '<div id="tips"></div><div id="warning" class="note"></div><button class="primary full" id="got-it"></button>',
    )
    for (const [glyph, head, body] of tips) {
      const row = document.createElement('div')
      row.className = 'tip'
      row.innerHTML = icon(glyph) + '<div><strong>' + head + '</strong><p>' + body + '</p></div>'
      $('tips').append(row)
    }
    icons($('tips'))
    $('warning').hidden = !xr
    $('warning').textContent =
      error || '当前是 3D 预览。用支持沉浸式 AR 的 PICO 通过 HTTPS 或 USB 本机转发打开，才能放到真实桌面。'
    $('got-it').textContent = xr && this.canXR ? '再次进入' : '知道了'
    byId('got-it', () => {
      if (xr && this.canXR) void this.enter()
      else this.dialog.close()
    })
  }
  private settings() {
    const d = this.desk
    this.modal(
      '设置',
      '<div class="setting"><strong>指向即听</strong><input type="checkbox" role="switch" id="auto-voice" aria-label="指向即听"></div>' +
        '<p>仅本次会话有效。在头显里指向 Bot 停留约一秒开始收音，停顿后结束。录音在连接的电脑上识别，确认后只发送文字。</p><p id="mic-access" class="err"></p><hr><div class="setting"><strong>显示名字</strong><input type="checkbox" role="switch" id="names" aria-label="显示名字"></div>' +
        '<div class="setting"><strong>减少动态效果</strong><input type="checkbox" role="switch" id="reduced" aria-label="减少动态效果"></div>' +
        '<hr><div class="setting"><strong>对话服务</strong><span id="mode"></span></div><p id="mode-detail"></p>' +
        '<details id="pair"><summary>设备配对</summary><input type="password" id="code" autocomplete="off" placeholder="输入服务器配对码" aria-label="设备配对码"></details>' +
        '<p id="status-error" class="err"></p><button class="soft full" id="reconnect">' +
        icon('refresh-cw') +
        '重新连接</button>' +
        '<p class="fine">对话记录保存在这台设备上。你可以在每个 Bot 的对话窗口中清除。Mochi 是独立的第三方项目。</p>',
    )
    for (const key of ['names', 'reduced'] as const) {
      const field = $<HTMLInputElement>(key)
      field.checked = d[key]
      field.onchange = () => {
        d[key] = field.checked
        d.settings()
      }
    }
    const toggle = $<HTMLInputElement>('auto-voice')
    toggle.checked = d.voice.onPoint
    toggle.onchange = async () => {
      if (!toggle.checked) {
        d.voice.onPoint = false
        d.voice.cancel()
        return
      }
      toggle.disabled = true
      try {
        await d.voice.enable()
      } catch {
        toggle.checked = false
        const access = $('mic-access')
        if (access) access.textContent = '未取得麦克风权限。请检查浏览器授权与安全连接。'
      } finally {
        toggle.disabled = false
      }
    }
    $('mode').textContent = d.status.label
    $('mode-detail').textContent =
      d.status.mode === 'bridge'
        ? '通过 Grok Bot Bridge 向已授权的 Bot 发送消息，回信可能需要几分钟。'
        : d.remote
          ? '已加载账号中的 Bot。每条消息会发到对应的 Grok Bot 会话。重新连接可更新名单。'
          : d.status.mode === 'grok'
            ? '通过 xAI API 发送角色设定和最近的对话，按实际用量计费。'
            : '本地演示使用预设回复。要连接已有的 Bot，请在电脑上进入项目目录，运行 npm run login 完成独立授权，再用 npm run start:grok 启动服务。'
    $('status-error').textContent = d.problem
    $<HTMLDetailsElement>('pair').open = d.problem.includes('配对')
    byId('reconnect', async () => {
      const code = $<HTMLInputElement>('code').value.trim()
      if (code) setPairCode(code)
      const btn = $<HTMLButtonElement>('reconnect')
      btn.disabled = true
      btn.textContent = '连接中…'
      await d.connect()
      if (!btn.isConnected) return
      if (d.problem) this.settings()
      else {
        this.dialog.close()
        this.toast('当前对话服务 · ' + d.status.label)
      }
    })
  }
  private editor(bot?: Bot, source?: 'link' | 'cloud') {
    const d = this.desk
    if (!bot && d.bots.length >= LIMIT) {
      this.toast('桌面已满，最多放 12 个 Bot')
      return
    }
    if (!bot && d.status.mode === 'sdk' && !source) {
      this.modal(
        '添加 Bot',
        '<p>连接一个已有的 Bot，或给你的 Grok Bot 账号添加一位新成员。</p>' +
          '<button id="link-bot" class="primary full"></button><button id="cloud-new" class="soft full">' +
          icon('plus') +
          '在账号中新建 Bot</button>',
      )
      const link = $<HTMLButtonElement>('link-bot')
      link.textContent = d.available.length ? '连接已有 Bot · ' + d.available.length : '现有 Bot 已全部在桌面上'
      link.disabled = !d.available.length
      byId('link-bot', () => this.editor(undefined, 'link'))
      byId('cloud-new', () => this.editor(undefined, 'cloud'))
      return
    }
    this.profileForm(bot, source === 'cloud')
  }
  private profileForm(bot: Bot | undefined, cloud: boolean) {
    const d = this.desk
    if (!bot && !cloud && d.remote && !d.available.length) {
      this.toast('已授权的 Bot 都在桌面上了')
      return
    }
    const n = d.bots.length
    const palette = cloud ? ACCOUNT_COLORS : PALETTE
    let profile: Profile = bot
      ? { ...bot }
      : d.remote && !cloud
        ? d.remoteProfile(d.available[0])
        : {
            id: crypto.randomUUID(),
            name: d.suggestedName(SHAPES[n].id),
            role: '生活助手',
            color: palette[n % palette.length],
            shape: SHAPES[n].id,
          }
    this.modal(
      bot ? '编辑 Bot' : cloud ? '新建 Grok Bot' : d.remote ? '连接 Bot' : '添加 Bot',
      '<div class="preview"><button id="left" class="circle glass" aria-label="上个造型">' +
        icon('chevron-left') +
        '</button><div id="model"></div><button id="right" class="circle glass" aria-label="下个造型">' +
        icon('chevron-right') +
        '</button></div>' +
        '<div class="variant"><select id="shape" aria-label="造型"></select><span id="counter"></span></div><div id="colors"></div>' +
        '<form id="form"><label id="remote-wrap">已授权的 Grok Bot<select id="remote"></select></label><label for="nickname">名字</label><div class="field"><input id="nickname" required maxlength="24" autocomplete="off" placeholder="给它取个名字"><button id="say-name" type="button" aria-label="说出名字">' +
        icon('mic') +
        '</button></div>' +
        '<label for="role">角色</label><div class="field"><input id="role" required maxlength="256" placeholder="例如，擅长整理资料的研究搭档"><button id="say-role" type="button" aria-label="说出角色">' +
        icon('mic') +
        '</button></div><div id="dictation" class="fine" aria-live="polite"></div>' +
        '<div class="actions"><button type="button" id="delete" class="soft">移出桌面</button><button type="submit" class="primary" id="save"></button></div></form>',
      'editor',
    )
    const preview = (this.preview ??= usePreview())
    const nickname = $<HTMLInputElement>('nickname'),
      role = $<HTMLInputElement>('role'),
      shape = $<HTMLSelectElement>('shape')
    const pick = $<HTMLSelectElement>('remote')
    for (const s of SHAPES) shape.add(new Option(s.label, s.id))
    for (const item of d.available) pick.add(new Option(item.name, item.id))
    $('remote-wrap').hidden = !d.remote || !!bot || cloud
    if (d.remote) {
      const note = label(
        'p',
        cloud
          ? '这个 Bot 将创建在你的 Grok Bot 账号中。'
          : '名字、造型和角色仅在此设备显示，不会改动账号中的 Bot。',
        'fine',
      )
      $('form').insertBefore(note, $('form').querySelector('label[for=nickname]'))
    }
    $('model').append(preview.canvas)
    const render = () => {
      shape.value = profile.shape
      preview.set(profile)
      preview.draw()
      $('counter').textContent = shape.selectedIndex + 1 + ' / ' + SHAPES.length
      $('model').style.setProperty('--tint', profile.color)
      for (const el of $('colors').children)
        el.setAttribute('aria-pressed', String((el as HTMLElement).dataset.color === profile.color.toUpperCase()))
    }
    const load = () => {
      nickname.value = profile.name
      role.value = profile.role
      render()
    }
    pick.onchange = () => {
      profile = d.remoteProfile(d.available[pick.selectedIndex])
      load()
    }
    const shift = (j: number) => {
      const automatic = !bot && (!d.remote || cloud) && nickname.value === d.suggestedName(profile.shape)
      profile.shape = SHAPES[(shape.selectedIndex + j + SHAPES.length) % SHAPES.length].id
      if (automatic) nickname.value = d.suggestedName(profile.shape)
      render()
    }
    for (const [id, input] of [
      ['say-name', nickname],
      ['say-role', role],
    ] as const) {
      byId(id, () => {
        if (d.voice.busy) {
          d.voice.stop()
          return
        }
        this.dictating = id
        this.filled = false
        void d.voice.start(text => {
          if (input.isConnected && this.dialog.open) {
            input.value = spokenField(text, input.maxLength)
            this.filled = true
          }
        })
      })
    }
    byId('left', () => shift(-1))
    byId('right', () => shift(1))
    shape.onchange = () => shift(0)
    for (const [idx, color] of palette.entries()) {
      const swatch = document.createElement('button')
      swatch.setAttribute(
        'aria-label',
        [
          '蜂蜜黄',
          '湖蓝',
          '珊瑚红',
          '薰衣草紫',
          '薄荷绿',
          '橘子橙',
          '樱花粉',
          '青蓝',
          cloud ? '棕色' : '柠檬绿',
          '雾灰',
        ][idx],
      )
      swatch.style.backgroundColor = color
      swatch.dataset.color = color.toUpperCase()
      swatch.onclick = () => {
        profile.color = color
        render()
      }
      $('colors').append(swatch)
    }
    load()
    const holder = $('model')
    const step = (t: number) => {
      if (!holder.isConnected || !this.dialog.open) return
      preview.draw(d.reduced ? 0 : t)
      if (!d.reduced) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
    $('delete').hidden = !bot
    if (bot)
      byId('delete', () =>
        this.confirm(
          '移出桌面？',
          '会同时删除这台设备上与 ' + bot.name + ' 的聊天记录。远端 Bot 不受影响。',
          '移出',
          () => d.remove(bot.id),
        ),
      )
    $('save').textContent = bot ? '保存' : cloud ? '下一步' : '放到桌面'
    $<HTMLFormElement>('form').onsubmit = e => {
      e.preventDefault()
      if (d.voice.busy || !nickname.value.trim() || !role.value.trim()) return
      const { color, shape } = profile
      const fields = { name: nickname.value.trim(), role: role.value.trim(), color, shape }
      if (cloud) {
        this.confirmCloud(fields)
        return
      }
      this.dialog.close()
      if (bot) d.edit(bot.id, fields)
      else {
        d.focus('')
        d.add({ ...profile, ...fields })
        this.toast(fields.name + ' 加入了桌面')
      }
    }
  }
  private fieldStatus() {
    const v = this.desk.voice,
      caption = $('dictation')
    if (!caption) return
    for (const id of ['say-name', 'say-role']) {
      const btn = $<HTMLButtonElement>(id)
      const active = this.dictating === id && v.busy
      btn.disabled = !active && v.busy
      if (btn.dataset.active !== String(active)) {
        btn.dataset.active = String(active)
        btn.innerHTML = icon(active ? 'square' : 'mic')
        btn.setAttribute('aria-label', active ? '结束收音' : id === 'say-name' ? '说出名字' : '说出角色')
        icons(btn)
      }
    }
    for (const id of ['nickname', 'role', 'save', 'remote', 'left', 'right', 'shape', 'delete'])
      $<HTMLButtonElement>(id).disabled = v.busy
    caption.textContent = v.busy || v.error ? v.caption : this.filled ? '识别完成，请核对。' : '已取消收音。'
    if (!v.busy) {
      this.dictating = ''
      if (v.error) v.cancel()
    }
  }
  private confirmCloud(fields: Pick<Profile, 'name' | 'role' | 'shape' | 'color'>) {
    const d = this.desk
    const form = $('form')
    const confirmation = document.createElement('section')
    confirmation.innerHTML =
      '<p id="review-name"></p><p class="err" role="alert"></p>' +
      '<div class="actions"><button id="back" class="soft">返回修改</button><button id="cloud-go" class="primary">确认创建</button></div>'
    form.hidden = true
    const controls = Array.from(
      this.dialog.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('.preview button,#colors button,#shape'),
    )
    for (const el of controls) el.disabled = true
    form.after(confirmation)
    $('review-name').textContent =
      '将在已登录的 Grok Bot 账号中创建「' +
      fields.name +
      '」（' +
      fields.role +
      '）。移出桌面后，云端仍会保留它。'
    const go = $<HTMLButtonElement>('cloud-go'),
      back = $<HTMLButtonElement>('back')
    back.onclick = () => {
      confirmation.remove()
      form.hidden = false
      for (const el of controls) el.disabled = false
    }
    go.onclick = async () => {
      go.disabled = back.disabled = true
      go.textContent = '创建中…'
      const status = d.status
      try {
        const remote = await createCloudBot(fields)
        if (d.status === status) {
          d.focus('')
          d.add(d.remoteProfile(remote))
        }
        if (confirmation.isConnected) this.dialog.close()
        this.toast('已创建 ' + remote.name)
      } catch (e) {
        const message = e instanceof Error ? e.message : '请在 Grok Bot 里确认创建结果。'
        confirmation.querySelector('.err')!.textContent = message
        if (!this.dialog.open || !confirmation.isConnected) this.toast(message)
        back.disabled = false
        go.textContent = '未确认创建'
      }
    }
  }
  private chatPanel() {
    const d = this.desk,
      b = d.current
    if (this.world.xr || !b) {
      this.chat.hidden = true
      this.chat.replaceChildren()
      this.selected = ''
      document.body.classList.remove('chatting')
      return
    }
    this.closeSheet()
    if (this.selected === b.id) return
    this.selected = b.id
    document.body.classList.add('chatting')
    this.chat.hidden = false
    this.chat.innerHTML =
      '<div class="top"><div id="portrait"></div><div class="person"><h3 id="who"></h3><span id="role-label"></span></div>' +
      '<button class="circle" id="edit" aria-label="编辑 Bot" title="编辑 Bot">' +
      icon('pencil') +
      '</button><button class="circle" id="clear" aria-label="清除聊天记录" title="清除聊天记录">' +
      icon('trash-2') +
      '</button>' +
      '<button class="circle" id="dismiss" aria-label="收起对话">' +
      icon('x') +
      '</button></div>' +
      '<div class="log" id="log" role="log"></div><div class="err" id="error" role="alert"></div><div id="quick"></div>' +
      '<section id="voicebox"><div id="review" hidden></div><div id="meter" aria-hidden="true" hidden></div>' +
      '<div id="mic-state" role="status"></div><div class="voice-actions"><button id="discard" class="circle" aria-label="取消语音">' +
      icon('x') +
      '</button>' +
      '<button id="mic" class="primary"></button><button id="send" class="primary" hidden>' +
      icon('arrow-up') +
      '确认发送</button></div></section>' +
      '<div id="footnote" class="fine"></div>'
    icons(this.chat)
    $('who').textContent = b.name
    $('role-label').textContent = b.role
    $('portrait').append((this.preview ??= usePreview()).portrait(b))
    $('footnote').textContent = d.remote
      ? d.status.label + ' · 停止等待不会撤回消息'
      : d.status.mode === 'demo'
        ? '本地演示 · 回复来自预设内容'
        : 'Grok API · 按实际用量计费'
    byId('edit', () => this.editor(b))
    byId('dismiss', () => d.focus(''))
    byId('clear', () =>
      this.confirm('清除聊天记录？', '只会清除这台设备上与 ' + b.name + ' 的对话。', '清除', () => d.clear(b)),
    )
    for (const q of QUICK) {
      const el = document.createElement('button')
      el.textContent = q
      el.onclick = () => void d.send(b, q)
      $('quick').append(el)
    }
    for (let j = 0; j < 25; j++) $('meter').append(document.createElement('i'))
    byId('mic', () => {
      if (b.active) b.active.abort()
      else if (d.voice.busy) d.voice.stop()
      else void d.voice.start()
    })
    byId('discard', () => d.voice.discard())
    byId('send', () => d.voice.commit())
    this.newMessages = -1
    this.messages()
  }
  private messages() {
    const b = this.desk.current
    if (!b || this.chat.hidden || this.selected !== b.id) return
    const log = $('log')
    const end = log.scrollHeight - log.scrollTop - log.clientHeight < 65 || b.history.length !== this.newMessages
    if (this.newMessages !== b.history.length || log.childElementCount !== b.history.length || !b.active) {
      log.replaceChildren()
      if (!b.history.length) {
        log.append(label('div', '你好，我是' + b.name + '！点一下麦克风，就能和我说话。', 'message assistant'))
      }
      for (const msg of b.history) log.append(label('div', msg.content, 'message ' + msg.role))
      this.newMessages = b.history.length
    }
    if (b.active && log.lastChild)
      log.lastChild.textContent =
        b.history.at(-1)?.content || (this.desk.remote ? '等待 Bot 回复，可能需要几分钟…' : '正在想…')
    if (end) log.scrollTop = log.scrollHeight
    this.micPanel()
  }
  private micPanel() {
    const d = this.desk,
      b = d.current,
      v = d.voice
    if (!b || this.chat.hidden || this.selected !== b.id) return
    const busy = v.busy,
      review = !busy && !b.active && !!b.draft
    $('error').textContent = v.error || b.error
    $('quick').hidden = d.status.mode !== 'demo' || !!b.history.length || !!b.active || busy || review
    $<HTMLButtonElement>('clear').disabled = !!b.active || !b.history.length || busy
    $<HTMLButtonElement>('edit').disabled = !!b.active || busy
    $('voicebox').dataset.phase = v.phase
    $('review').hidden = !review
    $('review').textContent = review ? b.draft : ''
    $('meter').hidden = v.phase !== 'listening'
    if (v.phase === 'listening') {
      Array.from($('meter').children).forEach((bar, i) => {
        const t = Math.abs(Math.sin(v.elapsed * 7 + i * 0.72))
        ;(bar as HTMLElement).style.height = 4 + Math.round(v.level * (7 + 27 * t)) + 'px'
      })
    }
    const mic = $('mic')
    const stop = b.active || busy
    const action = b.active
      ? '停止等待'
      : v.phase === 'listening'
        ? '结束收音'
        : busy
          ? '取消'
          : review
            ? '重说'
            : v.error
              ? '再试一次'
              : '开始说话'
    if (mic.getAttribute('aria-label') !== action) {
      mic.innerHTML = icon(stop ? 'square' : 'mic') + action
      mic.setAttribute('aria-label', action)
      icons(mic)
    }
    $('discard').hidden = !review && v.phase !== 'listening'
    $('send').hidden = !review
    $('mic-state').textContent = b.active
      ? '正在等待回复'
      : review
        ? '核对字幕后发送给 ' + b.name
        : v.error
          ? '请检查麦克风和连接'
          : v.caption
  }
}
