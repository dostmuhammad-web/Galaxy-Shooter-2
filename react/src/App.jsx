import { useEffect, useRef, useState, useCallback } from 'react'
import './App.css'

const W = 900
const H = 600
const PLAYER_W = 44
const PLAYER_H = 36

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const rand = (a, b) => Math.random() * (b - a) + a
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

function makeStars() {
  return Array.from({ length: 90 }, () => ({
    x: rand(0, W),
    y: rand(0, H),
    r: rand(0.5, 2.2),
    s: rand(0.3, 1.6),
    a: rand(0.3, 1),
  }))
}

function loadHighScore() {
  try { return Number(localStorage.getItem('cosmic_highscore') || 0) } catch { return 0 }
}
function saveHighScore(v) {
  try { localStorage.setItem('cosmic_highscore', String(v)) } catch {}
}

export default function App() {
  const canvasRef = useRef(null)
  const rafRef = useRef(0)
  const lastRef = useRef(0)
  const keysRef = useRef({})
  const mouseRef = useRef({ x: W / 2, y: H - 80, down: false, active: false, targetX: W / 2, targetY: H - 80, hasTarget: false })
  const audioRef = useRef(null)
  const [ui, setUi] = useState({
    status: 'menu', // menu | playing | paused | gameover
    score: 0,
    level: 1,
    lives: 3,
    bombs: 2,
    highScore: loadHighScore(),
    shield: 0,
    rapid: 0,
    firePower: 1,
    sound: true,
    autoFire: true,
    combo: 1,
    message: '',
  })
  const uiRef = useRef(ui)
  uiRef.current = ui

  const gameRef = useRef(null)

  const beep = useCallback((freq = 440, dur = 0.08, type = 'sine', vol = 0.06) => {
    if (!uiRef.current.sound) return
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      if (!audioRef.current) audioRef.current = new Ctx()
      const ctx = audioRef.current
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = type
      o.frequency.value = freq
      g.gain.value = vol
      o.connect(g)
      g.connect(ctx.destination)
      o.start()
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur)
      o.stop(ctx.currentTime + dur)
    } catch {}
  }, [])

  const resetGame = useCallback(() => {
    gameRef.current = {
      player: { x: W / 2, y: H - 70, vx: 0, vy: 0, w: PLAYER_W, h: PLAYER_H, cooldown: 0, invuln: 0 },
      bullets: [],
      enemies: [],
      particles: [],
      powerups: [],
      stars: makeStars(),
      score: 0,
      level: 1,
      lives: 3,
      bombs: 2,
      shield: 0,
      rapid: 0,
      firePower: 1,
      spawnTimer: 0,
      powerTimer: 6,
      combo: 1,
      comboTimer: 0,
      message: 'Koinotni himoya qil!',
      messageTimer: 2,
      shake: 0,
      time: 0,
    }
  }, [])

  const syncUi = useCallback((patch) => {
    setUi((prev) => {
      const next = { ...prev, ...patch }
      return next
    })
  }, [])

  const startGame = useCallback(() => {
    resetGame()
    setUi((prev) => ({
      ...prev,
      status: 'playing',
      score: 0,
      level: 1,
      lives: 3,
      bombs: 2,
      shield: 0,
      rapid: 0,
      firePower: 1,
      combo: 1,
      message: 'Koinotni himoya qil!',
    }))
    beep(660, 0.1, 'triangle', 0.08)
  }, [resetGame, beep])

  const togglePause = useCallback(() => {
    setUi((prev) => {
      if (prev.status === 'playing') return { ...prev, status: 'paused' }
      if (prev.status === 'paused') return { ...prev, status: 'playing' }
      return prev
    })
  }, [])

  const spawnExplosion = (g, x, y, color, count = 18, speed = 160) => {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2)
      const s = rand(speed * 0.2, speed)
      g.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: rand(0.3, 0.9), max: 0, r: rand(1.5, 3.5), color,
      })
      g.particles[g.particles.length - 1].max = g.particles[g.particles.length - 1].life
    }
  }

  const spawnEnemy = (g) => {
    const t = Math.random()
    const level = g.level
    let type = 'grunt'
    if (t > 0.82 && level >= 2) type = 'zigzag'
    if (t > 0.93 && level >= 3) type = 'tank'
    const base = {
      x: rand(30, W - 30),
      y: -30,
      w: 34,
      h: 28,
      hp: 1,
      maxHp: 1,
      vy: rand(60, 90) + level * 8,
      vx: rand(-30, 30),
      type,
      t: rand(0, Math.PI * 2),
      score: 10,
    }
    if (type === 'zigzag') { base.hp = 2; base.maxHp = 2; base.score = 20; base.w = 36; base.vy = 70 + level * 6 }
    if (type === 'tank') { base.hp = 4 + Math.floor(level / 2); base.maxHp = base.hp; base.score = 40; base.w = 46; base.h = 36; base.vy = 45 + level * 4 }
    g.enemies.push(base)
  }

  const spawnPowerup = (g, x, y) => {
    const types = ['shield', 'rapid', 'heal', 'bomb', 'weapon']
    const type = types[Math.floor(Math.random() * types.length)]
    g.powerups.push({ x, y, vy: 70, r: 14, type, t: 0 })
  }

  const useBomb = useCallback(() => {
    const g = gameRef.current
    if (!g || uiRef.current.status !== 'playing') return
    if (g.bombs <= 0) { beep(120, 0.08, 'square', 0.04); return }
    g.bombs -= 1
    let gained = 0
    g.enemies.forEach((e) => {
      gained += e.score
      spawnExplosion(g, e.x, e.y, '#ffcc66', 10, 220)
    })
    g.enemies = []
    g.bullets = g.bullets.filter((b) => b.vy < 0)
    g.score += gained
    g.shake = 10
    g.message = 'BOMBA! Maydon tozalandi'
    g.messageTimer = 1.4
    beep(90, 0.18, 'sawtooth', 0.09)
    beep(160, 0.12, 'square', 0.05)
    syncUi({ bombs: g.bombs, score: g.score, message: g.message })
  }, [beep, syncUi])

  useEffect(() => {
    resetGame()
  }, [resetGame])
  // Input handling (keyboard + mouse)
  useEffect(() => {
    const onKeyDown = (e) => {
      const k = e.key.toLowerCase()
      keysRef.current[k] = true
      if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k) || ['w','a','s','d'].includes(k)) e.preventDefault()
      if (k === 'p') { e.preventDefault(); togglePause() }
      if (k === 'enter' && (uiRef.current.status === 'menu' || uiRef.current.status === 'gameover')) { e.preventDefault(); startGame() }
      if (k === 'b') { e.preventDefault(); useBomb() }
      if (k === 'm') { e.preventDefault(); setUi((p) => ({ ...p, sound: !p.sound })) }
      if (k === 'f') { e.preventDefault(); setUi((p) => ({ ...p, autoFire: !p.autoFire })) }
    }
    const onKeyUp = (e) => { keysRef.current[e.key.toLowerCase()] = false }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp) }
  }, [startGame, togglePause, useBomb])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rectOf = () => canvas.getBoundingClientRect()
    const toPos = (e) => {
      const r = rectOf()
      const x = ((e.clientX - r.left) / r.width) * W
      const y = ((e.clientY - r.top) / r.height) * H
      return { x: clamp(x, 0, W), y: clamp(y, 0, H) }
    }
    const onMove = (e) => { const pos = toPos(e); mouseRef.current = { ...mouseRef.current, ...pos, active: true, targetX: pos.x, targetY: pos.y, hasTarget: true } }
    const onLeave = () => { mouseRef.current.active = false; mouseRef.current.down = false }
    const onDown = (e) => { const pos = toPos(e); mouseRef.current = { ...mouseRef.current, ...pos, down: true, active: true, targetX: pos.x, targetY: pos.y, hasTarget: true }; if (uiRef.current.status === 'menu') startGame() }
    const onUp = () => { mouseRef.current.down = false }
    canvas.addEventListener('mousemove', onMove)
    canvas.addEventListener('mouseleave', onLeave)
    canvas.addEventListener('mousedown', onDown)
    window.addEventListener('mouseup', onUp)
    return () => {
      canvas.removeEventListener('mousemove', onMove)
      canvas.removeEventListener('mouseleave', onLeave)
      canvas.removeEventListener('mousedown', onDown)
      window.removeEventListener('mouseup', onUp)
    }
  }, [startGame])

  // Main game loop
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')

    const shoot = (g) => {
      const p = g.player
      if (p.cooldown > 0) return
      const rapid = g.rapid > 0
      const power = g.firePower
      p.cooldown = Math.max(0.05, (rapid ? 0.1 : 0.2) - power * 0.008)
      const speedB = -560
      const mk = (dx, angle = 0, vy = speedB, dmg = 1) => ({ x: p.x + dx, y: p.y - 20, vx: Math.sin(angle) * 220, vy, r: 4, friendly: true, dmg })
      // Har qurol darajasida +10 ta o'q (keng fan)
      const count = 1 + power * 10
      const spread = 0.035
      const mid = (count - 1) / 2
      for (let i = 0; i < count; i++) {
        const off = i - mid
        const angle = off * spread
        const dx = off * 5
        g.bullets.push(mk(dx, angle, speedB + Math.abs(off) * -2))
      }
      // qo'shimcha yuqori qatlamlar ham kuchayadi
      const extraRows = Math.floor(power / 2)
      for (let row = 1; row <= extraRows; row++) {
        const rowCount = 5 + power * 2
        const rowMid = (rowCount - 1) / 2
        for (let i = 0; i < rowCount; i++) {
          const off = i - rowMid
          g.bullets.push(mk(off * 7, off * 0.04, speedB - row * 20))
        }
      }
      beep(700 + Math.min(power * 15, 250), 0.035, 'square', 0.02)
    }

    const damagePlayer = (g) => {
      const p = g.player
      if (p.invuln > 0) return
      if (g.shield > 0) {
        g.shield = 0; p.invuln = 1.2; g.shake = 8
        spawnExplosion(g, p.x, p.y, '#7df9ff', 16, 180)
        beep(180, 0.12, 'sawtooth', 0.05)
        syncUi({ shield: 0 })
        return
      }
      g.lives -= 1; p.invuln = 1.8; g.shake = 12
      spawnExplosion(g, p.x, p.y, '#ff7b7b', 26, 220)
      beep(110, 0.2, 'sawtooth', 0.08)
      if (g.lives <= 0) {
        const hs = Math.max(loadHighScore(), g.score)
        saveHighScore(hs)
        setUi((prev) => ({ ...prev, status: 'gameover', lives: 0, highScore: hs, score: g.score, level: g.level, bombs: g.bombs, shield: 0, rapid: 0, firePower: g.firePower, combo: 1, message: "O'yin tugadi!" }))
      } else {
        syncUi({ lives: g.lives })
      }
    }

    const update = (dt) => {
      const g = gameRef.current
      const st = uiRef.current
      if (!g) return
      for (const s of g.stars) { s.y += s.s * 22 * dt * (st.status === 'playing' ? 1.8 : 0.6); if (s.y > H + 5) { s.y = -5; s.x = rand(0, W) } }
      if (st.status !== 'playing') return
      g.time += dt
      g.messageTimer = Math.max(0, g.messageTimer - dt); if (g.messageTimer === 0) g.message = ''
      g.shake = Math.max(0, g.shake - dt * 18)
      g.comboTimer = Math.max(0, g.comboTimer - dt); if (g.comboTimer === 0 && g.combo > 1) { g.combo = 1; syncUi({ combo: 1 }) }
      g.shield = Math.max(0, g.shield - dt); g.rapid = Math.max(0, g.rapid - dt)
      const p = g.player; const keys = keysRef.current
      let ax = 0, ay = 0
      if (keys['arrowleft'] || keys['a']) ax -= 1
      if (keys['arrowright'] || keys['d']) ax += 1
      if (keys['arrowup'] || keys['w']) ay -= 1
      if (keys['arrowdown'] || keys['s']) ay += 1
      const speed = 320
      if (ax !== 0 || ay !== 0) {
        const len = Math.hypot(ax, ay) || 1
        p.x += (ax / len) * speed * dt
        p.y += (ay / len) * speed * dt
        mouseRef.current.targetX = p.x
        mouseRef.current.targetY = p.y
        mouseRef.current.hasTarget = false
      } else if (mouseRef.current.hasTarget) {
        const dx = mouseRef.current.targetX - p.x
        const dy = mouseRef.current.targetY - p.y
        const d = Math.hypot(dx, dy)
        if (d > 2) {
          const step = Math.min(d, speed * dt)
          p.x += (dx / d) * step
          p.y += (dy / d) * step
        } else {
          p.x = mouseRef.current.targetX
          p.y = mouseRef.current.targetY
          mouseRef.current.hasTarget = false
        }
      }
      p.x = clamp(p.x, 26, W - 26); p.y = clamp(p.y, H * 0.45, H - 30)
      p.cooldown = Math.max(0, p.cooldown - dt); p.invuln = Math.max(0, p.invuln - dt)
      const wantsShoot = keys[' '] || keys['space'] || mouseRef.current.down || st.autoFire || (!ax && !ay && !mouseRef.current.hasTarget)
      if (wantsShoot) shoot(g)
      g.spawnTimer -= dt
      const spawnRate = Math.max(0.35, 1.05 - g.level * 0.08)
      if (g.spawnTimer <= 0) { spawnEnemy(g); if (g.level >= 4 && Math.random() < 0.25) spawnEnemy(g); g.spawnTimer = spawnRate }
      g.powerTimer -= dt
      if (g.powerTimer <= 0) { g.powerups.push({ x: rand(40, W - 40), y: -20, vy: 75, r: 14, type: ['shield','rapid','heal','bomb','weapon','weapon'][Math.floor(Math.random()*6)], t: 0 }); g.powerTimer = rand(8, 13) }
      for (const b of g.bullets) { b.x += (b.vx || 0) * dt; b.y += b.vy * dt }
      g.bullets = g.bullets.filter((b) => b.y > -40 && b.y < H + 40 && b.x > -40 && b.x < W + 40)
      for (const e of g.enemies) { e.t += dt; if (e.type === 'zigzag') e.x += Math.sin(e.t * 4) * 120 * dt; else e.x += (e.vx || 0) * dt * 0.3; e.y += e.vy * dt; e.x = clamp(e.x, 24, W - 24) }
      for (const e of g.enemies) { if (e.y > H + 40) { e.dead = true; g.combo = 1; g.comboTimer = 0 } }
      for (const pu of g.powerups) { pu.y += pu.vy * dt; pu.t += dt }
      g.powerups = g.powerups.filter((pu) => pu.y < H + 40 && !pu.dead)
      for (const b of g.bullets) {
        if (!b.friendly || b.dead) continue
        for (const e of g.enemies) {
          if (e.dead) continue
          if (Math.abs(b.x - e.x) < e.w * 0.5 && Math.abs(b.y - e.y) < e.h * 0.5) {
            b.dead = true; e.hp -= b.dmg; spawnExplosion(g, b.x, b.y, '#9be7ff', 4, 90)
            if (e.hp <= 0) {
              e.dead = true; g.comboTimer = 2.2; g.combo = Math.min(8, g.combo + 0.25)
              g.score += Math.floor(e.score * g.combo)
              spawnExplosion(g, e.x, e.y, e.type === 'tank' ? '#ffcf7d' : '#ff8fb1', e.type === 'tank' ? 26 : 16, 200)
              beep(260 + Math.random() * 120, 0.06, 'triangle', 0.04)
              if (Math.random() < 0.22) spawnPowerup(g, e.x, e.y)
            }
            break
          }
        }
      }
      for (const e of g.enemies) { if (e.dead) continue; if (dist({x:e.x,y:e.y},{x:p.x,y:p.y}) < (e.w * 0.45 + 18)) { e.dead = true; spawnExplosion(g,e.x,e.y,'#ffae6b',18,180); damagePlayer(g) } }
      for (const pu of g.powerups) {
        if (pu.dead) continue
        if (dist(pu, p) < pu.r + 20) {
          pu.dead = true
          if (pu.type === 'shield') { g.shield = 10; g.message = 'Qalqon faollashdi!'; beep(520, 0.12, 'sine', 0.06) }
          if (pu.type === 'rapid') { g.rapid = 8; g.message = 'Tez otish!'; beep(740, 0.1, 'triangle', 0.06) }
          if (pu.type === 'heal') { g.lives = Math.min(5, g.lives + 1); g.message = '+1 Jon'; beep(660, 0.12, 'sine', 0.06) }
          if (pu.type === 'bomb') { g.bombs = Math.min(5, g.bombs + 1); g.message = '+1 Bomba'; beep(300, 0.12, 'square', 0.05) }
          if (pu.type === 'weapon') { g.firePower += 1; g.message = `Qurol kuchi: Lv.${g.firePower} (+o'qlar!)`; beep(520, 0.07, 'triangle', 0.06); setTimeout(() => beep(760, 0.07, 'triangle', 0.05), 50); setTimeout(() => beep(980, 0.09, 'triangle', 0.05), 100) }
          g.messageTimer = 1.6; spawnExplosion(g, pu.x, pu.y, '#8fffd0', 12, 120)
        }
      }
      g.bullets = g.bullets.filter((b) => !b.dead)
      g.enemies = g.enemies.filter((e) => !e.dead)
      const newLevel = 1 + Math.floor(g.score / 250)
      if (newLevel !== g.level) { g.level = newLevel; g.message = 'Daraja ' + g.level + '!'; g.messageTimer = 1.8; g.shake = 6; beep(520,0.08,'triangle',0.05); setTimeout(()=>beep(780,0.1,'triangle',0.05),60) }
      const hs = Math.max(uiRef.current.highScore, g.score)
      if (g.score !== uiRef.current.score || g.level !== uiRef.current.level || g.lives !== uiRef.current.lives || g.bombs !== uiRef.current.bombs || Math.ceil(g.shield) !== uiRef.current.shield || Math.ceil(g.rapid) !== uiRef.current.rapid || g.firePower !== uiRef.current.firePower || g.message !== uiRef.current.message || hs !== uiRef.current.highScore || g.combo !== uiRef.current.combo) {
        syncUi({ score: g.score, level: g.level, lives: g.lives, bombs: g.bombs, shield: Math.ceil(g.shield), rapid: Math.ceil(g.rapid), firePower: g.firePower, message: g.message, highScore: hs, combo: Number(g.combo.toFixed(2)) })
      }
    }

    const draw = () => {
      const g = gameRef.current
      if (!g) return
      const p = g.player
      ctx.save()
      ctx.clearRect(0, 0, W, H)
      if (g.shake > 0) ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake)
      const grad = ctx.createLinearGradient(0, 0, 0, H)
      grad.addColorStop(0, '#050816'); grad.addColorStop(0.5, '#0a1030'); grad.addColorStop(1, '#120b24')
      ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H)
      for (const s of g.stars) { ctx.globalAlpha = s.a; ctx.fillStyle = '#d7f3ff'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill() }
      ctx.globalAlpha = 1
      const glow = ctx.createRadialGradient(W*0.75, H*0.25, 20, W*0.75, H*0.25, 260)
      glow.addColorStop(0, 'rgba(255,90,180,0.18)'); glow.addColorStop(1, 'rgba(255,90,180,0)'); ctx.fillStyle = glow; ctx.fillRect(0,0,W,H)
      const glow2 = ctx.createRadialGradient(W*0.2, H*0.7, 20, W*0.2, H*0.7, 240)
      glow2.addColorStop(0, 'rgba(80,180,255,0.16)'); glow2.addColorStop(1, 'rgba(80,180,255,0)'); ctx.fillStyle = glow2; ctx.fillRect(0,0,W,H)

      for (const pu of g.powerups) {
        const bob = Math.sin(pu.t * 4) * 3
        ctx.save(); ctx.translate(pu.x, pu.y + bob)
        const colors = { shield: '#6ef3ff', rapid: '#ffd166', heal: '#7CFF9B', bomb: '#ff8fa3', weapon: '#ff9f43' }
        const labels = { shield: 'S', rapid: 'R', heal: '+', bomb: 'B', weapon: 'W' }
        ctx.shadowColor = colors[pu.type]; ctx.shadowBlur = 18
        ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.strokeStyle = colors[pu.type]; ctx.lineWidth = 2
        ctx.beginPath(); ctx.arc(0, 0, pu.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.shadowBlur = 0; ctx.fillStyle = colors[pu.type]; ctx.font = 'bold 16px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillText(labels[pu.type], 0, 1); ctx.restore()
      }

      for (const b of g.bullets) {
        ctx.save(); ctx.shadowColor = '#8be9ff'; ctx.shadowBlur = 12
        const gradB = ctx.createLinearGradient(b.x, b.y - 10, b.x, b.y + 10)
        gradB.addColorStop(0, '#ffffff'); gradB.addColorStop(1, '#55d6ff')
        ctx.fillStyle = gradB; ctx.beginPath(); ctx.roundRect(b.x - 3, b.y - 10, 6, 20, 3); ctx.fill(); ctx.restore()
      }

      for (const e of g.enemies) {
        ctx.save(); ctx.translate(e.x, e.y)
        const color = e.type === 'tank' ? '#ffb86b' : e.type === 'zigzag' ? '#c792ff' : '#ff6b9a'
        ctx.shadowColor = color; ctx.shadowBlur = 14; ctx.fillStyle = color
        ctx.beginPath()
        if (e.type === 'tank') { ctx.moveTo(0,-e.h/2); ctx.lineTo(e.w/2,-e.h/6); ctx.lineTo(e.w/2-6,e.h/2); ctx.lineTo(-e.w/2+6,e.h/2); ctx.lineTo(-e.w/2,-e.h/6) }
        else if (e.type === 'zigzag') { ctx.moveTo(0,-e.h/2); ctx.lineTo(e.w/2,0); ctx.lineTo(0,e.h/2); ctx.lineTo(-e.w/2,0) }
        else { ctx.moveTo(0,-e.h/2); ctx.lineTo(e.w/2,e.h/3); ctx.lineTo(0,e.h/2); ctx.lineTo(-e.w/2,e.h/3) }
        ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.ellipse(0, -2, e.w*0.16, e.h*0.2, 0, 0, Math.PI*2); ctx.fill()
        if (e.maxHp > 1) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(-e.w/2, -e.h/2 - 10, e.w, 5); ctx.fillStyle = '#7CFF9B'; ctx.fillRect(-e.w/2, -e.h/2 - 10, e.w * (e.hp / e.maxHp), 5) }
        ctx.restore()
      }

      // player
      ctx.save(); ctx.translate(p.x, p.y)
      const blink = p.invuln > 0 && Math.floor(p.invuln * 18) % 2 === 0
      if (!blink) {
        ctx.shadowColor = '#ffb36b'; ctx.shadowBlur = 18; ctx.fillStyle = '#ffb36b'
        ctx.beginPath(); ctx.moveTo(-6,18); ctx.lineTo(0,30 + Math.random()*8); ctx.lineTo(6,18); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0
        ctx.shadowColor = '#6ee7ff'; ctx.shadowBlur = 16
        const shipGrad = ctx.createLinearGradient(0, -24, 0, 24); shipGrad.addColorStop(0, '#dff9ff'); shipGrad.addColorStop(1, '#4ecbff')
        ctx.fillStyle = shipGrad; ctx.beginPath(); ctx.moveTo(0,-24); ctx.lineTo(18,10); ctx.lineTo(10,18); ctx.lineTo(0,12); ctx.lineTo(-10,18); ctx.lineTo(-18,10); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0
        ctx.fillStyle = '#1a2a4a'; ctx.beginPath(); ctx.ellipse(0,-2,5,8,0,0,Math.PI*2); ctx.fill()
        ctx.fillStyle = '#9be7ff'; ctx.beginPath(); ctx.ellipse(-1,-4,2,3,0,0,Math.PI*2); ctx.fill()
      }
      if (g.shield > 0) {
        ctx.strokeStyle = 'rgba(110,243,255,0.9)'; ctx.lineWidth = 3; ctx.shadowColor = '#6ef3ff'; ctx.shadowBlur = 18
        ctx.beginPath(); ctx.arc(0, 2, 30 + Math.sin(g.time * 6) * 2, 0, Math.PI * 2); ctx.stroke(); ctx.shadowBlur = 0
        ctx.fillStyle = 'rgba(110,243,255,0.08)'; ctx.fill()
      }
      ctx.restore()

      for (const part of g.particles) { ctx.globalAlpha = Math.max(0, part.life / part.max); ctx.fillStyle = part.color; ctx.beginPath(); ctx.arc(part.x, part.y, part.r, 0, Math.PI * 2); ctx.fill() }
      ctx.globalAlpha = 1

      // HUD
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(0, 0, W, 44)
      ctx.fillStyle = '#dff6ff'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'left'
      ctx.fillText(`Ball: ${g.score}`, 14, 27); ctx.fillText(`Daraja: ${g.level}`, 140, 27)
      ctx.fillText(`Jon: ${'❤'.repeat(Math.max(0,g.lives))}${'♡'.repeat(Math.max(0,5-g.lives))}`, 260, 27)
      ctx.textAlign = 'right'; ctx.fillStyle = '#ffd166'; ctx.fillText(`Combo x${g.combo.toFixed(2)}`, W - 14, 27)

      if (g.message && g.messageTimer > 0) {
        ctx.globalAlpha = Math.min(1, g.messageTimer); ctx.fillStyle = '#ffffff'; ctx.font = 'bold 24px system-ui'; ctx.textAlign = 'center'
        ctx.fillText(g.message, W / 2, 86); ctx.globalAlpha = 1
      }

      const st = uiRef.current
      if (st.status !== 'playing') {
        ctx.fillStyle = 'rgba(5,8,20,0.55)'; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'center'
        if (st.status === 'menu') {
          ctx.fillStyle = '#8be9ff'; ctx.font = 'bold 52px system-ui'; ctx.fillText('COSMIC DEFENDER', W / 2, H / 2 - 60)
          ctx.fillStyle = '#eaf7ff'; ctx.font = '20px system-ui'; ctx.fillText('Koinotni bosqinchilardan himoya qil!', W / 2, H / 2 - 18)
          ctx.fillStyle = '#ffd166'; ctx.font = 'bold 22px system-ui'; ctx.fillText('Boshlash uchun ENTER yoki ekranga bosing', W / 2, H / 2 + 36)
          ctx.fillStyle = '#b9d7ea'; ctx.font = '16px system-ui'; ctx.fillText('Harakat: WASD / Strelkalar   Otish: SPACE / Sichqoncha   Bomba: B   Pauza: P', W / 2, H / 2 + 86)
        } else if (st.status === 'paused') {
          ctx.fillStyle = '#ffd166'; ctx.font = 'bold 54px system-ui'; ctx.fillText('PAUZA', W / 2, H / 2 - 10)
          ctx.fillStyle = '#eaf7ff'; ctx.font = '20px system-ui'; ctx.fillText('Davom etish uchun P bosing', W / 2, H / 2 + 34)
        } else if (st.status === 'gameover') {
          ctx.fillStyle = '#ff7b9c'; ctx.font = 'bold 54px system-ui'; ctx.fillText("O'YIN TUGADI", W / 2, H / 2 - 50)
          ctx.fillStyle = '#ffffff'; ctx.font = '24px system-ui'; ctx.fillText(`Ball: ${g.score}   |   Rekord: ${Math.max(st.highScore, g.score)}`, W / 2, H / 2 + 2)
          ctx.fillStyle = '#ffd166'; ctx.font = 'bold 22px system-ui'; ctx.fillText('Qayta boshlash: ENTER', W / 2, H / 2 + 52)
        }
      }
      ctx.restore()
    }

    const loop = (ts) => {
      const dt = Math.min(0.033, (ts - (lastRef.current || ts)) / 1000)
      lastRef.current = ts
      update(dt)
      const g = gameRef.current
      if (g) {
        for (const part of g.particles) { part.x += part.vx * dt; part.y += part.vy * dt; part.vx *= 0.96; part.vy *= 0.96; part.life -= dt }
        g.particles = g.particles.filter((p) => p.life > 0)
      }
      draw()
      rafRef.current = requestAnimationFrame(loop)
    }

    rafRef.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafRef.current)
  }, [beep, syncUi])

  const onBombClick = () => useBomb()
  const onStartClick = () => startGame()
  const onPauseClick = () => togglePause()
  const onResetClick = () => {
    resetGame()
    setUi((p) => ({ ...p, status: 'menu', score: 0, level: 1, lives: 3, bombs: 2, shield: 0, rapid: 0, firePower: 1, combo: 1, message: '' }))
  }

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <p className="eyebrow">REACT ARCADE</p>
          <h1>Cosmic Defender</h1>
          <p className="sub">Kosmik kemangizni boshqaring, dushmanlarni yo'q qiling va rekord o'rnating.</p>
        </div>
        <div className="top-actions">
          <button className={`pill ${ui.sound ? 'on' : ''}`} onClick={() => setUi(p=>({...p, sound: !p.sound}))} title="Ovoz (M)">{ui.sound ? '🔊 Ovoz: Yoqiq' : '🔇 Ovoz: O\'chiq'}</button>
          <button className={`pill ${ui.autoFire ? 'on' : ''}`} onClick={() => setUi(p=>({...p, autoFire: !p.autoFire}))} title="Avto-otish (F)">{ui.autoFire ? '⚡ Avto-otish: ON' : '⚡ Avto-otish: OFF'}</button>
        </div>
      </header>

      <div className="layout">
        <div className="game-card">
          <div className="hud">
            <div className="stat"><span className="label">Ball</span><span className="value">{ui.score}</span></div>
            <div className="stat"><span className="label">Rekord</span><span className="value gold">{ui.highScore}</span></div>
            <div className="stat"><span className="label">Daraja</span><span className="value">{ui.level}</span></div>
            <div className="stat"><span className="label">Jon</span><span className="value hearts">{'❤'.repeat(Math.max(0,ui.lives))}{'♡'.repeat(Math.max(0,5-ui.lives))}</span></div>
            <div className="stat"><span className="label">Qurol</span><span className="value gold">Lv.{ui.firePower}</span></div>
            <div className="stat"><span className="label">Combo</span><span className="value cyan">x{Number(ui.combo).toFixed(2)}</span></div>
          </div>

          <div className="canvas-wrap">
            <canvas ref={canvasRef} width={W} height={H} className="game-canvas" />
          </div>

          <div className="controls">
            {ui.status === 'menu' && <button className="btn primary" onClick={onStartClick}>▶ Boshlash</button>}
            {ui.status === 'playing' && <button className="btn" onClick={onPauseClick}>⏸ Pauza (P)</button>}
            {ui.status === 'paused' && <button className="btn primary" onClick={onPauseClick}>▶ Davom etish</button>}
            {ui.status === 'gameover' && <button className="btn primary" onClick={onStartClick}>↻ Qayta o'ynash</button>}
            <button className="btn danger" onClick={onBombClick} disabled={ui.status !== 'playing' || ui.bombs <= 0}>💣 Bomba (B)</button>
            <button className="btn ghost" onClick={onResetClick}>⟲ Menyu</button>
          </div>
        </div>

        <aside className="side">
          <div className="panel">
            <h3>Boshqaruv</h3>
            <ul className="keys">
              <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> <span>Harakat</span></li>
              <li><kbd>Space</kbd> yoki <kbd>Sichqoncha</kbd> <span>Otish</span></li>
              <li><kbd>B</kbd> <span>Bomba (hammasini yo'q qiladi)</span></li>
              <li><kbd>P</kbd> <span>Pauza</span></li>
              <li><kbd>M</kbd> <span>Ovoz on/off</span></li>
              <li><kbd>F</kbd> <span>Avto-otish</span></li>
              <li><kbd>Enter</kbd> <span>Boshlash / qayta boshlash</span></li>
            </ul>
          </div>

          <div className="panel">
            <h3>Power-uplar</h3>
            <ul className="powers">
              <li><span className="dot s">S</span> Qalqon — 10 soniya himoya</li>
              <li><span className="dot r">R</span> Tez otish — 8 soniya</li>
              <li><span className="dot h">+</span> Jon — +1 hayot</li>
              <li><span className="dot b">B</span> Bomba — +1 bomba</li>
              <li><span className="dot w">W</span> Qurol — har olganingizda o'qlar ko'payadi (cheksiz)</li>
            </ul>
          </div>

          <div className="panel status-panel">
            <h3>Holat</h3>
            <div className="status-row"><span>Qurol darajasi</span><span className="active">Lv.{ui.firePower}</span></div>
            <div className="status-row"><span>Qalqon</span><span className={ui.shield>0?'active':'muted'}>{ui.shield>0 ? ui.shield + 's' : '—'}</span></div>
            <div className="status-row"><span>Tez otish</span><span className={ui.rapid>0?'active':'muted'}>{ui.rapid>0 ? ui.rapid + 's' : '—'}</span></div>
            <div className="status-row"><span>Holat</span><span className="muted">{ui.status === 'playing' ? 'O\'yin ketmoqda' : ui.status === 'paused' ? 'Pauzada' : ui.status === 'gameover' ? 'Tugadi' : 'Menyu'}</span></div>
            {ui.message && <div className="message">{ui.message}</div>}
          </div>

          <div className="panel tip">
            <h3>Maslahat</h3>
            <p>Dushmanlarni ketma-ket yo'q qilsangiz <strong>combo</strong> oshadi va ball ko'payadi. Bombani qiyin paytda saqlang!</p>
          </div>
        </aside>
      </div>

      <footer className="footer">
        <span>Cosmic Defender</span>
        <span>React + Canvas bilan yaratilgan</span>
        <span>10+ funksiya: harakat, otish, dushmanlar, to'qnashuv, ball/rekord, darajalar, power-up, bomba, pauza, ovoz</span>
      </footer>
    </div>
  )
}
