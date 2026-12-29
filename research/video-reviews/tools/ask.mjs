// Looks things up in what the video study learned. Reads only. Used by /ar-ask.
//   find <words…> [--all]     best matching rules, video notes and gap answers (--all: more of each)
//   rule STOP-1 [STOP-2] [--ours]     whole rule + its open points; --ours adds how our strategy compares; --full cuts nothing
//   count <word or phrase>            in how many videos and rules it stands, for "he never says"
//   note <videoId> [words…]   a video's note, or only its sections with these words
//   videos [words…]           list of videos with upload date, newest first
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => (existsSync(join(DIR, f)) ? readFileSync(join(DIR, f), 'utf8') : '')
const list = (d) => (existsSync(join(DIR, d)) ? readdirSync(join(DIR, d)).filter((f) => f.endsWith('.md')) : [])
const [cmd, ...rest] = process.argv.slice(2)
const flags = rest.filter((a) => a.startsWith('--'))
const args = rest.filter((a) => !a.startsWith('--'))
const cut = (s, n) => (s.length > n ? `${s.slice(0, n)} …` : s)

// Words that mean the same in his videos and in a question.
const SAME = [
  ['breakeven', 'secure'], ['stop', 'stoploss', 'sl'], ['target', 'tp', 'profit'], ['trail', 'trailing'],
  ['long', 'buy'], ['short', 'sell'], ['imbalance', 'stack', 'stacked'], ['absorption', 'absorb', 'failure', 'failed'],
  ['flip', 'shift', 'turn'], ['sideways', 'chop', 'choppy', 'rotation', 'range', 'balanced'], ['trend', 'bias', 'direction'],
  ['add', 'adding', 'pyramid', 'scale'], ['size', 'contracts', 'quantity'], ['hours', 'session', 'open', 'time'],
  ['news', 'cpi', 'fomc', 'nfp'], ['valuearea', 'vah', 'val', 'value'], ['poc', 'control'], ['reward', 'rr', 'r'],
  ['continuation', 'breakout', 'momentum'], ['wall', 'strike', 'gamma', 'hvl'], ['touch', 'touched', 'tag', 'limit'], ['skip', 'avoid', 'pass'],
]
const STOP = new Set('a an and are as at be do does did for from he his him how i in is it me my not of on or our should that the their them then this to was we what when where which who why will with would you your if there about any can has have trade trades'.split(' '))
const stem = (w) => w.replace(/(ings?|ed|es|s)$/, (m, _g, i) => (i >= 3 ? '' : m))
const words = (s) =>
  s.toLowerCase().replace(/break[- ]?even/g, 'breakeven').replace(/stop[- ]loss/g, 'stoploss').replace(/value area/g, 'valuearea value area')
    .replace(/\]\([^)]*\)/g, ' ').match(/[a-z0-9]+(?:-\d+)*/g) ?? []
const query = (s) => {
  const own = [...new Set(words(s).filter((w) => !STOP.has(w)))]
  return own.map((w) => {
    const g = SAME.find((x) => x.some((y) => stem(y) === stem(w)))
    return { w: stem(w), alt: new Set((g ?? []).map(stem).filter((x) => x !== stem(w))) }
  })
}

const rules = () =>
  read('playbook.md').split(/^(?=### )/m).slice(1).map((t) => {
    const body = t.split(/^## /m)[0].trim()
    const [, id, title] = body.match(/^### (\S+)\s+(.*)/) ?? []
    return { kind: 'rule', id, title, body }
  }).filter((r) => /^[A-Z]+-\d+$/.test(r.id ?? ''))
const head = (t) => ({ title: t.match(/^# (.*)/m)?.[1] ?? '', date: t.match(/uploaded (\d{4}-\d\d-\d\d)/)?.[1] ?? '?' })
const notes = () =>
  list('notes').flatMap((f) => {
    const t = read(`notes/${f}`), h = head(t), id = f.slice(0, -3)
    return t.split(/^(?=#{1,3} )/m).filter((s) => s.trim() && !/^#+ (what was looked at|frames|looked at)/i.test(s)).map((s) => ({ kind: 'note', id, date: h.date, video: h.title, title: s.split('\n')[0].replace(/^#+ /, ''), body: s.trim() }))
  })
const gaps = () =>
  list('gaps').flatMap((f) => read(`gaps/${f}`).split('\n').filter((l) => /^\| [A-Z]+-\d+ \|/.test(l)).map((l) => {
    const c = l.split(/(?<!\\)\|/).map((x) => x.trim())
    return { kind: 'gap', id: c[1], title: c[2], from: c[3], body: c.slice(2, -1).join(' | ') }
  }))

function rank(docs, q) {
  const sets = docs.map((d) => {
    const m = new Map()
    for (const w of words(d.body)) m.set(stem(w), (m.get(stem(w)) ?? 0) + 1)
    return { d, m, n: [...m.values()].reduce((a, b) => a + b, 0), t: new Set(words(d.title ?? '').map(stem)) }
  })
  const avg = sets.reduce((a, s) => a + s.n, 0) / (sets.length || 1)
  const idf = (w) => { const k = sets.filter((s) => s.m.has(w)).length; return Math.log(1 + (sets.length - k + 0.5) / (k + 0.5)) }
  const terms = q.map((x) => ({ ...x, i: idf(x.w), a: [...x.alt].map((w) => [w, idf(w)]) }))
  const tf = (s, w) => { const f = s.m.get(w) ?? 0; return (f * 2.2) / (f + 1.2 * (0.25 + (0.75 * s.n) / avg)) }
  return sets.map((s) => {
    let v = 0
    for (const x of terms) {
      const own = x.i * (tf(s, x.w) + (s.t.has(x.w) ? 1.5 : 0))
      const alt = Math.max(0, ...x.a.map(([w, i]) => 0.4 * i * (tf(s, w) + (s.t.has(w) ? 1.5 : 0))))
      v += Math.max(own, alt)
    }
    return { ...s.d, v }
  }).filter((x) => x.v > 0).sort((a, b) => b.v - a.v)
}
const lines = (d, q, n) =>
  d.body.split('\n').slice(1).filter((l) => l.trim() && !/^- \*\*(Seen in|Decided)/.test(l))
    .map((l) => ({ l, k: q.filter((x) => words(l).some((w) => stem(w) === x.w || x.alt.has(stem(w)))).length }))
    .sort((a, b) => b.k - a.k).slice(0, n).map((x) => `    ${cut(x.l.trim(), 420)}`).join('\n')

if (cmd === 'find' && args.length) {
  const q = query(args.join(' ')), more = flags.includes('--all')
  if (!q.length) { console.log('Only common words: use the trading words of the question.'); process.exit(1) }
  const exact = q.map((x) => ({ ...x, alt: new Set() }))
  const none = exact.filter((x) => ![rules, notes, gaps].some((f) => rank(f(), [x]).length)).map((x) => x.w)
  if (none.length) console.log(`NOTE: in no rule, note or open point: ${none.join(', ')}`)
  if (![rules, notes, gaps].some((f) => rank(f(), q).length)) { console.log('Nothing found. Try his words, or check with: count <word>'); process.exit(0) }
  console.log('== RULES, best match first. Inside a rule the newest version stands first. Read a whole one with: rule <ID>')
  for (const r of rank(rules(), q).slice(0, more ? 16 : 8)) console.log(`${r.id}  ${r.title}\n${lines(r, q, 2)}`)
  console.log('\n== VIDEO NOTES (one video each; check the upload date)')
  for (const r of rank(notes(), q).slice(0, more ? 16 : 7)) console.log(`${r.id}  ${r.date}  ${cut(r.video, 70)} › ${cut(r.title, 110)}\n${lines(r, q, 1)}`)
  console.log('\n== OPEN POINTS LOOKED INTO ("video" = from his videos, "outside" = NOT his teaching, "not said" = he does not say, "not needed" = does not matter for using the rule)')
  for (const r of rank(gaps(), q).slice(0, more ? 12 : 5)) console.log(`${r.id}  [${r.from}]  ${cut(r.body, 420)}`)
} else if (cmd === 'rule' && args.length) {
  const all = rules()
  for (const id of args.map((a) => a.toUpperCase())) {
    const r = all.find((x) => x.id === id)
    if (!r) { console.log(`${id}: no such rule`); process.exitCode = 1; continue }
    console.log(r.body.split('\n').map((l) => (/^- \*\*Seen in/.test(l) && !flags.includes('--full') ? cut(l, 900) : l)).join('\n'))
    const g = gaps().filter((x) => x.id === id)
    if (g.length) console.log('\nOpen points looked into:\n' + g.map((x) => `- [${x.from}] ${flags.includes('--full') ? x.body : cut(x.body, 600)}`).join('\n'))
    if (flags.includes('--ours')) {
      const a = read('alignment.md').split('\n').filter((l) => l.startsWith(`| ${id} `))
      console.log('\nOUR strategy (not his teaching):\n' + (a.join('\n') || 'no row in alignment.md'))
      const f = read('findings.md').split('\n').filter((l) => /^\| F-\d+/.test(l) && new RegExp(`\\b${id}\\b`).test(l))
      if (f.length) console.log('\nListed differences:\n' + f.map((l) => cut(l, 1500)).join('\n'))
    }
    console.log('')
  }
} else if (cmd === 'count' && args.length) {
  const esc = args.join(' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`(?<![\\w])${esc}(?![\\w])`, 'i')
  const plain = (t) => t.replace(/\]\([^)]*\)/g, ']')
  const v = list('notes').map((f) => ({ id: f.slice(0, -3), t: read(`notes/${f}`) })), hit = v.filter((x) => re.test(plain(x.t)))
  const rs = rules().filter((x) => re.test(plain(x.body)))
  console.log(`"${args.join(' ')}": in the notes of ${hit.length} of ${v.length} videos, in ${rs.length} rules (the notes are summaries and may also use the word themselves)`)
  if (hit.length) console.log(hit.map((x) => ({ ...head(x.t), id: x.id })).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15).map((x) => `  ${x.date}  ${x.id}  ${cut(x.title, 80)}`).join('\n'))
  if (rs.length) console.log(`  rules: ${rs.slice(0, 30).map((x) => x.id).join(', ')}`)
} else if (cmd === 'note' && args.length) {
  const all = notes().filter((n) => n.id === args[0])
  if (!all.length) { console.log(`${args[0]}: no note for this video`); process.exit(1) }
  const q = query(args.slice(1).join(' '))
  console.log((q.length ? [all[0], ...rank(all.slice(1), q).slice(0, 5)] : all).map((x) => x.body).join('\n\n'))
} else if (cmd === 'videos') {
  const want = words(args.join(' ')).map(stem)
  const seen = notes().filter((n, i, a) => a.findIndex((x) => x.id === n.id) === i)
  for (const n of seen.filter((n) => want.every((w) => words(`${n.video} ${n.date}`).map(stem).includes(w))).sort((a, b) => b.date.localeCompare(a.date))) console.log(`${n.date}  ${n.id}  ${n.video}`)
} else {
  console.log('find <words…> [--all] | rule <ID…> [--ours] [--full] | count <word> | note <videoId> [words…] | videos [words…]')
  process.exit(1)
}
