import type { Socket } from 'bun'

export function startMiniRedis(port: number) {
  const data = new Map<string, { value: string; until: number }>()
  const live = (k: string) => {
    const e = data.get(k)
    if (e && e.until < Date.now()) { data.delete(k); return undefined }
    return e
  }
  const bulk = (s: string) => `$${Buffer.byteLength(s)}\r\n${s}\r\n`
  const list = (xs: string[]) => `*${xs.length}\r\n${xs.map(bulk).join('')}`
  const glob = (p: string) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`)

  function run([name, ...a]: string[]): string {
    switch (name.toLowerCase()) {
      case 'ping':    return '+PONG\r\n'
      case 'info':    return bulk('redis_version:7.0.0\r\nloading:0\r\n')
      case 'select': case 'auth': case 'client': return '+OK\r\n'
      case 'set': {
        const ex = a.findIndex(x => x.toLowerCase() === 'ex')
        data.set(a[0], { value: a[1], until: ex > 0 ? Date.now() + Number(a[ex + 1]) * 1000 : Infinity })
        return '+OK\r\n'
      }
      case 'setex':   data.set(a[0], { value: a[2], until: Date.now() + Number(a[1]) * 1000 }); return '+OK\r\n'
      case 'get':     { const e = live(a[0]); return e ? bulk(e.value) : '$-1\r\n' }
      case 'del':     return `:${a.filter(k => live(k) && data.delete(k)).length}\r\n`
      case 'exists':  return `:${a.filter(live).length}\r\n`
      case 'scan': {
        const m = a.findIndex(x => x.toLowerCase() === 'match')
        const re = glob(m > 0 ? a[m + 1] : '*')
        return `*2\r\n${bulk('0')}${list([...data.keys()].filter(k => live(k) && re.test(k)))}`
      }
      default:        return `-ERR unknown command '${name}' (e2e/mini-redis.ts)\r\n`
    }
  }

  function drain(s: Socket<{ buf: Buffer }>): void {
    while (true) {
      const { buf } = s.data
      let at = 0
      const line = () => { const e = buf.indexOf('\r\n', at); if (e < 0) return null; const t = buf.toString('utf8', at, e); at = e + 2; return t }
      const head = line()
      if (head === null) return
      const args: string[] = []
      for (let i = 0; i < Number(head.slice(1)); i++) {
        const size = line()
        const n = Number(size?.slice(1))
        if (size === null || buf.length < at + n + 2) return
        args.push(buf.toString('utf8', at, at + n)); at += n + 2
      }
      s.data.buf = buf.subarray(at)
      if (args.length) s.write(run(args))
    }
  }

  const server = Bun.listen<{ buf: Buffer }>({
    hostname: '127.0.0.1', port,
    socket: {
      open(s) { s.data = { buf: Buffer.alloc(0) } },
      data(s, chunk) { s.data.buf = Buffer.concat([s.data.buf, chunk]); drain(s) },
    },
  })
  return { stop: () => server.stop(true) }
}
