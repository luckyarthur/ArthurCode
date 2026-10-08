import CryptoKit
import Foundation

/// Shadowsocks AEAD, as specified in SIP004.
///
/// The wire format, once you strip the words away:
///
///     [salt][encrypted length + tag][encrypted payload + tag][…]
///
/// The salt is random per connection and sent in the clear. Both sides derive
/// the session key from it with HKDF, and every chunk is sealed under a nonce
/// that is just a little-endian counter — so the two directions each keep their
/// own counter and neither may ever skip a chunk.
enum ShadowsocksCrypto {
    static let maxChunkSize = 0x3FFF

    /// OpenSSL's `EVP_BytesToKey` with MD5 — how the password becomes a master key.
    /// MD5 is not a choice here; it is what every Shadowsocks implementation does.
    static func masterKey(password: String, size: Int) -> Data {
        var key = Data()
        var previous = Data()
        let secret = Data(password.utf8)
        while key.count < size {
            var input = previous
            input.append(secret)
            previous = Data(Insecure.MD5.hash(data: input))
            key.append(previous)
        }
        return key.prefix(size)
    }

    static func sessionKey(masterKey: Data, salt: Data, size: Int) -> SymmetricKey {
        HKDF<Insecure.SHA1>.deriveKey(
            inputKeyMaterial: SymmetricKey(data: masterKey),
            salt: salt,
            info: Data("ss-subkey".utf8),
            outputByteCount: size
        )
    }

    static func randomSalt(size: Int) -> Data {
        var salt = Data(count: size)
        _ = salt.withUnsafeMutableBytes { buffer in
            SecRandomCopyBytes(kSecRandomDefault, size, buffer.baseAddress!)
        }
        return salt
    }
}

enum ShadowsocksError: LocalizedError {
    case badChunkLength
    case decryptionFailed

    var errorDescription: String? {
        switch self {
        case .badChunkLength: return "The server sent an oversized Shadowsocks chunk."
        case .decryptionFailed: return "Shadowsocks decryption failed — check the password and cipher."
        }
    }
}

/// One direction of an AEAD session: a key plus its nonce counter.
struct AEADBox {
    private let cipher: ShadowsocksCipher
    private let key: SymmetricKey
    private var counter = [UInt8](repeating: 0, count: 12)

    init(cipher: ShadowsocksCipher, key: SymmetricKey) {
        self.cipher = cipher
        self.key = key
    }

    mutating func seal(_ plaintext: Data) throws -> Data {
        let nonce = takeNonce()
        switch cipher {
        case .aes128gcm, .aes256gcm:
            let sealed = try AES.GCM.seal(plaintext, using: key, nonce: try AES.GCM.Nonce(data: nonce))
            return sealed.ciphertext + sealed.tag
        case .chacha20poly1305:
            let sealed = try ChaChaPoly.seal(plaintext, using: key, nonce: try ChaChaPoly.Nonce(data: nonce))
            return sealed.ciphertext + sealed.tag
        }
    }

    /// `input` must be exactly one sealed block: ciphertext followed by its tag.
    mutating func open(_ input: Data) throws -> Data {
        guard input.count >= ShadowsocksCipher.tagSize else { throw ShadowsocksError.decryptionFailed }
        let body = input.prefix(input.count - ShadowsocksCipher.tagSize)
        let tag = input.suffix(ShadowsocksCipher.tagSize)
        let nonce = takeNonce()
        do {
            switch cipher {
            case .aes128gcm, .aes256gcm:
                let sealed = try AES.GCM.SealedBox(nonce: try AES.GCM.Nonce(data: nonce),
                                                   ciphertext: body, tag: tag)
                return try AES.GCM.open(sealed, using: key)
            case .chacha20poly1305:
                let sealed = try ChaChaPoly.SealedBox(nonce: try ChaChaPoly.Nonce(data: nonce),
                                                      ciphertext: body, tag: tag)
                return try ChaChaPoly.open(sealed, using: key)
            }
        } catch {
            throw ShadowsocksError.decryptionFailed
        }
    }

    /// The nonce is a 96-bit little-endian counter, incremented once per block.
    private mutating func takeNonce() -> Data {
        let nonce = Data(counter)
        for index in counter.indices {
            counter[index] = counter[index] &+ 1
            if counter[index] != 0 { break }
        }
        return nonce
    }
}

/// Frames payload bytes into length-prefixed AEAD chunks.
struct ShadowsocksEncoder {
    private var box: AEADBox

    init(cipher: ShadowsocksCipher, key: SymmetricKey) {
        box = AEADBox(cipher: cipher, key: key)
    }

    mutating func encode(_ payload: Data) throws -> Data {
        var output = Data()
        var remaining = payload[...]
        while !remaining.isEmpty {
            let chunk = remaining.prefix(ShadowsocksCrypto.maxChunkSize)
            remaining = remaining.dropFirst(chunk.count)

            let length = UInt16(chunk.count)
            let header = Data([UInt8(truncatingIfNeeded: length >> 8), UInt8(truncatingIfNeeded: length)])
            output.append(try box.seal(header))
            output.append(try box.seal(Data(chunk)))
        }
        return output
    }
}

/// The mirror image: buffers ciphertext until whole chunks can be opened.
struct ShadowsocksDecoder {
    private let cipher: ShadowsocksCipher
    private let masterKey: Data
    private var box: AEADBox?
    private var buffer = Data()
    private var pendingLength: Int?

    init(cipher: ShadowsocksCipher, masterKey: Data) {
        self.cipher = cipher
        self.masterKey = masterKey
    }

    mutating func push(_ data: Data) throws -> Data {
        buffer.append(data)
        var output = Data()

        // The server's salt arrives first and seeds this direction's key.
        if box == nil {
            guard buffer.count >= cipher.keySize else { return output }
            let salt = buffer.prefix(cipher.keySize)
            buffer.removeFirst(cipher.keySize)
            box = AEADBox(cipher: cipher,
                          key: ShadowsocksCrypto.sessionKey(masterKey: masterKey,
                                                            salt: Data(salt),
                                                            size: cipher.keySize))
        }

        let tagSize = ShadowsocksCipher.tagSize
        while true {
            if let length = pendingLength {
                guard buffer.count >= length + tagSize else { break }
                let block = buffer.prefix(length + tagSize)
                buffer.removeFirst(length + tagSize)
                output.append(try box!.open(Data(block)))
                pendingLength = nil
            } else {
                guard buffer.count >= 2 + tagSize else { break }
                let block = buffer.prefix(2 + tagSize)
                buffer.removeFirst(2 + tagSize)
                let header = try box!.open(Data(block))
                let length = Int(header[header.startIndex]) << 8 | Int(header[header.index(after: header.startIndex)])
                guard length > 0, length <= ShadowsocksCrypto.maxChunkSize else {
                    throw ShadowsocksError.badChunkLength
                }
                pendingLength = length
            }
        }
        return output
    }
}
