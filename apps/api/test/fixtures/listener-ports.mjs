import { createServer } from "node:net"
import { once } from "node:events"

/** Reserve distinct loopback ports without assuming a developer's stack is absent. */
export async function listenerPorts(count = 2) {
  const servers = []
  try {
    for (let index = 0; index < count; index++) {
      const server = createServer()
      servers.push(server)
      server.listen(0, "127.0.0.1")
      await once(server, "listening")
    }
    return servers.map((server) => server.address().port)
  } finally {
    await Promise.all(
      servers.map((server) => new Promise((resolve) => server.close(resolve)))
    )
  }
}
