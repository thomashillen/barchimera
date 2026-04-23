import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const PORT = parseInt(process.env.PORT ?? '8080', 10)
const CLIENT_DIR = join(__dirname, 'dist', 'client')

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
}

// Dynamically import the SSR handler built by TanStack Start
const { default: handler } = await import('./dist/server/index.js')

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)

  // Attempt to serve static assets from dist/client
  const staticPath = join(CLIENT_DIR, url.pathname)
  if (existsSync(staticPath) && !staticPath.endsWith('/')) {
    try {
      const data = await readFile(staticPath)
      const ext = extname(staticPath).toLowerCase()
      const contentType = MIME_TYPES[ext] ?? 'application/octet-stream'
      // Immutable cache for hashed assets, short cache for everything else
      const isHashed = /\.[a-f0-9]{8,}\.[a-z]+$/.test(staticPath)
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': isHashed
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600',
      })
      res.end(data)
      return
    } catch {
      // Fall through to SSR handler
    }
  }

  // Build a Web API Request and pass it to the TanStack Start handler
  const headers = {}
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const key = req.rawHeaders[i].toLowerCase()
    const val = req.rawHeaders[i + 1]
    if (headers[key]) {
      headers[key] = `${headers[key]}, ${val}`
    } else {
      headers[key] = val
    }
  }

  const chunks = []
  for await (const chunk of req) {
    chunks.push(chunk)
  }
  const body =
    req.method !== 'GET' && req.method !== 'HEAD' && chunks.length > 0
      ? Buffer.concat(chunks)
      : undefined

  const request = new Request(url.toString(), {
    method: req.method,
    headers,
    body,
    // @ts-ignore — Node 18+ fetch duplex requirement
    duplex: 'half',
  })

  try {
    const response = await handler(request)

    const resHeaders = {}
    response.headers.forEach((value, key) => {
      resHeaders[key] = value
    })

    res.writeHead(response.status, resHeaders)

    if (response.body) {
      const reader = response.body.getReader()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        res.write(value)
      }
    }

    res.end()
  } catch (err) {
    console.error('SSR error:', err)
    res.writeHead(500, { 'Content-Type': 'text/plain' })
    res.end('Internal Server Error')
  }
})

server.listen(PORT, () => {
  console.log(`Server listening on http://0.0.0.0:${PORT}`)
})
