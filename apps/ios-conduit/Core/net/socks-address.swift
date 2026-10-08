import Foundation

/// Where a connection is going.
struct NetTarget: Hashable, Sendable {
    var host: String
    var port: UInt16

    var literalAddress: IPAddressValue? { IPAddressValue(string: host) }
    var isDomain: Bool { literalAddress == nil }
    var description: String { host.contains(":") ? "[\(host)]:\(port)" : "\(host):\(port)" }
}

/// The SOCKS5 address encoding — one byte of type, the address, then a
/// big-endian port. Shadowsocks and Trojan both reuse it verbatim for their
/// request headers, which is why it lives on its own here.
enum SocksAddress {
    static let typeIPv4: UInt8 = 0x01
    static let typeDomain: UInt8 = 0x03
    static let typeIPv6: UInt8 = 0x04

    static func encode(_ target: NetTarget) -> Data {
        var data = Data()
        switch IPAddressValue(string: target.host) {
        case .v4(let value):
            data.append(typeIPv4)
            data.append(UInt8(truncatingIfNeeded: value >> 24))
            data.append(UInt8(truncatingIfNeeded: value >> 16))
            data.append(UInt8(truncatingIfNeeded: value >> 8))
            data.append(UInt8(truncatingIfNeeded: value))
        case .v6(let bytes):
            data.append(typeIPv6)
            data.append(contentsOf: bytes)
        case nil:
            let host = Data(target.host.prefix(255).utf8)
            data.append(typeDomain)
            data.append(UInt8(host.count))
            data.append(host)
        }
        data.append(UInt8(truncatingIfNeeded: target.port >> 8))
        data.append(UInt8(truncatingIfNeeded: target.port))
        return data
    }

    /// How many more bytes are needed once the type byte (and, for a domain,
    /// the length byte) is known — used to read a request without over-reading.
    static func bodyLength(type: UInt8, domainLength: UInt8 = 0) -> Int? {
        switch type {
        case typeIPv4: return 4 + 2
        case typeIPv6: return 16 + 2
        case typeDomain: return Int(domainLength) + 2
        default: return nil
        }
    }

    /// Decodes a full address body (everything after the type byte).
    static func decode(type: UInt8, body: Data) -> NetTarget? {
        let bytes = [UInt8](body)
        guard bytes.count >= 2 else { return nil }
        let port = UInt16(bytes[bytes.count - 2]) << 8 | UInt16(bytes[bytes.count - 1])
        let addressBytes = bytes.dropLast(2)

        switch type {
        case typeIPv4:
            guard addressBytes.count == 4 else { return nil }
            return NetTarget(host: addressBytes.map(String.init).joined(separator: "."), port: port)
        case typeIPv6:
            guard addressBytes.count == 16 else { return nil }
            var groups: [String] = []
            for index in stride(from: 0, to: 16, by: 2) {
                let base = addressBytes.startIndex + index
                groups.append(String(format: "%x", Int(addressBytes[base]) << 8 | Int(addressBytes[base + 1])))
            }
            return NetTarget(host: groups.joined(separator: ":"), port: port)
        case typeDomain:
            guard let host = String(bytes: addressBytes, encoding: .utf8), !host.isEmpty else { return nil }
            return NetTarget(host: host, port: port)
        default:
            return nil
        }
    }
}
