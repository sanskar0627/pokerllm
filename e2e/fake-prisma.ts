import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs'

type Row = Record<string, unknown>
interface Field { name: string; type: string; list: boolean; optional: boolean; relation: boolean; def?: string; updatedAt: boolean }
interface Model { name: string; fields: Map<string, Field>; uniques: string[][] }
export type Db = Record<string, Row[]>

export const delegateName = (m: string) => m[0].toLowerCase() + m.slice(1)

export function parseSchema(src: string): Map<string, Model> {
  const clean = src.replace(/\/\/.*$/gm, '')
  const blocks = [...clean.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
  const names = new Set(blocks.map(b => b[1]))
  return new Map(blocks.map(([, name, body]) => {
    const m: Model = { name, fields: new Map(), uniques: [] }
    for (const line of body.split('\n').map(l => l.trim()).filter(Boolean)) {
      const multi = line.match(/^@@(?:unique|id)\(\[([^\]]+)\]/)
      if (multi) { m.uniques.push(multi[1].split(',').map(s => s.trim())); continue }
      const f = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/)
      if (!f || line.startsWith('@@')) continue
      const [, fname, type, list, opt, rest] = f
      m.fields.set(fname, {
        name: fname, type, list: !!list, optional: !!opt, relation: names.has(type),
        def: rest.match(/@default\((.*?\)?)\)(?:\s|$)/)?.[1], updatedAt: /@updatedAt/.test(rest),
      })
      if (/@id\b|@unique\b/.test(rest)) m.uniques.push([fname])
    }
    return [delegateName(name), m]
  }))
}

let seq = 0
export const newId = () => `c${Date.now().toString(36)}${(seq++).toString(36).padStart(4, '0')}${Math.random().toString(36).slice(2, 10)}`

function defaultFor(f: Field): unknown {
  const d = f.def
  if (d === undefined) return f.updatedAt ? new Date() : f.list ? [] : f.optional ? null : undefined
  if (/^(cuid|uuid|nanoid)/.test(d)) return newId()
  if (d.startsWith('now')) return new Date()
  return JSON.parse(d)
}

const plain = (v: unknown) => (v instanceof Date ? v.getTime() : v)
const eq = (a: unknown, b: unknown) => (a ?? null) === (b ?? null) || plain(a) === plain(b)
const err = (code: string, msg: string) => Object.assign(new Error(msg), { name: 'PrismaClientKnownRequestError', code })

function matchField(v: unknown, c: unknown): boolean {
  if (c === undefined) return true
  if (c === null || typeof c !== 'object' || c instanceof Date) return eq(v, c)
  const s = (x: unknown) => (o.mode === 'insensitive' ? String(x ?? '').toLowerCase() : String(x ?? ''))
  const o = c as Record<string, any>
  return Object.entries(o).every(([op, x]) => {
    if (x === undefined) return true
    switch (op) {
      case 'equals': return eq(v, x)
      case 'not': return x !== null && typeof x === 'object' && !(x instanceof Date) ? !matchField(v, x) : !eq(v, x)
      case 'in': return x.some((y: unknown) => eq(v, y))
      case 'notIn': return !x.some((y: unknown) => eq(v, y))
      case 'lt': return v != null && (plain(v) as number) < (plain(x) as number)
      case 'lte': return v != null && (plain(v) as number) <= (plain(x) as number)
      case 'gt': return v != null && (plain(v) as number) > (plain(x) as number)
      case 'gte': return v != null && (plain(v) as number) >= (plain(x) as number)
      case 'contains': return s(v).includes(s(x))
      case 'startsWith': return s(v).startsWith(s(x))
      case 'endsWith': return s(v).endsWith(s(x))
      case 'has': return (v as unknown[]).includes(x)
      case 'hasSome': return x.some((y: unknown) => (v as unknown[]).includes(y))
      case 'mode': return true
      default: throw new Error(`fake-prisma: filter "${op}" is not implemented`)
    }
  })
}

export function createFakePrisma(schemaPath: string, dbPath: string, latencyMs = 0) {
  const schema = parseSchema(readFileSync(schemaPath, 'utf8'))
  let db: Db = loadDb(schema, dbPath)
  let txQueue: Promise<unknown> = Promise.resolve()

  const persist = () => {
    writeFileSync(`${dbPath}.tmp`, JSON.stringify(db, null, 1))
    renameSync(`${dbPath}.tmp`, dbPath)
  }

  function lazy<T>(fn: () => T): PromiseLike<T> & { run: () => T } {
    let p: Promise<T> | undefined
    const start = () => (p ??= (async () => {
      if (latencyMs) await new Promise(r => setTimeout(r, latencyMs))
      return fn()
    })())
    return {
      run: fn,
      then: (a: any, b: any) => start().then(a, b),
      catch: (b: any) => start().catch(b),
      finally: (c: any) => start().finally(c),
      [Symbol.toStringTag]: 'PrismaPromise',
    } as any
  }

  function delegate(key: string, m: Model) {
    const rows = () => (db[key] ??= [])
    const known = (o: Row | undefined, where: string) => {
      for (const k of Object.keys(o ?? {})) if (!m.fields.has(k)) throw Object.assign(new Error(`Unknown argument \`${k}\` in ${key}.${where}`), { name: 'PrismaClientValidationError' })
    }
    const match = (r: Row, where: Row = {}): boolean => Object.entries(where).every(([k, c]) => {
      if (c === undefined) return true
      const list = Array.isArray(c) ? c : [c]
      if (k === 'AND') return list.every(w => match(r, w as Row))
      if (k === 'OR') return (c as Row[]).some(w => match(r, w))
      if (k === 'NOT') return !list.some(w => match(r, w as Row))
      const compound = m.uniques.find(u => u.length > 1 && u.join('_') === k)
      if (compound) return compound.every(f => eq(r[f], (c as Row)[f]))
      if (!m.fields.has(k)) known({ [k]: 1 }, 'where')
      return matchField(r[k], c)
    })
    const byUnique = (where: Row) => {
      const ok = m.uniques.some(u => (u.length === 1 ? where[u[0]] !== undefined : where[u.join('_')] !== undefined))
      if (!ok) throw Object.assign(new Error(`${key}: findUnique needs a unique field`), { name: 'PrismaClientValidationError' })
      return rows().find(r => match(r, where))
    }
    const checkUnique = (r: Row) => {
      for (const u of m.uniques) {
        if (u.some(f => r[f] == null)) continue
        if (rows().some(x => x !== r && u.every(f => eq(x[f], r[f])))) throw err('P2002', `Unique constraint failed on ${key}(${u.join(',')})`)
      }
    }
    const pick = (r: Row | undefined, a: any): any => {
      if (!r) return null
      const out = structuredClone(r)
      if (a?.select) return Object.fromEntries(Object.entries(a.select).filter(([, v]) => v).map(([k]) => [k, out[k]]))
      if (a?.include) throw new Error('fake-prisma: include is not implemented')
      return out
    }
    const build = (data: Row): Row => {
      known(data, 'create')
      const r: Row = {}
      for (const f of m.fields.values()) {
        if (f.relation) continue
        const v = data[f.name] === undefined ? defaultFor(f) : data[f.name]
        if (v === undefined) throw Object.assign(new Error(`Argument \`${f.name}\` is missing in ${key}.create`), { name: 'PrismaClientValidationError' })
        r[f.name] = structuredClone(v)
      }
      return r
    }
    const insert = (data: Row) => { const r = build(data); checkUnique(r); rows().push(r); return r }
    const apply = (r: Row, data: Row) => {
      known(data, 'update')
      const next = { ...r }
      for (const [k, v] of Object.entries(data)) {
        if (v === undefined) continue
        const o = v as any
        const isOp = v !== null && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v)
        if (!isOp) next[k] = structuredClone(v)
        else if ('increment' in o) next[k] = (r[k] as number) + o.increment
        else if ('decrement' in o) next[k] = (r[k] as number) - o.decrement
        else if ('set' in o) next[k] = o.set
        else if ('push' in o) next[k] = [...(r[k] as unknown[]), ...[o.push].flat()]
        else throw new Error(`fake-prisma: update op ${Object.keys(o)} is not implemented`)
      }
      for (const f of m.fields.values()) if (f.updatedAt && data[f.name] === undefined) next[f.name] = new Date()
      const before = { ...r }
      Object.assign(r, next)
      try { checkUnique(r) } catch (e) { Object.assign(r, before); throw e }
      return r
    }
    const query = (a: any = {}) => {
      let out = rows().filter(r => match(r, a.where))
      const order = [a.orderBy ?? []].flat().flatMap((o: Row) => Object.entries(o)) as [string, any][]
      if (order.length) out = [...out].sort((x, y) => {
        for (const [k, d] of order) {
          const [p, q] = [plain(x[k]) as any, plain(y[k]) as any]
          if (p !== q) return (p < q ? -1 : 1) * ((d.sort ?? d) === 'desc' ? -1 : 1)
        }
        return 0
      })
      if (a.distinct) { const seen = new Set(); out = out.filter(r => { const k = JSON.stringify([a.distinct].flat().map(f => r[f])); return !seen.has(k) && seen.add(k) }) }
      return out.slice(a.skip ?? 0, a.take === undefined ? undefined : (a.skip ?? 0) + a.take)
    }
    const removeUser = (gone: Row[]) => {
      if (key !== 'user') return
      const ids = new Set(gone.map(r => r.id))
      for (const [k, mm] of schema) if (mm.fields.has('userId')) db[k] = (db[k] ?? []).filter(r => !ids.has(r.userId))
    }
    const remove = (gone: Row[]) => { db[key] = rows().filter(r => !gone.includes(r)); removeUser(gone); persist() }
    const must = (r: Row | undefined) => { if (!r) throw err('P2025', `${key}: record not found`); return r }

    const ops: Record<string, (a?: any) => unknown> = {
      findMany: a => query(a).map(r => pick(r, a)),
      findFirst: a => pick(query(a)[0], a),
      findFirstOrThrow: a => pick(must(query(a)[0]), a),
      findUnique: a => pick(byUnique(a.where), a),
      findUniqueOrThrow: a => pick(must(byUnique(a.where)), a),
      count: a => query(a).length,
      create: a => { const r = insert(a.data); persist(); return pick(r, a) },
      createMany: a => {
        let count = 0
        for (const d of [a.data].flat()) {
          try { insert(d); count++ } catch (e) { if (!(a.skipDuplicates && (e as any).code === 'P2002')) throw e }
        }
        persist(); return { count }
      },
      update: a => { const r = apply(must(byUnique(a.where)), a.data); persist(); return pick(r, a) },
      updateMany: a => { const rs = query({ where: a.where }); rs.forEach(r => apply(r, a.data)); persist(); return { count: rs.length } },
      upsert: a => { const hit = byUnique(a.where); const r = hit ? apply(hit, a.update) : insert(a.create); persist(); return pick(r, a) },
      delete: a => { const r = must(byUnique(a.where)); const out = pick(r, a); remove([r]); return out },
      deleteMany: a => { const rs = query({ where: a?.where }); remove(rs); return { count: rs.length } },
      groupBy: a => {
        const by = [a.by].flat() as string[]
        const groups = new Map<string, Row[]>()
        for (const r of query({ where: a.where })) { const k = JSON.stringify(by.map(f => r[f])); groups.set(k, [...(groups.get(k) ?? []), r]) }
        let out = [...groups.values()].map(g => {
          const o: any = Object.fromEntries(by.map(f => [f, g[0][f]]))
          if (a._count) o._count = a._count === true ? g.length : Object.fromEntries(Object.keys(a._count).map(k => [k, k === '_all' ? g.length : g.filter(r => r[k] != null).length]))
          for (const agg of ['_sum', '_max', '_min']) if (a[agg]) o[agg] = Object.fromEntries(Object.keys(a[agg]).map(k => {
            const v = g.map(r => r[k] as number)
            return [k, agg === '_sum' ? v.reduce((x, y) => x + y, 0) : agg === '_max' ? Math.max(...v) : Math.min(...v)]
          }))
          return o
        })
        const [agg, spec] = Object.entries([a.orderBy ?? {}].flat()[0] ?? {})[0] ?? []
        if (agg?.startsWith('_')) { const [k, d] = Object.entries(spec as Row)[0]; out = out.sort((x, y) => (x[agg][k] - y[agg][k]) * (d === 'desc' ? -1 : 1)) }
        return a.take === undefined ? out : out.slice(a.skip ?? 0, (a.skip ?? 0) + a.take)
      },
    }
    return new Proxy({}, {
      get: (_t, op: string) => ops[op] ? (a?: unknown) => lazy(() => ops[op](a))
        : op === 'then' ? undefined : () => { throw new Error(`fake-prisma: ${key}.${op} is not implemented`) },
    })
  }

  const client: Record<string, unknown> = {
    $transaction(arg: unknown) {
      const work = async () => {
        const before = structuredClone(db)
        try {
          if (typeof arg === 'function') return await arg(client)
          if (latencyMs) await new Promise(r => setTimeout(r, latencyMs))
          return (arg as { run: () => unknown }[]).map(p => {
            if (typeof p?.run !== 'function') throw new Error('$transaction needs Prisma promises')
            return p.run()
          })
        } catch (e) { db = before; persist(); throw e }
      }
      const p = txQueue.then(work, work)
      txQueue = p.catch(() => {})
      return p
    },
    $connect: async () => {}, $disconnect: async () => {}, $on: () => {},
    $queryRaw: async () => [], $executeRaw: async () => 0, $queryRawUnsafe: async () => [], $executeRawUnsafe: async () => 0,
  }
  for (const [key, m] of schema) client[key] = delegate(key, m)
  return client
}

export function loadDb(schema: Map<string, Model>, path: string): Db {
  const raw: Db = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
  for (const [key, m] of schema) {
    raw[key] ??= []
    for (const r of raw[key]) for (const f of m.fields.values()) if (f.type === 'DateTime' && r[f.name] != null) r[f.name] = new Date(r[f.name] as string)
  }
  return raw
}
