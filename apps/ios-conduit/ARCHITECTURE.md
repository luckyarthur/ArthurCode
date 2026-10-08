# Shadowrocket's architecture, and how Conduit mirrors it

Shadowrocket is a *rule-based proxy utility client*. Nothing about it is one
program: it is a small UI app, a separate always-on network process, and a
shared configuration store that the two agree on. Everything below is the
publicly observable design — the shape any iOS client of this kind is forced
into by `NetworkExtension` — followed by what Conduit implements.

## 1. The two-process split

iOS will not let an app read the device's packets. The only route is a
**Network Extension** — a second binary, in its own process, launched by the
system daemon (`nesessionmanager`), not by the app.

```
┌──────────────────────────┐        ┌────────────────────────────────┐
│  Container app (SwiftUI) │        │  PacketTunnelProvider (ext.)   │
│  • server list / editor  │        │  • owns the utun interface     │
│  • rule editor           │        │  • TCP/IP stack                │
│  • subscriptions         │        │  • rule matching per flow      │
│  • stats & log viewer    │        │  • protocol outbounds          │
│  • VPN on/off switch     │        │  • DNS                         │
└───────────┬──────────────┘        └───────────────┬────────────────┘
            │                                       │
            │  NETunnelProviderManager (install,    │
            │  start, stop, status)                 │
            ├───────────────────────────────────────┤
            │  sendProviderMessage (stats, log,     │
            │  "switch to node X") — request/reply  │
            └───────────────────┬───────────────────┘
                                │
                    ┌───────────▼────────────┐
                    │  App Group container   │
                    │  profile.json, rules,  │
                    │  subscriptions, geoip  │
                    └────────────────────────┘
```

Consequences that drive every other design decision:

- **The extension cannot ask the UI for anything.** It must be able to boot from
  the shared container alone. So configuration is a serialisable document, not
  live objects.
- **The extension is memory-capped** (historically ~15 MB, now ~50 MB for packet
  tunnels). This is why real clients keep buffers small, stream rather than
  accumulate, and store rule sets as compact structures instead of arrays of
  strings.
- **IPC is a byte-blob request/response**, `sendProviderMessage`, so stats and
  log tailing are polled, not pushed.

## 2. Inside the tunnel process

```
utun ──► packetFlow.readPackets()
              │
              ▼
     ┌──────────────────┐   IP packets in, IP packets out
     │ userspace TCP/IP │   (lwIP / gVisor netstack — "tun2socks")
     │      stack       │
     └────────┬─────────┘
              │ one *flow* per TCP connection / UDP session
              ▼
     ┌──────────────────┐   target = domain (from DNS or TLS SNI) or bare IP
     │   rule engine    │   ordered match → policy
     └────────┬─────────┘
              │ DIRECT / REJECT / a proxy node / a group
              ▼
     ┌──────────────────┐
     │ outbound adapter │  Shadowsocks · VMess · Trojan · SOCKS5 · HTTP · WireGuard
     └────────┬─────────┘
              │ optional transport wrapper: TLS · WebSocket · gRPC · obfs
              ▼
            network
```

The five pieces, in the order a packet meets them:

1. **TUN + settings.** `NEPacketTunnelNetworkSettings` assigns the interface a
   private address, then claims routes. `includedRoutes = [default]` is what
   makes it "route everything"; `excludedRoutes` is how LAN bypass works. DNS
   servers are set here too — that is how the tunnel gets to see name lookups.
2. **The TCP/IP stack.** The provider is handed raw IP datagrams, not sockets,
   so it must reassemble TCP itself. Every client of this class embeds a
   userspace stack (lwIP or gVisor's netstack, via a Go/C library) to turn
   packets into per-connection byte streams.
3. **DNS.** Two strategies. *Real DNS*: resolve the name, match rules on the
   answer. *Fake-IP*: hand the client a synthetic address out of `198.18.0.0/16`
   and remember which name it stood for, so the flow arrives already labelled
   with a domain and no lookup has to leak. Fake-IP is what makes domain rules
   reliable on iOS.
4. **The rule engine.** An ordered list, first match wins, terminated by a
   catch-all. Rule types are the vocabulary: `DOMAIN`, `DOMAIN-SUFFIX`,
   `DOMAIN-KEYWORD`, `IP-CIDR`, `GEOIP`, `DST-PORT`, `RULE-SET`, `FINAL`.
   Naïvely this is O(rules) string work per connection, so suffix rules go in a
   reversed-label trie and CIDR rules in a prefix structure.
5. **Outbounds.** Each protocol is a thin framing layer over a TCP connection:
   Shadowsocks is AEAD chunks after a salt; Trojan is `hex(SHA224(password))`
   over TLS; VMess is an encrypted request header; SOCKS5/HTTP are their own
   handshakes. Transport obfuscation (TLS, WebSocket, gRPC) wraps the *outside*
   of whichever framing is chosen.

## 3. Configuration as a document

The profile is one serialisable object — nodes, groups, rules, general settings
— because it must survive being written by the UI and read by another process.
Nodes arrive three ways: typed in, pasted as a URI (`ss://`, `vmess://`,
`trojan://`, `vless://`), or fetched as a **subscription** (an HTTP body,
usually base64, of one URI per line, refreshed on a timer).

**Policy groups** sit between rules and nodes so a rule can name a *decision*
instead of a server: `select` (user picks), `url-test` (lowest latency wins),
`fallback` (first healthy). A rule points at a group; the group resolves to a
node at connect time. That indirection is why switching node doesn't mean
rewriting rules.

## 4. What Conduit implements

Conduit is this architecture, in Swift, at a size one can actually read. The
split is real: `Core/` compiles into **both** targets, `Conduit/` is UI only,
`ConduitTunnel/` is the extension.

| Shadowrocket | Conduit | Notes |
| --- | --- | --- |
| Container app | `Conduit/` SwiftUI, 5 tabs | full |
| App Group store | `Core/models/profile-store.swift` | full, with a Documents fallback so it runs unsigned |
| `NETunnelProviderManager` control + IPC | `Conduit/Sources/tunnel/vpn-controller.swift` | full |
| Packet tunnel provider | `ConduitTunnel/` | settings + proxy config + local server; **no userspace TCP/IP stack** |
| Rule engine | `Core/net/rule-engine.swift` | full, suffix trie + CIDR, incl. GEOIP and rule sets |
| Policy groups | `Core/models/proxy.swift` | select / url-test / fallback |
| URI + subscription import | `Core/models/proxy-uri.swift`, `subscription.swift` | ss, trojan, vmess, vless, socks, http |
| Shadowsocks AEAD outbound | `Core/net/shadowsocks-outbound.swift` | full — real crypto, CryptoKit |
| Trojan outbound | `Core/net/outbound.swift` | full, incl. a hand-written SHA-224 |
| SOCKS5 / HTTP outbound | `Core/net/outbound.swift` | full |
| VMess / VLESS | parsed, listed, rejected at dial | see below |
| Local SOCKS5 + HTTP inbound | `Core/net/local-proxy-server.swift` | full — this is what makes it testable |
| Latency probe | `Core/net/latency-prober.swift` | TCP-connect and URL-test |
| Live connection log + counters | `Core/net/connection-log.swift` | full |

### The two deliberate gaps

**No userspace TCP/IP stack.** Turning IP datagrams into streams needs lwIP or
gVisor netstack; both are C/Go libraries, and vendoring one is a build-system
project, not an app one. Conduit instead runs its engine behind a **local
SOCKS5/HTTP listener** and points the tunnel's `NEProxySettings` at it. That
covers HTTP and HTTPS — the traffic anyone actually tests with — and leaves one
clearly-marked seam (`ConduitTunnel/Sources/packet-tunnel-provider.swift`) where
a netstack would be dropped in to handle the rest.

The upside is that the whole engine is exercisable *without* the network
extension at all: run the listener in-process, point Wi-Fi (or `curl -x`) at it.
That is how the simulator build is tested, since extensions need a paid team's
`packet-tunnel-provider` entitlement.

**VMess/VLESS dial.** Both are parsed, stored, displayed and exported, but
`OutboundFactory` refuses to dial them: VMess needs AES-128-CFB for its request
header, which CryptoKit does not expose, so it would mean hand-rolling a block
cipher mode. The refusal is explicit and surfaced in the UI rather than silently
failing at runtime.
