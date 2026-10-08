# Conduit — a rule-based proxy client for iOS

A SwiftUI app (iOS 17+) built to the architecture Shadowrocket and its
relatives are forced into by `NetworkExtension`: a UI app, a separate tunnel
process, and a shared configuration document that both read.

`ARCHITECTURE.md` is the analysis — what that architecture is, why iOS makes it
the only option, and exactly which parts of it this app implements. Read that
first; this file is how to run the thing.

## Run it

```bash
cd apps/ios-conduit && xcodegen generate && open Conduit.xcodeproj
```

`Conduit.xcodeproj` is generated from `project.yml` (`brew install xcodegen`)
and is gitignored — regenerate after adding files. From the command line:

```bash
cd apps/ios-conduit && xcodebuild -project Conduit.xcodeproj -scheme Conduit -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 16 Plus' -derivedDataPath build build
```

## Trying it without a paid developer account

The network extension needs a signed `packet-tunnel-provider` entitlement, so it
cannot run on a simulator or a free provisioning profile. The engine does not
depend on it: press the power button on Home and it opens a SOCKS5 listener on
`127.0.0.1:1080` and an HTTP proxy on `127.0.0.1:8080` inside the app.

The simulator shares the Mac's loopback, so you can drive it from the host:

```bash
curl -x http://127.0.0.1:8080 http://cp.cloudflare.com/generate_204 -o /dev/null -w '%{http_code}\n'
```

```bash
curl --socks5-hostname 127.0.0.1:1080 https://example.com/ -o /dev/null -w '%{http_code}\n'
```

Every flow shows up in the Log tab with the rule that decided it and its byte
counts. `http://ads.doubleclick.net/` should come back `403` — that is
`DOMAIN-KEYWORD,doubleclick,REJECT` in the starter rule list doing its job. Turn
on **Allow LAN** in Settings to point a real device's Wi-Fi proxy at it.

## Layout

```
apps/ios-conduit/
  project.yml                     XcodeGen spec: the app target and the extension target
  ARCHITECTURE.md                 the Shadowrocket analysis and what maps to what
  Core/                           compiled into BOTH targets — the shared engine
    models/
      proxy.swift                 ProxyServer, ProxyProtocol, ShadowsocksCipher, Policy, ProxyGroup
      rule.swift                  Rule, RuleType, RuleSet + the Surge-style text form
      profile.swift               the whole configuration document, and policy resolution
      profile-store.swift         App Group persistence (Documents fallback when unsigned)
      proxy-uri.swift             ss:// trojan:// vmess:// vless:// socks5:// http:// in and out
      subscription.swift          remote node lists
    net/
      proxy-stream.swift          ProxyStream, TCPStream (async over NWConnection), relay
      rule-engine.swift           compiled first-match-wins matching
      domain-trie.swift           reversed-label trie for DOMAIN-SUFFIX
      ip-cidr.swift               address parsing and CIDR containment
      geoip.swift                 GEOIP tables and RULE-SET files
      dns.swift                   the lookup that `no-resolve` exists to suppress
      outbound.swift              Outbound protocol, direct/reject/trojan/socks5/http
      shadowsocks-outbound.swift  Shadowsocks over TCP
      crypto/                     SHA-224 (for trojan) and the Shadowsocks AEAD framing
      local-proxy-server.swift    the SOCKS5 and HTTP inbounds
      proxy-engine.swift          target → rules → outbound → relay
      connection-log.swift        live connections and traffic counters
      latency-prober.swift        TCP ping and URL test
      proxy-service.swift         owns the running listeners
      tunnel-message.swift        the app↔extension IPC types
  Conduit/                        the app: SwiftUI views, the VPN controller, assets
  ConduitTunnel/                  the extension: NEPacketTunnelProvider
```

File names are kebab-case per `AGENTS.md`; the types inside are PascalCase.

## What is real and what is not

Implemented and exercised: the rule engine (all rule types, suffix trie, CIDR,
GEOIP, rule sets), both local inbounds, direct/reject/Shadowsocks/Trojan/SOCKS5/
HTTP outbounds, URI and subscription import, policy groups, latency probing,
the connection log, and the app↔extension IPC.

Two gaps, both deliberate and both explained in `ARCHITECTURE.md`:

- **No userspace TCP/IP stack.** The tunnel installs `NEProxySettings` pointing
  at the local listeners rather than claiming routes, so HTTP and HTTPS are
  handled and nothing else is intercepted. `attachPacketStack()` in
  `packet-tunnel-provider.swift` is the single seam where lwIP or gVisor
  netstack would attach; everything downstream of it already works.
- **VMess and VLESS are parsed but not dialled.** Their request headers need
  AES-CFB, which CryptoKit does not expose. `OutboundFactory` refuses them
  explicitly and the node editor says so, rather than failing at runtime.

## Things worth knowing

- **Outbound dials set `preferNoProxies`.** Without it, Network framework hands
  our own outbound connections to whatever proxy the system has configured —
  which mangles plain HTTP and, under the tunnel, would loop back into this
  app's own listener.
- **`GEOIP,CN` ships abbreviated.** `Conduit/Resources/geoip-cn.txt` holds about
  40 aggregate blocks, not the ~8,000 the real list has. Settings → Import a
  GEOIP list replaces it; the imported copy lives in the shared container and
  wins over the bundled one.
- **The App Group is `group.com.arthurcode.conduit`.** Unsigned builds cannot
  claim it, so `SharedContainer` falls back to the app's Documents directory and
  the UI says so. The extension has no such fallback — it cannot run unsigned
  either way.
- **The engine restarts rather than mutates.** Editing rules or ports while
  running rebuilds the listeners, because a compiled rule list is not safe to
  swap underneath live connections.
- **The app icon is generated:** `python3 scripts/conduit_icon.py` (needs Pillow).

## Legality

A proxy client is a network utility, and this one has no servers of its own —
it dials nodes the user supplies. Whether a given node may be used, and where,
is the user's business and their jurisdiction's.
