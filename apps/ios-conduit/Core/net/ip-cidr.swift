import Foundation
import Network

/// A parsed literal address. Rules match against this, never against the string,
/// so `IP-CIDR` costs a couple of integer compares per rule instead of a parse.
enum IPAddressValue: Hashable, Sendable {
    case v4(UInt32)
    case v6([UInt8]) // exactly 16 bytes, network order

    init?(string: String) {
        if let v4 = IPv4Address(string) {
            let bytes = [UInt8](v4.rawValue)
            guard bytes.count == 4 else { return nil }
            var value: UInt32 = 0
            for byte in bytes { value = (value << 8) | UInt32(byte) }
            self = .v4(value)
            return
        }
        // Network's IPv6Address accepts a scope suffix ("fe80::1%en0"); drop it.
        let bare = string.split(separator: "%", maxSplits: 1).first.map(String.init) ?? string
        if let v6 = IPv6Address(bare) {
            let bytes = [UInt8](v6.rawValue)
            guard bytes.count == 16 else { return nil }
            self = .v6(bytes)
            return
        }
        return nil
    }

    var isIPv4: Bool { if case .v4 = self { return true } else { return false } }

    /// True for addresses that must never leave the device — the LAN-bypass set.
    var isPrivate: Bool {
        switch self {
        case .v4(let value):
            let a = UInt8(truncatingIfNeeded: value >> 24)
            let b = UInt8(truncatingIfNeeded: value >> 16)
            switch a {
            case 10, 127: return true
            case 172: return b >= 16 && b <= 31
            case 192: return b == 168
            case 169: return b == 254
            case 100: return b >= 64 && b <= 127 // CGNAT
            case 0: return true
            default: return a >= 224 // multicast / reserved
            }
        case .v6(let bytes):
            if bytes[0] == 0xfe && (bytes[1] & 0xc0) == 0x80 { return true } // link-local
            if (bytes[0] & 0xfe) == 0xfc { return true }                     // unique local
            if bytes.dropLast().allSatisfy({ $0 == 0 }) && bytes[15] == 1 { return true } // ::1
            return false
        }
    }
}

/// A CIDR block. IPv4 blocks are compared as a masked `UInt32`; IPv6 blocks
/// byte-wise, which is fast enough given how few v6 rules people write.
struct IPRange: Hashable, Sendable {
    let base: IPAddressValue
    let prefix: Int

    init?(cidr: String) {
        let parts = cidr.split(separator: "/", maxSplits: 1)
        guard let address = IPAddressValue(string: String(parts[0])) else { return nil }

        let defaultPrefix = address.isIPv4 ? 32 : 128
        let prefix: Int
        if parts.count == 2 {
            guard let parsed = Int(parts[1]), parsed >= 0, parsed <= defaultPrefix else { return nil }
            prefix = parsed
        } else {
            prefix = defaultPrefix
        }

        self.prefix = prefix
        // Normalise: zero out the host bits so `contains` can compare directly.
        switch address {
        case .v4(let value):
            let mask: UInt32 = prefix == 0 ? 0 : ~UInt32(0) << (32 - prefix)
            self.base = .v4(value & mask)
        case .v6(let bytes):
            var masked = bytes
            for index in 0..<16 {
                let bitsBefore = index * 8
                if bitsBefore >= prefix {
                    masked[index] = 0
                } else if bitsBefore + 8 > prefix {
                    let keep = prefix - bitsBefore
                    masked[index] &= UInt8(truncatingIfNeeded: 0xff << (8 - keep))
                }
            }
            self.base = .v6(masked)
        }
    }

    func contains(_ address: IPAddressValue) -> Bool {
        switch (base, address) {
        case (.v4(let network), .v4(let value)):
            if prefix == 0 { return true }
            let mask: UInt32 = ~UInt32(0) << (32 - prefix)
            return (value & mask) == network
        case (.v6(let network), .v6(let value)):
            var bitsLeft = prefix
            var index = 0
            while bitsLeft >= 8 {
                if network[index] != value[index] { return false }
                bitsLeft -= 8
                index += 1
            }
            if bitsLeft > 0 {
                let mask = UInt8(truncatingIfNeeded: 0xff << (8 - bitsLeft))
                return (value[index] & mask) == network[index]
            }
            return true
        default:
            return false // never match a v4 rule against a v6 address
        }
    }
}
