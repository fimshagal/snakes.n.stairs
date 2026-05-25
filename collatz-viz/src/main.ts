import './style.css'
import { Application, Container, Graphics, Text, TextStyle } from 'pixi.js'
import gsap from 'gsap'
import {
  type CollatzParams,
  type RangeStats,
  averageRatio,
  computeAllRangeStats,
  getPredecessors,
  maxPowerForViewport,
  rangeLabel,
  rangeNumbers,
} from './collatz'

const RANGE_DURATION = 10
const MIN_ROW_HEIGHT = 22
const BOTTOM_ROW_HEIGHT = 36
const PADDING_X = 24
const PADDING_TOP = 100
const STATS_POWER_LIMIT = 24

type NodeHighlight = 'normal' | 'range' | 'active'

const COLOR_RANGE = 0xb0c4e8
const COLOR_ACTIVE = 0xffd166

interface NodeLayout {
  n: number
  x: number
  y: number
  label: Text
  baseColor: number
  baseSize: number
}

interface RangeLayout {
  power: number
  y: number
  rowHeight: number
  label: Text
  nodes: Map<number, NodeLayout>
}

class CollatzPresentation {
  private app!: Application
  private root = new Container()
  private linesLayer = new Container()
  private nodesLayer = new Container()
  private activeLines = new Container()
  private oneNode: NodeLayout | null = null
  private ranges: RangeLayout[] = []
  private visibleStats: RangeStats[] = []
  private globalStats: RangeStats[] = []
  private params: CollatzParams = { q: 3, w: 1 }
  private maxPower = 1
  private timeline: gsap.core.Timeline | null = null
  private playing = false

  async init() {
    this.app = new Application()
    await this.app.init({
      resizeTo: window,
      background: 0x0a0e17,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    })

    const mount = document.getElementById('pixi-root')
    mount?.appendChild(this.app.canvas)

    this.root.addChild(this.linesLayer, this.activeLines, this.nodesLayer)
    this.app.stage.addChild(this.root)

    this.bindControls()
    this.rebuild()
    window.addEventListener('resize', () => this.rebuild())
  }

  private bindControls() {
    const qInput = document.getElementById('input-q') as HTMLInputElement
    const wInput = document.getElementById('input-w') as HTMLInputElement
    const btnPlay = document.getElementById('btn-play')!
    const btnRebuild = document.getElementById('btn-rebuild')!

    document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [q, w] = btn.dataset.preset!.split(',').map(Number)
        qInput.value = String(q)
        wInput.value = String(w)
        document.querySelectorAll('[data-preset]').forEach((b) => b.classList.remove('active'))
        btn.classList.add('active')
        this.applyParams()
      })
    })

    qInput.addEventListener('change', () => this.applyParams())
    wInput.addEventListener('change', () => this.applyParams())

    btnPlay.addEventListener('click', () => {
      if (this.playing) {
        this.pause()
      } else {
        this.play()
      }
    })

    btnRebuild.addEventListener('click', () => this.rebuild())
  }

  private applyParams() {
    const qInput = document.getElementById('input-q') as HTMLInputElement
    const wInput = document.getElementById('input-w') as HTMLInputElement
    this.params = {
      q: Math.max(1, Number(qInput.value) || 1),
      w: Number(wInput.value) || 0,
    }
    document.getElementById('formula-display')!.textContent =
      `${this.params.q}·n + ${this.params.w}, непарне → парне: n/2`
    this.rebuild()
  }

  private pause() {
    this.playing = false
    this.timeline?.pause()
    const btn = document.getElementById('btn-play')!
    btn.textContent = '▶ Старт'
  }

  private play() {
    this.playing = true
    const btn = document.getElementById('btn-play')!
    btn.textContent = '⏸ Пауза'
    if (this.timeline) {
      this.timeline.play()
    } else {
      this.startPresentation()
    }
  }

  private clearStage() {
    this.timeline?.kill()
    this.timeline = null
    this.linesLayer.removeChildren()
    this.nodesLayer.removeChildren()
    this.activeLines.removeChildren()
    this.ranges = []
    this.oneNode = null
  }

  rebuild() {
    const wasPlaying = this.playing
    this.pause()
    this.clearStage()

    const h = this.app.screen.height
    const w = this.app.screen.width
    this.maxPower = maxPowerForViewport(
      w,
      h,
      PADDING_TOP,
      BOTTOM_ROW_HEIGHT,
      MIN_ROW_HEIGHT,
    )
    this.visibleStats = computeAllRangeStats(this.maxPower, this.params)
    this.globalStats = computeAllRangeStats(STATS_POWER_LIMIT, this.params)
    this.layoutBoard(w, h)
    this.renderStats(null)

    if (wasPlaying) this.play()
  }

  private makeText(content: string, size: number, color = 0xc8d8f0, bold = false): Text {
    return new Text({
      text: content,
      style: new TextStyle({
        fontFamily: 'Segoe UI, system-ui, sans-serif',
        fontSize: size,
        fill: color,
        fontWeight: bold ? '700' : '400',
      }),
    })
  }

  private layoutBoard(width: number, height: number) {
    const usableHeight = height - PADDING_TOP - BOTTOM_ROW_HEIGHT
    const rowHeight = Math.max(MIN_ROW_HEIGHT, usableHeight / this.maxPower)
    const bottomY = height - BOTTOM_ROW_HEIGHT / 2 - 12

    const oneColor = 0x9eb8d8
    const oneSize = 13
    const oneLabel = this.makeText('1', oneSize, oneColor)
    oneLabel.anchor.set(0.5)
    oneLabel.x = width / 2
    oneLabel.y = bottomY
    this.nodesLayer.addChild(oneLabel)
    this.oneNode = { n: 1, x: width / 2, y: bottomY, label: oneLabel, baseColor: oneColor, baseSize: oneSize }

    // Ranges from bottom (2–4) upward (4–8, 8–16, …)
    for (let i = 0; i < this.maxPower; i++) {
      const power = i + 1
      const nums = rangeNumbers(power)
      const y = bottomY - (i + 1) * rowHeight
      const count = nums.length
      const spacing = Math.min(28, (width - PADDING_X * 2) / Math.max(count, 1))
      const totalWidth = spacing * (count - 1)
      const startX = width / 2 - totalWidth / 2
      const fontSize = Math.max(8, Math.min(12, spacing * 0.55))

      const rowLabel = this.makeText(rangeLabel(power), Math.max(8, fontSize - 1), 0x5a7090)
      rowLabel.x = 8
      rowLabel.y = y - fontSize * 0.35
      this.nodesLayer.addChild(rowLabel)

      const nodes = new Map<number, NodeLayout>()

      nums.forEach((n, idx) => {
        const x = count === 1 ? width / 2 : startX + idx * spacing
        const baseColor = 0x8a9bb5
        const label = this.makeText(String(n), fontSize, baseColor)
        label.anchor.set(0.5)
        label.x = x
        label.y = y
        this.nodesLayer.addChild(label)
        nodes.set(n, { n, x, y, label, baseColor, baseSize: fontSize })
      })

      this.ranges.push({ power, y, rowHeight, label: rowLabel, nodes })
    }
  }

  private getNodePos(n: number, preferRangePower?: number): { x: number; y: number } | null {
    if (preferRangePower !== undefined) {
      const range = this.ranges.find((r) => r.power === preferRangePower)
      const node = range?.nodes.get(n)
      if (node) return { x: node.x, y: node.y }
    }
    for (const range of this.ranges) {
      const node = range.nodes.get(n)
      if (node) return { x: node.x, y: node.y }
    }
    if (this.oneNode?.n === n) return { x: this.oneNode.x, y: this.oneNode.y }
    return null
  }

  private drawConnection(
    from: number,
    to: number,
    rangePower: number,
    alpha: number,
    color: number,
  ) {
    const fromPos = this.getNodePos(from, rangePower)
    const toPos = this.getNodePos(to, rangePower)
    if (!fromPos || !toPos) return null

    const g = new Graphics()
    const arcRange = this.getSameRowArcRange(from, to, rangePower)

    if (arcRange) {
      const midX = (fromPos.x + toPos.x) / 2
      const sag = arcRange.rowHeight * 0.5 + 10
      g.moveTo(fromPos.x, fromPos.y)
      g.quadraticCurveTo(midX, fromPos.y + sag, toPos.x, toPos.y)
    } else {
      g.moveTo(fromPos.x, fromPos.y)
      g.lineTo(toPos.x, toPos.y)
    }

    g.stroke({ width: 1.2, color, alpha })
    this.activeLines.addChild(g)
    return g
  }

  /** Arc under the row when a chord would cross other numbers in the same range. */
  private getSameRowArcRange(from: number, to: number, rangePower: number): RangeLayout | null {
    const range = this.ranges.find((r) => r.power === rangePower)
    if (!range) return null

    const fromNode = range.nodes.get(from)
    const toNode = range.nodes.get(to)
    if (!fromNode || !toNode) return null
    if (Math.abs(fromNode.y - toNode.y) > 2) return null

    const minX = Math.min(fromNode.x, toNode.x)
    const maxX = Math.max(fromNode.x, toNode.x)
    if (maxX - minX < 4) return null

    for (const node of range.nodes.values()) {
      if (node.n === from || node.n === to) continue
      if (node.x > minX + 0.5 && node.x < maxX - 0.5) return range
    }

    return null
  }

  private setNodeStyle(layout: NodeLayout, state: NodeHighlight) {
    if (state === 'active') {
      layout.label.style.fill = COLOR_ACTIVE
      layout.label.style.fontWeight = '700'
      layout.label.style.fontSize = layout.baseSize + 1
    } else if (state === 'range') {
      layout.label.style.fill = COLOR_RANGE
      layout.label.style.fontWeight = '500'
      layout.label.style.fontSize = layout.baseSize
    } else {
      layout.label.style.fill = layout.baseColor
      layout.label.style.fontWeight = '400'
      layout.label.style.fontSize = layout.baseSize
    }
  }

  private applyRangeHighlights(rangePower: number, activeNumbers: ReadonlySet<number>) {
    if (this.oneNode) {
      this.setNodeStyle(this.oneNode, activeNumbers.has(1) ? 'active' : 'normal')
    }
    for (const range of this.ranges) {
      for (const node of range.nodes.values()) {
        if (range.power !== rangePower) {
          this.setNodeStyle(node, 'normal')
        } else if (activeNumbers.has(node.n)) {
          this.setNodeStyle(node, 'active')
        } else {
          this.setNodeStyle(node, 'range')
        }
      }
    }
  }

  private renderStats(activeStat: RangeStats | null) {
    const avg = averageRatio(this.globalStats)
    const el = document.getElementById('stats')!
    const formula = `${this.params.q}n+${this.params.w}`

    let html = `<div class="title">Статистика · ${formula}</div>`
    html += `<div>Діапазонів на екрані: <span class="highlight">${this.visibleStats.length}</span></div>`
    html += `<div>Середнє ratio (2–4 … ${rangeLabel(STATS_POWER_LIMIT)}): <span class="highlight">${avg.toFixed(4)}</span></div>`

    if (activeStat) {
      html += `<hr style="border:none;border-top:1px solid rgba(120,160,220,0.2);margin:8px 0">`
      html += `<div class="title">${activeStat.lo}–${activeStat.hi}</div>`
      html += `<div>Чисел: <span class="highlight">${activeStat.count}</span></div>`
      html += `<div>Конекшенів: <span class="highlight">${activeStat.connections}</span></div>`
      html += `<div>Ratio: <span class="highlight">${activeStat.ratio.toFixed(4)}</span></div>`
    } else {
      html += `<div class="dim" style="margin-top:6px">Натисніть ▶ для презентації (10 с/діапазон)</div>`
    }

    html += `<div class="dim" style="margin-top:8px">Очікування: 3n+1≈1.16 · 5n+1≈1.1 · 7n+1≈1.01 · n+1≈1.5</div>`
    el.innerHTML = html
  }

  private startPresentation() {
    this.activeLines.removeChildren()
    this.timeline = gsap.timeline({
      repeat: -1,
      onRepeat: () => {
        this.activeLines.removeChildren()
        this.resetHighlights()
      },
    })

    for (let ri = 0; ri < this.ranges.length; ri++) {
      const range = this.ranges[ri]
      const stat = this.visibleStats[ri]
      const nums = rangeNumbers(range.power)

      this.timeline.call(
        () => {
          this.activeLines.removeChildren()
          this.applyRangeHighlights(range.power, new Set())
          this.renderStats(stat)
          range.label.style.fill = 0x9ec5ff
        },
        undefined,
        ri === 0 ? 0 : '>',
      )

      const intro = 0.35
      const perNumber = (RANGE_DURATION - intro) / nums.length

      this.timeline.to({}, { duration: intro })

      for (const n of nums) {
        this.timeline.call(() => {
          const active = new Set<number>([n])
          const preds = getPredecessors(n, this.params)
          for (const pred of preds) active.add(pred)
          this.applyRangeHighlights(range.power, active)

          for (const pred of preds) {
            const line = this.drawConnection(pred, n, range.power, 0.85, 0x6eb6ff)
            if (line) {
              line.alpha = 0
              gsap.to(line, { alpha: 0.85, duration: 0.25 })
            }
          }
        })
        this.timeline.to({}, { duration: perNumber })
      }

      this.timeline.call(() => {
        range.label.style.fill = 0x5a7090
        this.resetHighlights()
      })
    }

    this.timeline.play()
  }

  private resetHighlights() {
    if (this.oneNode) this.setNodeStyle(this.oneNode, 'normal')
    for (const range of this.ranges) {
      range.label.style.fill = 0x5a7090
      for (const node of range.nodes.values()) {
        this.setNodeStyle(node, 'normal')
      }
    }
  }
}

const presentation = new CollatzPresentation()
presentation.init()
